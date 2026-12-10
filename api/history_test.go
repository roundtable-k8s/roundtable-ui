package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/prometheus/client_golang/prometheus/testutil"
)

func historyRouter(c *historyClient) http.Handler { return buildRouter(routerDeps{history: c}) }

func historyGet(t *testing.T, h http.Handler, path string) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
	return w
}

func fakeProm(t *testing.T, fn func(w http.ResponseWriter, r *http.Request)) *historyClient {
	t.Helper()
	s := httptest.NewServer(http.HandlerFunc(fn))
	t.Cleanup(s.Close)
	return &historyClient{base: s.URL, http: &http.Client{}, timeout: 2 * time.Second}
}

const promMatrix = `{"status":"success","data":{"resultType":"matrix","result":[
 {"metric":{"__name__":"x","knight":"galahad"},"values":[[1700000000,"1.5"],[1700000060,"NaN"],[1700000120,"2"]]}]}}`

func TestHistoryNotConfigured(t *testing.T) {
	h := historyRouter(nil)
	for _, p := range []string{"/api/history", "/api/history/duration"} {
		w := historyGet(t, h, p)
		if w.Code != 503 || !strings.Contains(w.Body.String(), "not configured") {
			t.Errorf("%s: %d %s", p, w.Code, w.Body)
		}
	}
}

func TestHistoryQueryNoPromQLInjection(t *testing.T) {
	var hits int32
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) { atomic.AddInt32(&hits, 1); w.Write([]byte(promMatrix)) })
	h := historyRouter(c)
	bad := []string{
		"/api/history/" + url.PathEscape("up"),
		"/api/history/" + url.PathEscape("sum(up)"),
		"/api/history/duration?table=" + url.QueryEscape(`x"} or vector(1) #`),
		"/api/history/duration?table=" + url.QueryEscape("a{b}"),
		"/api/history/duration?knight=" + url.QueryEscape(`x",table=~".*`),
		"/api/history/duration?knight=" + url.QueryEscape("up or vector(1)"),
	}
	for _, p := range bad {
		if w := historyGet(t, h, p); w.Code != 400 && w.Code != 404 {
			t.Errorf("%s: want 400/404, got %d", p, w.Code)
		}
	}
	if hits != 0 {
		t.Errorf("Prometheus was queried %d times for rejected requests", hits)
	}
}

func TestHistoryQueryExpressionAndPoints(t *testing.T) {
	var exprs []string
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		exprs = append(exprs, r.URL.Query().Get("query"))
		w.Write([]byte(promMatrix))
	})
	w := historyGet(t, historyRouter(c), "/api/history/duration?table=personal&knight=galahad&step=3600&start=1700000000&end=1700086400")
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if len(exprs) != 2 || !strings.Contains(exprs[0], `{table="personal",knight="galahad"}[3600s]`) || !strings.Contains(exprs[0], "increase(") {
		t.Errorf("exprs = %v", exprs)
	}
	var out struct {
		Series []struct {
			Labels map[string]string
			Points []historyPoint
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || len(out.Series) != 2 {
		t.Fatalf("%v %s", err, w.Body)
	}
	if got := out.Series[0]; len(got.Points) != 2 || got.Labels["quantile"] != "0.5" || got.Labels["knight"] != "galahad" || got.Labels["__name__"] != "" {
		t.Errorf("series = %+v (NaN must be dropped)", got)
	}
}

func TestHistoryEmptyResult(t *testing.T) {
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"status":"success","data":{"resultType":"matrix","result":[]}}`))
	})
	w := historyGet(t, historyRouter(c), "/api/history/queue-wait")
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"series":[]`) {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

func TestHistoryLimits(t *testing.T) {
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(promMatrix)) })
	h := historyRouter(c)
	for name, p := range map[string]string{
		"range too long": "/api/history/duration?start=1600000000&end=1700000000&step=86400",
		"too many pts":   "/api/history/duration?start=1700000000&end=1700864000&step=60",
		"step too small": "/api/history/duration?start=1700000000&end=1700000600&step=5",
		"start>=end":     "/api/history/duration?start=1700000600&end=1700000000",
		"bad step":       "/api/history/duration?step=abc",
		"bad start":      "/api/history/duration?start=yesterday",
	} {
		if w := historyGet(t, h, p); w.Code != 400 {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if w := historyGet(t, h, "/api/history/duration?start=1700000000&end=1700086400&step=3600"); w.Code != 200 {
		t.Errorf("valid: %d", w.Code)
	}
}

func TestHistoryUnreachableTimeoutAndSize(t *testing.T) {
	dead := httptest.NewServer(http.NotFoundHandler())
	base := dead.URL
	dead.Close()
	c := &historyClient{base: base, http: &http.Client{}, timeout: time.Second}
	if w := historyGet(t, historyRouter(c), "/api/history/duration"); w.Code != 502 {
		t.Errorf("unreachable: %d", w.Code)
	}

	slow := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-time.After(3 * time.Second):
		}
	})
	slow.timeout = 50 * time.Millisecond
	if w := historyGet(t, historyRouter(slow), "/api/history/duration"); w.Code != 504 {
		t.Errorf("timeout: %d", w.Code)
	}

	big := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(strings.Repeat(" ", historyMaxBody+10)))
	})
	if w := historyGet(t, historyRouter(big), "/api/history/duration"); w.Code != 502 || !strings.Contains(w.Body.String(), "too large") {
		t.Errorf("big: %d %s", w.Code, w.Body)
	}

	bad := fakeProm(t, func(w http.ResponseWriter, r *http.Request) { http.Error(w, "secret internals", 500) })
	w := historyGet(t, historyRouter(bad), "/api/history/duration")
	if w.Code != 502 || strings.Contains(w.Body.String(), "secret") {
		t.Errorf("upstream error leaked or wrong code: %d %s", w.Code, w.Body)
	}
}

func TestHistoryIndex(t *testing.T) {
	var labelQuery url.Values
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/label/__name__/values" {
			labelQuery = r.URL.Query()
			w.Write([]byte(`{"status":"success","data":["roundtable_knight_task_duration_seconds_bucket"]}`))
			return
		}
		w.Write([]byte(`{"status":"success","data":{"resultType":"vector","result":[{"metric":{},"value":[1700000000,"1690000000"]}]}}`))
	})
	w := historyGet(t, historyRouter(c), "/api/history")
	var out struct {
		Reach        string
		OldestSample string
		Queries      []historyIndexEntry
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || w.Code != 200 {
		t.Fatalf("%d %v", w.Code, err)
	}
	if out.Reach != "known" || out.OldestSample != "2023-07-22T04:26:40Z" {
		t.Errorf("reach = %+v", out)
	}
	for _, q := range out.Queries {
		if q.Available == nil || *q.Available != (q.Name == "duration") {
			t.Errorf("%s available = %v", q.Name, q.Available)
		}
	}
	// Availability must look back over time, so an idle fleet keeps its charts.
	start, _ := strconv.ParseInt(labelQuery.Get("start"), 10, 64)
	end, _ := strconv.ParseInt(labelQuery.Get("end"), 10, 64)
	if end-start != int64(historyMaxRange/time.Second) {
		t.Errorf("availability window = %ds, want %ds", end-start, int64(historyMaxRange/time.Second))
	}
}

func TestHistoryRemovedQueriesAre404(t *testing.T) {
	var hits int32
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) { atomic.AddInt32(&hits, 1); w.Write([]byte(promMatrix)) })
	for _, name := range []string{"cost", "tokens", "tasks"} {
		for _, h := range []http.Handler{historyRouter(c), historyRouter(nil)} {
			if w := historyGet(t, h, "/api/history/"+name); w.Code != 404 {
				t.Errorf("%s: want 404, got %d", name, w.Code)
			}
		}
	}
	if hits != 0 {
		t.Errorf("Prometheus was queried %d times for removed queries", hits)
	}
	w := historyGet(t, historyRouter(c), "/api/history")
	for _, name := range []string{`"cost"`, `"tokens"`, `"tasks"`} {
		if strings.Contains(w.Body.String(), name) {
			t.Errorf("index still lists %s", name)
		}
	}
}

func TestHistoryStepUpperLimit(t *testing.T) {
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(promMatrix)) })
	if w := historyGet(t, historyRouter(c), "/api/history/duration?step=100000000"); w.Code != 400 {
		t.Errorf("huge step: %d", w.Code)
	}
}

func TestHistoryBodyBudgetIsPerRequest(t *testing.T) {
	// Two calls (duration p50 and p95), each under the cap but over it together.
	pad := strings.Repeat(" ", historyMaxBody*3/5)
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(promMatrix[:len(promMatrix)-1] + pad + "}"))
	})
	if w := historyGet(t, historyRouter(c), "/api/history/duration"); w.Code != 502 || !strings.Contains(w.Body.String(), "too large") {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

func TestHistoryIndexUnknownReach(t *testing.T) {
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) { http.Error(w, "no", 500) })
	w := historyGet(t, historyRouter(c), "/api/history")
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"reach":"unknown"`) || !strings.Contains(w.Body.String(), `"oldestSample":null`) || !strings.Contains(w.Body.String(), `"available":null`) {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

func TestHistoryMetricsCounted(t *testing.T) {
	reqs := testutil.ToFloat64(historyRequestsTotal.WithLabelValues("duration"))
	fails := testutil.ToFloat64(historyFailuresTotal.WithLabelValues("duration", "not_configured"))
	historyGet(t, historyRouter(nil), "/api/history/duration")
	if testutil.ToFloat64(historyRequestsTotal.WithLabelValues("duration"))-reqs != 1 ||
		testutil.ToFloat64(historyFailuresTotal.WithLabelValues("duration", "not_configured"))-fails != 1 {
		t.Error("history request/failure not counted")
	}
}

func TestHistoryQueueGaugeQueries(t *testing.T) {
	var expr string
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		expr = r.URL.Query().Get("query")
		w.Write([]byte(`{"status":"success","data":{"resultType":"matrix","result":[
 {"metric":{"knight":"galahad","table":"a"},"values":[[1700000000,"3"],[1700000900,"5"]]}]}}`))
	})
	h := historyRouter(c)
	for name, metric := range map[string]string{
		"queue-pending":         "roundtable_ui_queue_pending",
		"queue-ack-pending":     "roundtable_ui_queue_ack_pending",
		"queue-redelivered":     "roundtable_ui_queue_redelivered",
		"knight-replicas":       "roundtable_ui_knight_replicas",
		"knight-ready-replicas": "roundtable_ui_knight_ready_replicas",
	} {
		w := historyGet(t, h, "/api/history/"+name+"?start=1700000000&end=1700000900&step=900&table=a")
		if w.Code != 200 {
			t.Fatalf("%s: %d %s", name, w.Code, w.Body)
		}
		want := `max by (knight, table) (max_over_time(` + metric + `{table="a"}[900s]))`
		if expr != want {
			t.Errorf("%s: expr = %q, want %q", name, expr, want)
		}
		if !strings.Contains(w.Body.String(), `"knight":"galahad"`) || !strings.Contains(w.Body.String(), `"v":5`) {
			t.Errorf("%s: body = %s", name, w.Body)
		}
	}
}

func TestHistoryTriggerAndDeadLetterQueries(t *testing.T) {
	var exprs []string
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		exprs = append(exprs, r.URL.Query().Get("query"))
		w.Write([]byte(promMatrix))
	})
	cases := []struct{ path, want string }{
		{"/api/history/trigger-firings?trigger=nightly&table=personal&step=86400", `sum by (trigger, outcome) (increase(roundtable_trigger_firings_total{table="personal",trigger="nightly"}[86400s]))`},
		{"/api/history/trigger-runs?trigger=nightly&step=86400", `roundtable_trigger_runs_finished_total{trigger="nightly"}`},
		{"/api/history/chain-runs?chain=nightly-chain&step=86400", `sum by (chain, status) (increase(roundtable_chain_runs_total{chain="nightly-chain"}[86400s]))`},
		{"/api/history/chain-noop-runs?chain=nightly-chain&step=86400", `sum by (chain) (increase(roundtable_chain_noop_runs_total{chain="nightly-chain"}[86400s]))`},
		{"/api/history/dead-letters-by-reason?step=86400", `sum by (reason) (increase(roundtable_tasks_dead_lettered_total{}[86400s]))`},
		{"/api/history/dead-letters-by-knight?table=personal&step=86400", `sum by (knight) (increase(roundtable_tasks_dead_lettered_total{table="personal"}[86400s]))`},
	}
	for _, tc := range cases {
		exprs = nil
		if w := historyGet(t, historyRouter(c), tc.path); w.Code != 200 {
			t.Fatalf("%s: %d %s", tc.path, w.Code, w.Body)
		}
		if len(exprs) != 1 || !strings.Contains(exprs[0], tc.want) {
			t.Errorf("%s: exprs = %v, want %s", tc.path, exprs, tc.want)
		}
	}
	for _, bad := range []string{"trigger=a%22b", "chain=a%7Bb", "chain=x.*"} {
		if w := historyGet(t, historyRouter(c), "/api/history/chain-runs?"+bad); w.Code != 400 {
			t.Errorf("%s: want 400, got %d", bad, w.Code)
		}
	}
}

func TestHistoryChainStepDuration(t *testing.T) {
	var exprs []string
	c := fakeProm(t, func(w http.ResponseWriter, r *http.Request) {
		exprs = append(exprs, r.URL.Query().Get("query"))
		w.Write([]byte(promMatrix))
	})
	if w := historyGet(t, historyRouter(c), "/api/history/chain-step-duration?chain=nightly-chain&step=86400"); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if len(exprs) != 2 {
		t.Fatalf("exprs = %v", exprs)
	}
	for i, q := range []string{"0.5", "0.95"} {
		want := `histogram_quantile(` + q + `, sum by (le, step) (increase(roundtable_chain_step_duration_seconds_bucket{chain="nightly-chain"}[86400s])))`
		if exprs[i] != want {
			t.Errorf("expr %d = %s, want %s", i, exprs[i], want)
		}
	}
}
