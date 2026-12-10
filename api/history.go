package main

// Metric history from Prometheus range queries (#753, part of #752).
//
// The browser never sends PromQL: {query} is a name from historyQueries, and
// the only caller-controlled pieces of an expression are the step (an
// integer number of seconds) and the table / knight label values, which must
// match historyLabelRe before they are quoted into a selector. The dashboard
// stores nothing; it relays Prometheus answers, bounded in range, points,
// response size and time.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/mux"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

const (
	historyMaxRange     = 90 * 24 * time.Hour
	historyDefaultRange = 24 * time.Hour
	historyMinStep      = 15 * time.Second
	historyMaxStep      = 7 * 24 * time.Hour // also the increase() window
	historyMaxPoints    = 1000
	historyMaxBody      = 8 << 20
	historyTimeout      = 10 * time.Second
)

// historyLabelRe is the only shape a table or knight value may have before it
// is quoted into a selector: DNS-label-like names, no quotes or braces.
var historyLabelRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$`)

var (
	historyRequestsTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "roundtable_ui_history_requests_total",
		Help: "History endpoint requests, by query name (\"list\" for the index, \"unknown\" for names not in the fixed list).",
	}, []string{"query"})

	historyFailuresTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "roundtable_ui_history_failures_total",
		Help: "History requests that failed, by query name and reason (not_configured, bad_request, not_found, timeout, upstream, too_large).",
	}, []string{"query", "reason"})
)

// historySeries is one expression of a query; Quantile, when set, becomes the
// value of the series label "quantile".
type historySeries struct {
	Quantile string
	Expr     string // %s placeholders: selector, window
}

type historyQuery struct {
	Name        string
	Description string
	Unit        string
	Metrics     []string // metric names, used to report availability
	Series      []historySeries
}

// Cost, tokens and task counts are not here: increase() over counters in
// knight pods undercounts knights that scale to zero (#763). They come from
// the gateway's records instead (#764).
//
// In every expression, %[1]s is the label selector and %[2]s the window (the
// step), so increase() over a step is a per-step total that survives counter
// resets, and a step without samples yields no point.
var historyQueries = []historyQuery{
	{
		Name: "duration", Unit: "seconds", Description: "Task duration p50 and p95",
		Metrics: []string{"roundtable_knight_task_duration_seconds_bucket"},
		Series: []historySeries{
			{"0.5", `histogram_quantile(0.5, sum by (le) (increase(roundtable_knight_task_duration_seconds_bucket{%[1]s}[%[2]s])))`},
			{"0.95", `histogram_quantile(0.95, sum by (le) (increase(roundtable_knight_task_duration_seconds_bucket{%[1]s}[%[2]s])))`},
		},
	},
	{
		Name: "queue-wait", Unit: "seconds", Description: "Queue wait (published to started) p50 and p95",
		Metrics: []string{"roundtable_knight_task_queue_seconds_bucket"},
		Series: []historySeries{
			{"0.5", `histogram_quantile(0.5, sum by (le) (increase(roundtable_knight_task_queue_seconds_bucket{%[1]s}[%[2]s])))`},
			{"0.95", `histogram_quantile(0.95, sum by (le) (increase(roundtable_knight_task_queue_seconds_bucket{%[1]s}[%[2]s])))`},
		},
	},
	// Queue and scaling gauges (#758), one series per knight. They are gauges
	// sampled every 15 s, so a step takes the highest value inside it (a
	// spike is not averaged away) and a step without samples yields no point.
	queueGaugeQuery("queue-pending", "Messages waiting in the knight's queue", "roundtable_ui_queue_pending"),
	queueGaugeQuery("queue-ack-pending", "Messages delivered but not yet acknowledged", "roundtable_ui_queue_ack_pending"),
	queueGaugeQuery("queue-redelivered", "Messages redelivered", "roundtable_ui_queue_redelivered"),
	queueGaugeQuery("knight-replicas", "Replicas per knight", "roundtable_ui_knight_replicas"),
	queueGaugeQuery("knight-ready-replicas", "Ready replicas per knight", "roundtable_ui_knight_ready_replicas"),
	{
		Name: "trigger-firings", Unit: "firings", Description: "Trigger firings per step, by trigger and outcome",
		Metrics: []string{"roundtable_trigger_firings_total"},
		Series:  counterSeries("roundtable_trigger_firings_total", "trigger, outcome"),
	},
	{
		Name: "trigger-runs", Unit: "runs", Description: "Runs finished by knight or mission Triggers per step, by trigger and outcome",
		Metrics: []string{"roundtable_trigger_runs_finished_total"},
		Series:  counterSeries("roundtable_trigger_runs_finished_total", "trigger, outcome"),
	},
	{
		Name: "chain-runs", Unit: "runs", Description: "Runs finished per step, by status, for one chain (chain parameter, exact name)",
		Metrics: []string{"roundtable_chain_runs_total"},
		Series:  counterSeries("roundtable_chain_runs_total", "chain, status"),
	},
	{
		Name: "chain-noop-runs", Unit: "runs", Description: "No-op runs per step, for one chain (chain parameter, exact name)",
		Metrics: []string{"roundtable_chain_noop_runs_total"},
		Series:  counterSeries("roundtable_chain_noop_runs_total", "chain"),
	},
	{
		// One series per step and quantile, however many runs there were.
		Name: "chain-step-duration", Unit: "seconds", Description: "Step duration p50 and p95 per step, for one chain (chain parameter, exact name)",
		Metrics: []string{"roundtable_chain_step_duration_seconds_bucket"},
		Series: []historySeries{
			{"0.5", `histogram_quantile(0.5, sum by (le, step) (increase(roundtable_chain_step_duration_seconds_bucket{%[1]s}[%[2]s])))`},
			{"0.95", `histogram_quantile(0.95, sum by (le, step) (increase(roundtable_chain_step_duration_seconds_bucket{%[1]s}[%[2]s])))`},
		},
	},
	{
		Name: "dead-letters-by-reason", Unit: "dead letters", Description: "Tasks dead-lettered per step, by reason",
		Metrics: []string{"roundtable_tasks_dead_lettered_total"},
		Series:  counterSeries("roundtable_tasks_dead_lettered_total", "reason"),
	},
	{
		Name: "dead-letters-by-knight", Unit: "dead letters", Description: "Tasks dead-lettered per step, by knight",
		Metrics: []string{"roundtable_tasks_dead_lettered_total"},
		Series:  counterSeries("roundtable_tasks_dead_lettered_total", "knight"),
	},
}

func queueGaugeQuery(name, desc, metric string) historyQuery {
	return historyQuery{
		Name: name, Unit: "count", Description: desc,
		Metrics: []string{metric},
		Series: []historySeries{
			{"", `max by (knight, table) (max_over_time(` + metric + `{%[1]s}[%[2]s]))`},
		},
	}
}

// counterSeries is one series per value of the by-labels: the increase of a counter over a step.
func counterSeries(metric, by string) []historySeries {
	return []historySeries{{"", "sum by (" + by + ") (increase(" + metric + "{%[1]s}[%[2]s]))"}}
}

func findHistoryQuery(name string) *historyQuery {
	for i := range historyQueries {
		if historyQueries[i].Name == name {
			return &historyQueries[i]
		}
	}
	return nil
}

// historyClient talks to Prometheus. A nil client means history is not
// configured.
type historyClient struct {
	base    string
	http    *http.Client
	timeout time.Duration
}

func newHistoryClientFromEnv() *historyClient {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("PROMETHEUS_URL")), "/")
	if base == "" {
		return nil
	}
	return &historyClient{base: base, http: &http.Client{}, timeout: historyTimeout}
}

type historyErr struct {
	status int
	msg    string
	reason string
}

func (e *historyErr) Error() string { return e.msg }

type promResponse struct {
	Status string `json:"status"`
	Data   struct {
		Result []struct {
			Metric map[string]string `json:"metric"`
			Values [][2]any          `json:"values"`
			Value  [2]any            `json:"value"`
		} `json:"result"`
	} `json:"data"`
}

// getBody performs a bounded GET against the Prometheus API. Upstream text is
// logged, never returned to the caller.
//
// budget is the number of response bytes the whole request may still read; it
// is decremented by each call so the cap holds per request, not per call.
func (c *historyClient) getBody(ctx context.Context, path string, q url.Values, budget *int) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+path+"?"+q.Encode(), nil)
	if err != nil {
		return nil, &historyErr{http.StatusBadGateway, "Prometheus request failed", "upstream"}
	}
	resp, err := c.http.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, &historyErr{http.StatusGatewayTimeout, "Prometheus timed out", "timeout"}
		}
		slog.Warn("history: prometheus unreachable", "error", err)
		return nil, &historyErr{http.StatusBadGateway, "Prometheus is unreachable", "upstream"}
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, int64(*budget)+1))
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, &historyErr{http.StatusGatewayTimeout, "Prometheus timed out", "timeout"}
		}
		return nil, &historyErr{http.StatusBadGateway, "Prometheus response could not be read", "upstream"}
	}
	if len(body) > *budget {
		return nil, &historyErr{http.StatusBadGateway, "Prometheus response is too large; use a shorter range or a larger step", "too_large"}
	}
	if resp.StatusCode != http.StatusOK {
		slog.Warn("history: prometheus status", "status", resp.StatusCode)
		return nil, &historyErr{http.StatusBadGateway, "Prometheus answered an error", "upstream"}
	}
	*budget -= len(body)
	return body, nil
}

func (c *historyClient) get(ctx context.Context, path string, q url.Values, budget *int) (*promResponse, error) {
	body, err := c.getBody(ctx, path, q, budget)
	if err != nil {
		return nil, err
	}
	var pr promResponse
	if err := json.Unmarshal(body, &pr); err != nil || pr.Status != "success" {
		return nil, &historyErr{http.StatusBadGateway, "Prometheus answered an unexpected response", "upstream"}
	}
	return &pr, nil
}

type historyPoint struct {
	T int64   `json:"t"` // unix seconds
	V float64 `json:"v"`
}

type historySeriesOut struct {
	Labels map[string]string `json:"labels"`
	Points []historyPoint    `json:"points"`
}

// historySelector builds the label selector from validated values.
func historySelector(p historyParams) string {
	var parts []string
	for _, l := range []struct{ name, val string }{{"table", p.table}, {"knight", p.knight}, {"trigger", p.trigger}, {"chain", p.chain}} {
		if l.val != "" {
			parts = append(parts, l.name+`=`+strconv.Quote(l.val))
		}
	}
	return strings.Join(parts, ",")
}

func parseHistoryTime(s string) (time.Time, bool) {
	if f, err := strconv.ParseFloat(s, 64); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) && f >= 0 && f < 1e11 {
		return time.Unix(int64(f), 0).UTC(), true
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC(), true
	}
	return time.Time{}, false
}

func parseHistoryStep(s string) (time.Duration, bool) {
	if f, err := strconv.ParseFloat(s, 64); err == nil {
		if f < 1 || f > 1e8 || f != math.Trunc(f) {
			return 0, false
		}
		return time.Duration(f) * time.Second, true
	}
	d, err := time.ParseDuration(s)
	if err != nil || d < time.Second || d%time.Second != 0 {
		return 0, false
	}
	return d, true
}

// historyFail records a failure and answers the client.
func historyFail(w http.ResponseWriter, query string, status int, reason, msg string) {
	historyFailuresTotal.WithLabelValues(query, reason).Inc()
	jsonError(w, msg, status)
}

type historyParams struct {
	start, end time.Time
	step       time.Duration
	table      string
	knight     string
	trigger    string // a Trigger's name, exact
	chain      string // a chain's name, exact
}

func parseHistoryParams(r *http.Request, now time.Time) (historyParams, string) {
	q := r.URL.Query()
	p := historyParams{end: now.Truncate(time.Second)}
	if v := q.Get("end"); v != "" {
		t, ok := parseHistoryTime(v)
		if !ok {
			return p, "end must be RFC 3339 or unix seconds"
		}
		p.end = t
	}
	p.start = p.end.Add(-historyDefaultRange)
	if v := q.Get("start"); v != "" {
		t, ok := parseHistoryTime(v)
		if !ok {
			return p, "start must be RFC 3339 or unix seconds"
		}
		p.start = t
	}
	if !p.start.Before(p.end) {
		return p, "start must be before end"
	}
	rng := p.end.Sub(p.start)
	if rng > historyMaxRange {
		return p, "range is longer than 90 days"
	}
	if v := q.Get("step"); v != "" {
		s, ok := parseHistoryStep(v)
		if !ok {
			return p, "step must be a whole number of seconds or a duration such as 1h"
		}
		p.step = s
	} else {
		// About 120 points, in whole minutes, never below the minimum.
		p.step = (rng / 120).Truncate(time.Minute) + time.Minute
		if p.step < historyMinStep {
			p.step = historyMinStep
		}
	}
	if p.step < historyMinStep {
		return p, "step is shorter than 15s"
	}
	if p.step > historyMaxStep {
		return p, "step is longer than 7 days"
	}
	if int(rng/p.step)+1 > historyMaxPoints {
		return p, fmt.Sprintf("range and step give more than %d points; use a larger step", historyMaxPoints)
	}
	for key, dst := range map[string]*string{"table": &p.table, "knight": &p.knight, "trigger": &p.trigger, "chain": &p.chain} {
		v := q.Get(key)
		if v != "" && !historyLabelRe.MatchString(v) {
			return p, key + " has an invalid value"
		}
		*dst = v
	}
	return p, ""
}

func (c *historyClient) rangeSeries(ctx context.Context, hq *historyQuery, p historyParams) ([]historySeriesOut, error) {
	sel := historySelector(p)
	window := strconv.FormatInt(int64(p.step/time.Second), 10) + "s"
	out := []historySeriesOut{}
	budget := historyMaxBody
	for _, s := range hq.Series {
		v := url.Values{}
		v.Set("query", fmt.Sprintf(s.Expr, sel, window))
		v.Set("start", strconv.FormatInt(p.start.Unix(), 10))
		v.Set("end", strconv.FormatInt(p.end.Unix(), 10))
		v.Set("step", strconv.FormatInt(int64(p.step/time.Second), 10))
		pr, err := c.get(ctx, "/api/v1/query_range", v, &budget)
		if err != nil {
			return nil, err
		}
		for _, res := range pr.Data.Result {
			labels := map[string]string{}
			for k, val := range res.Metric {
				if k != "__name__" {
					labels[k] = val
				}
			}
			if s.Quantile != "" {
				labels["quantile"] = s.Quantile
			}
			pts := []historyPoint{}
			for _, raw := range res.Values {
				ts, ok1 := raw[0].(float64)
				str, ok2 := raw[1].(string)
				if !ok1 || !ok2 {
					continue
				}
				f, err := strconv.ParseFloat(str, 64)
				// NaN (a quantile over an empty window) is no point.
				if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
					continue
				}
				pts = append(pts, historyPoint{T: int64(ts), V: f})
			}
			if len(pts) > 0 {
				out = append(out, historySeriesOut{Labels: labels, Points: pts})
			}
		}
	}
	return out, nil
}

func historyQueryHandler(c *historyClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := mux.Vars(r)["query"]
		hq := findHistoryQuery(name)
		label := "unknown"
		if hq != nil {
			label = hq.Name
		}
		historyRequestsTotal.WithLabelValues(label).Inc()
		if hq == nil {
			historyFail(w, label, http.StatusNotFound, "not_found", "unknown history query")
			return
		}
		if c == nil {
			historyFail(w, label, http.StatusServiceUnavailable, "not_configured", "history is not configured (PROMETHEUS_URL is unset)")
			return
		}
		p, msg := parseHistoryParams(r, time.Now())
		if msg != "" {
			historyFail(w, label, http.StatusBadRequest, "bad_request", msg)
			return
		}
		// One deadline for the whole request, however many calls it makes.
		ctx, cancel := context.WithTimeout(r.Context(), c.timeout)
		defer cancel()
		series, err := c.rangeSeries(ctx, hq, p)
		if err != nil {
			var he *historyErr
			errors.As(err, &he)
			historyFail(w, label, he.status, he.reason, he.msg)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(map[string]any{
			"query": hq.Name, "unit": hq.Unit,
			"start": p.start.Unix(), "end": p.end.Unix(), "step": int64(p.step / time.Second),
			"table": p.table, "knight": p.knight, "trigger": p.trigger, "chain": p.chain,
			"series": series,
		})
	}
}

type historyIndexEntry struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Unit        string `json:"unit"`
	// Available is null when the server could not say.
	Available *bool `json:"available"`
}

// reach asks Prometheus for its oldest stored sample; ok is false when the
// server does not report it.
func (c *historyClient) reach(ctx context.Context) (time.Time, bool) {
	budget := historyMaxBody
	pr, err := c.get(ctx, "/api/v1/query", url.Values{"query": {"min(prometheus_tsdb_lowest_timestamp_seconds)"}}, &budget)
	if err != nil || len(pr.Data.Result) == 0 {
		return time.Time{}, false
	}
	str, ok := pr.Data.Result[0].Value[1].(string)
	if !ok {
		return time.Time{}, false
	}
	f, err := strconv.ParseFloat(str, 64)
	if err != nil || math.IsNaN(f) || f <= 0 || f > 1e11 {
		return time.Time{}, false
	}
	return time.Unix(int64(f), 0).UTC(), true
}

// present returns the set of the metric names that have a series anywhere in
// the last historyMaxRange, or nil when the server could not say. It looks
// back over time on purpose: an instant query would drop a metric as soon as
// every knight pod scaled to zero, hiding charts that still have history.
func (c *historyClient) present(ctx context.Context, now time.Time) map[string]bool {
	var names []string
	for _, q := range historyQueries {
		names = append(names, q.Metrics...)
	}
	v := url.Values{}
	v.Add("match[]", `{__name__=~"`+strings.Join(names, "|")+`"}`)
	v.Set("start", strconv.FormatInt(now.Add(-historyMaxRange).Unix(), 10))
	v.Set("end", strconv.FormatInt(now.Unix(), 10))
	budget := historyMaxBody
	body, err := c.getBody(ctx, "/api/v1/label/__name__/values", v, &budget)
	if err != nil {
		return nil
	}
	var lv struct {
		Status string   `json:"status"`
		Data   []string `json:"data"`
	}
	if json.Unmarshal(body, &lv) != nil || lv.Status != "success" {
		return nil
	}
	set := map[string]bool{}
	for _, n := range lv.Data {
		set[n] = true
	}
	return set
}

func historyIndexHandler(c *historyClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		historyRequestsTotal.WithLabelValues("list").Inc()
		if c == nil {
			historyFail(w, "list", http.StatusServiceUnavailable, "not_configured", "history is not configured (PROMETHEUS_URL is unset)")
			return
		}
		var (
			wg      sync.WaitGroup
			oldest  time.Time
			known   bool
			present map[string]bool
		)
		wg.Add(2)
		go func() { defer wg.Done(); oldest, known = c.reach(r.Context()) }()
		go func() { defer wg.Done(); present = c.present(r.Context(), time.Now()) }()
		wg.Wait()

		entries := make([]historyIndexEntry, 0, len(historyQueries))
		for _, q := range historyQueries {
			e := historyIndexEntry{Name: q.Name, Description: q.Description, Unit: q.Unit}
			if present != nil {
				ok := true
				for _, m := range q.Metrics {
					ok = ok && present[m]
				}
				e.Available = &ok
			}
			entries = append(entries, e)
		}
		resp := map[string]any{
			"configured": true, "queries": entries,
			"limits": map[string]any{
				"maxRangeSeconds": int64(historyMaxRange / time.Second),
				"minStepSeconds":  int64(historyMinStep / time.Second),
				"maxStepSeconds":  int64(historyMaxStep / time.Second),
				"maxPoints":       historyMaxPoints,
			},
			"reach": "unknown", "oldestSample": nil,
		}
		if known {
			resp["reach"] = "known"
			resp["oldestSample"] = oldest.Format(time.RFC3339)
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(resp)
	}
}
