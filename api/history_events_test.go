package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/mux"
)

type fakeRow struct {
	at time.Time
	js string
}

// fakeHistoryGateway serves the three lists with since/until/limit and a
// nextCursor, newest first, like the gateway does. failPath answers 500.
func fakeHistoryGateway(t *testing.T, rows map[string][]fakeRow, failPath string) (*mux.Router, *[]string) {
	t.Helper()
	var queries []string
	var mu sync.Mutex
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		queries = append(queries, r.URL.Path+"?"+r.URL.RawQuery)
		mu.Unlock()
		if r.URL.Path == failPath {
			http.Error(w, "boom secret", 500)
			return
		}
		list := append([]fakeRow(nil), rows[r.URL.Path]...)
		sort.SliceStable(list, func(i, j int) bool { return list[i].at.After(list[j].at) })
		q := r.URL.Query()
		since, _ := time.Parse(time.RFC3339Nano, q.Get("since"))
		until, _ := time.Parse(time.RFC3339Nano, q.Get("until"))
		limit, _ := strconv.Atoi(q.Get("limit"))
		var in []string
		for _, x := range list {
			if !x.at.Before(since) && x.at.Before(until) {
				in = append(in, x.js)
			}
		}
		key := map[string]string{"/v1/runs": "runs", "/v1/tasks": "tasks", "/v1/dead-letters": "deadLetters"}[r.URL.Path]
		body := map[string]any{}
		off, _ := strconv.Atoi(strings.TrimPrefix(q.Get("cursor"), "o"))
		if off > len(in) {
			off = len(in)
		}
		in = in[off:]
		if limit > 0 && len(in) > limit {
			in = in[:limit]
			body["nextCursor"] = "o" + strconv.Itoa(off+limit)
		}
		raws := []json.RawMessage{}
		for _, s := range in {
			raws = append(raws, json.RawMessage(s))
		}
		body[key] = raws
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(body)
	}))
	t.Cleanup(gw.Close)
	g := &gatewayClient{baseURL: gw.URL, http: gw.Client()}
	r := mux.NewRouter()
	r.HandleFunc("/api/history/events", historyEventsHandler(g)).Methods("GET")
	return r, &queries
}

var histBase = time.Now().UTC().Truncate(time.Second).Add(-2 * time.Hour)

func hevRun(name string, sec int) fakeRow {
	at := histBase.Add(time.Duration(sec) * time.Second)
	return fakeRow{at, fmt.Sprintf(`{"namespace":"ns","run":%q,"chain":"c1","phase":"Succeeded","createdAt":%q}`, name, at.Format(time.RFC3339))}
}
func hevTask(id string, sec int) fakeRow {
	at := histBase.Add(time.Duration(sec) * time.Second)
	return fakeRow{at, fmt.Sprintf(`{"taskId":%q,"knight":"k1","status":"failed","createdAt":%q}`, id, at.Format(time.RFC3339))}
}
func hevDead(id string, sec int) fakeRow {
	at := histBase.Add(time.Duration(sec) * time.Second)
	return fakeRow{at, fmt.Sprintf(`{"taskId":%q,"knight":"k1","chainName":"c2","state":"open","deadLetteredAt":%q,"updatedAt":%q}`, id, at.Format(time.RFC3339), at.Format(time.RFC3339))}
}

func hevRows(rows ...[]fakeRow) map[string][]fakeRow {
	return map[string][]fakeRow{"/v1/runs": rows[0], "/v1/tasks": rows[1], "/v1/dead-letters": rows[2]}
}

func getHistoryEvents(t *testing.T, r http.Handler, target string) (int, historyEventsResponse) {
	t.Helper()
	w := doReq(r, "GET", target, "")
	var resp historyEventsResponse
	if w.Code == 200 {
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("bad body %s", w.Body)
		}
	}
	return w.Code, resp
}

func eventIDs(es []historyEvent) []string {
	var out []string
	for _, e := range es {
		out = append(out, e.Kind+":"+e.ID)
	}
	return out
}

func TestHistoryEventsMergeOrderAndTies(t *testing.T) {
	rows := hevRows(
		[]fakeRow{hevRun("r1", 10), hevRun("r2", 30)},
		[]fakeRow{hevTask("t1", 20), hevTask("t2", 30), hevTask("t3", 30)},
		[]fakeRow{hevDead("d1", 30), hevDead("d2", 5)},
	)
	r, _ := fakeHistoryGateway(t, rows, "")
	code, resp := getHistoryEvents(t, r, "/api/history/events?since="+url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339)))
	if code != 200 {
		t.Fatalf("code %d", code)
	}
	want := "run:ns/r2 task:t3 task:t2 dead-letter:d1 task:t1 run:ns/r1 dead-letter:d2"
	if got := strings.Join(eventIDs(resp.Events), " "); got != want {
		t.Errorf("order\n got %s\nwant %s", got, want)
	}
	if resp.NextCursor != "" {
		t.Errorf("unexpected cursor")
	}
	for _, k := range historyKinds {
		if resp.Oldest[k] == "" {
			t.Errorf("no oldest for %s", k)
		}
	}
}

func TestHistoryEventsPagesCoverEveryRowOnce(t *testing.T) {
	var runs, tasks, dead []fakeRow
	want := map[string]bool{}
	for i := 0; i < 40; i++ {
		// Many equal timestamps across and within lists.
		sec := i / 4 * 10
		runs = append(runs, hevRun(fmt.Sprintf("r%02d", i), sec))
		tasks = append(tasks, hevTask(fmt.Sprintf("t%02d", i), sec))
		dead = append(dead, hevDead(fmt.Sprintf("d%02d", i), sec))
		want[fmt.Sprintf("run:ns/r%02d", i)] = true
		want[fmt.Sprintf("task:t%02d", i)] = true
		want[fmt.Sprintf("dead-letter:d%02d", i)] = true
	}
	r, _ := fakeHistoryGateway(t, hevRows(runs, tasks, dead), "")
	base := "/api/history/events?limit=7&since=" + url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339))
	target := base
	got := map[string]bool{}
	var order []historyEvent
	for page := 0; page < 100; page++ {
		code, resp := getHistoryEvents(t, r, target)
		if code != 200 {
			t.Fatalf("code %d", code)
		}
		if len(resp.Events) > 7 {
			t.Fatalf("page of %d", len(resp.Events))
		}
		for _, e := range resp.Events {
			k := e.Kind + ":" + e.ID
			if got[k] {
				t.Fatalf("row %s twice", k)
			}
			got[k] = true
			order = append(order, e)
		}
		if resp.NextCursor == "" {
			break
		}
		target = base + "&cursor=" + url.QueryEscape(resp.NextCursor)
	}
	if len(got) != len(want) {
		t.Fatalf("got %d rows, want %d", len(got), len(want))
	}
	for i := 1; i < len(order); i++ {
		if order[i].at.After(order[i-1].at) {
			t.Fatalf("not newest first at %d", i)
		}
	}
}

func TestHistoryEventsOneListFails(t *testing.T) {
	rows := hevRows([]fakeRow{hevRun("r1", 10)}, []fakeRow{hevTask("t1", 20)}, []fakeRow{hevDead("d1", 30)})
	r, _ := fakeHistoryGateway(t, rows, "/v1/tasks")
	code, resp := getHistoryEvents(t, r, "/api/history/events?since="+url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339)))
	if code != 200 {
		t.Fatalf("code %d", code)
	}
	if got := strings.Join(eventIDs(resp.Events), " "); got != "dead-letter:d1 run:ns/r1" {
		t.Errorf("events %s", got)
	}
	if len(resp.Errors) != 1 || resp.Errors[0].Kind != "task" || strings.Contains(resp.Errors[0].Error, "secret") {
		t.Errorf("errors %+v", resp.Errors)
	}
	if resp.NextCursor == "" {
		t.Errorf("failed list must stay in the cursor so a retry can read it")
	}
}

func TestHistoryEventsRangeAndFilters(t *testing.T) {
	rows := hevRows([]fakeRow{hevRun("old", 0), hevRun("in", 100), hevRun("late", 200)}, nil, []fakeRow{hevDead("d1", 100)})
	r, calls := fakeHistoryGateway(t, rows, "")
	since := histBase.Add(50 * time.Second).Format(time.RFC3339)
	until := histBase.Add(150 * time.Second).Format(time.RFC3339)
	code, resp := getHistoryEvents(t, r, "/api/history/events?kinds=run&since="+url.QueryEscape(since)+"&until="+url.QueryEscape(until))
	if code != 200 || strings.Join(eventIDs(resp.Events), " ") != "run:ns/in" {
		t.Fatalf("code %d events %v", code, eventIDs(resp.Events))
	}
	if _, ok := resp.Oldest["task"]; ok {
		t.Errorf("oldest for an unrequested kind")
	}
	// knight skips runs; chain skips tasks; outcome=succeeded skips dead letters.
	_, resp = getHistoryEvents(t, r, "/api/history/events?knight=k1&since="+url.QueryEscape(since))
	if resp.Skipped["run"] == "" {
		t.Errorf("skipped %v", resp.Skipped)
	}
	_, resp = getHistoryEvents(t, r, "/api/history/events?chain=c2&since="+url.QueryEscape(since))
	if resp.Skipped["task"] == "" || !strings.Contains(strings.Join(eventIDs(resp.Events), " "), "dead-letter:d1") {
		t.Errorf("chain filter: %v %v", resp.Skipped, eventIDs(resp.Events))
	}
	n := len(*calls)
	_, resp = getHistoryEvents(t, r, "/api/history/events?outcome=succeeded&since="+url.QueryEscape(since))
	if resp.Skipped["dead-letter"] == "" {
		t.Errorf("skipped %v", resp.Skipped)
	}
	for _, c := range (*calls)[n:] {
		if strings.HasPrefix(c, "/v1/runs") && !strings.Contains(c, "phase=Succeeded") || strings.HasPrefix(c, "/v1/dead-letters") {
			t.Errorf("gateway call %s", c)
		}
	}
}

func TestHistoryEventsBadInput(t *testing.T) {
	r, _ := fakeHistoryGateway(t, hevRows(nil, nil, nil), "")
	for _, q := range []string{
		"since=yesterday", "until=x", "kinds=run,bogus", "outcome=meh", "limit=0", "limit=x",
		"knight=a%20b", "chain=A_B", "cursor=e30",
		"since=2026-01-02T00:00:00Z&until=2026-01-01T00:00:00Z",
	} {
		if code, _ := getHistoryEvents(t, r, "/api/history/events?"+q); code != 400 {
			t.Errorf("%s: code %d", q, code)
		}
	}
}

func TestHistoryEventsCursorBoundToFilters(t *testing.T) {
	var runs []fakeRow
	for i := 0; i < 10; i++ {
		runs = append(runs, hevRun(fmt.Sprintf("r%d", i), i))
	}
	r, _ := fakeHistoryGateway(t, hevRows(runs, nil, nil), "")
	since := url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339))
	_, resp := getHistoryEvents(t, r, "/api/history/events?limit=3&since="+since)
	if resp.NextCursor == "" {
		t.Fatal("no cursor")
	}
	if code, _ := getHistoryEvents(t, r, "/api/history/events?limit=3&kinds=run&since="+since+"&cursor="+url.QueryEscape(resp.NextCursor)); code != 400 {
		t.Errorf("cursor reused with other filters: %d", code)
	}
}

func TestHistoryEventsRecordUnaltered(t *testing.T) {
	at := histBase.Add(time.Second)
	raw := fmt.Sprintf(`{"taskId":"t1","knight":"k1","status":"failed","error":"<b>x</b> & \"y\"\n","createdAt":%q}`, at.Format(time.RFC3339))
	r, _ := fakeHistoryGateway(t, hevRows(nil, []fakeRow{{at, raw}}, nil), "")
	_, resp := getHistoryEvents(t, r, "/api/history/events?since="+url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339)))
	if len(resp.Events) != 1 {
		t.Fatal("no events")
	}
	var a, b map[string]any
	_ = json.Unmarshal(resp.Events[0].Record, &a)
	_ = json.Unmarshal([]byte(raw), &b)
	if a["error"] != b["error"] {
		t.Errorf("record altered: %v", a["error"])
	}
}

func TestHistoryProxiesPassRange(t *testing.T) {
	r, calls := gatewayListRouter(t, 200, `{"tasks":[]}`)
	w := doReq(r, "GET", "/api/gateway/tasks?since=2026-01-01T00:00:00Z&until=2026-01-02T00:00:00Z&cursor=abc_1-2&bogus=1", "")
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	q, _ := url.ParseQuery((*calls)[0].query)
	if q.Get("since") != "2026-01-01T00:00:00Z" || q.Get("until") != "2026-01-02T00:00:00Z" || q.Get("cursor") != "abc_1-2" || q.Get("bogus") != "" {
		t.Errorf("query %v", q)
	}
	for _, bad := range []string{"since=x", "until=2026-01-01", "cursor=a%20b"} {
		if w := doReq(r, "GET", "/api/gateway/runs?"+bad, ""); w.Code != 400 {
			t.Errorf("%s: %d", bad, w.Code)
		}
	}
}

func TestHistoryDeadLettersProxyPassesRange(t *testing.T) {
	r, calls := deadLetterRouter(t, 200, `{"deadLetters":[]}`)
	if w := doReq(r, "GET", "/api/dead-letters?since=2026-01-01T00:00:00Z&cursor=c1", ""); w.Code != 200 {
		t.Fatalf("%d", w.Code)
	}
	if !strings.Contains((*calls)[0].query, "since=2026-01-01T00%3A00%3A00Z") || !strings.Contains((*calls)[0].query, "cursor=c1") {
		t.Errorf("query %q", (*calls)[0].query)
	}
}

func TestHistoryEventsRouteBeforeQuery(t *testing.T) {
	r := buildRouter(routerDeps{gateway: &gatewayClient{}, history: nil})
	w := doReq(r, "GET", "/api/history/events", "")
	if w.Code != 503 || !strings.Contains(w.Body.String(), "Gateway") {
		t.Errorf("got %d %s", w.Code, w.Body)
	}
}

func TestHistoryEventsSubSecondTimestampsPageToEnd(t *testing.T) {
	var tasks []fakeRow
	for i := 0; i < 30; i++ {
		at := histBase.Add(time.Duration(i) * time.Millisecond)
		tasks = append(tasks, fakeRow{at, fmt.Sprintf(`{"taskId":"t%02d","knight":"k1","status":"failed","createdAt":%q}`, i, at.Format(time.RFC3339Nano))})
	}
	// Ten more rows share one exact time, more than a page holds.
	same := histBase.Add(time.Hour)
	for i := 0; i < 10; i++ {
		tasks = append(tasks, fakeRow{same, fmt.Sprintf(`{"taskId":"s%02d","knight":"k1","status":"failed","createdAt":%q}`, i, same.Format(time.RFC3339Nano))})
	}
	r, _ := fakeHistoryGateway(t, hevRows(nil, tasks, nil), "")
	base := "/api/history/events?kinds=task&limit=3&since=" + url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339))
	target := base
	got := map[string]bool{}
	var last time.Time
	for page := 0; page < 100; page++ {
		code, resp := getHistoryEvents(t, r, target)
		if code != 200 {
			t.Fatalf("code %d", code)
		}
		for _, e := range resp.Events {
			if got[e.ID] {
				t.Fatalf("row %s twice", e.ID)
			}
			got[e.ID] = true
			if !last.IsZero() && e.at.After(last) {
				t.Fatalf("not newest first at %s", e.ID)
			}
			last = e.at
		}
		if resp.NextCursor == "" {
			break
		}
		target = base + "&cursor=" + url.QueryEscape(resp.NextCursor)
	}
	if len(got) != 40 {
		t.Fatalf("got %d rows, want 40", len(got))
	}
}

func TestHistoryEventsRunningSkipsTasks(t *testing.T) {
	r, calls := fakeHistoryGateway(t, hevRows(nil, []fakeRow{hevTask("t1", 0)}, nil), "")
	code, resp := getHistoryEvents(t, r, "/api/history/events?outcome=running&since="+url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339)))
	if code != 200 || resp.Skipped[kindTask] == "" {
		t.Fatalf("tasks not skipped: %d %v", code, resp.Skipped)
	}
	for _, c := range *calls {
		if strings.HasPrefix(c, "/v1/tasks") {
			t.Errorf("task list was read: %s", c)
		}
	}
}

func TestHistoryEventsMissingListKeyIsError(t *testing.T) {
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{}`)) }))
	defer gw.Close()
	rt := mux.NewRouter()
	rt.HandleFunc("/api/history/events", historyEventsHandler(&gatewayClient{baseURL: gw.URL, http: gw.Client()}))
	_, resp := getHistoryEvents(t, rt, "/api/history/events?kinds=task")
	if len(resp.Errors) != 1 || resp.NextCursor == "" {
		t.Fatalf("want one error and an open cursor: %+v", resp)
	}
}

func TestHistoryEventsReadsOnePagePerList(t *testing.T) {
	var runs, tasks []fakeRow
	for i := 0; i < 5; i++ {
		runs = append(runs, hevRun(fmt.Sprintf("r%d", i), i))
		tasks = append(tasks, hevTask(fmt.Sprintf("t%d", i), i))
	}
	r, calls := fakeHistoryGateway(t, hevRows(runs, tasks, nil), "")
	if code, _ := getHistoryEvents(t, r, "/api/history/events?limit=200&since="+url.QueryEscape(histBase.Add(-time.Hour).Format(time.RFC3339))); code != 200 {
		t.Fatalf("code %d", code)
	}
	if len(*calls) != 3 {
		t.Errorf("want one gateway call per list, got %v", *calls)
	}
}
