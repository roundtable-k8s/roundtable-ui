package main

// Merged history of runs, tasks and dead letters (#761, part of #752).
//
// GET /api/history/events reads at most one page from each of the gateway's
// three lists (/v1/runs?source=all, /v1/tasks, /v1/dead-letters) and returns
// them as one newest-first page.
//
// Tasks come from the gateway's task list, not from the JetStream results
// streams that GET /api/tasks reads: the gateway list has the time range and
// paging, and its records carry the gateway's own status. Two sources for one
// list would disagree, so the History view uses only the gateway's.
//
// The cursor holds a position per list, not the gateway's cursors: a merged
// page uses only part of each fetched page, so the next request asks each list
// again from the last row it consumed. A position is the time of that row plus
// the ids of the consumed rows with that exact time, so rows that share a
// timestamp are neither repeated nor skipped.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	historyEventsDefaultLimit = 50
	historyEventsMaxLimit     = 200
	historyEventsDefaultRange = 24 * time.Hour
)

// History kinds, in tie-break order: rows with equal timestamps list runs
// before tasks before dead letters.
const (
	kindRun        = "run"
	kindTask       = "task"
	kindDeadLetter = "dead-letter"
)

var historyKinds = []string{kindRun, kindTask, kindDeadLetter}

// historyOutcomes are the values of the outcome filter.
var historyOutcomes = map[string]bool{"succeeded": true, "failed": true, "running": true, "pending": true}

// historyRetention is how far back each list can serve, from the gateway's
// settings: gateway.runTTL (24h), gateway.taskTTL (168h) and the dead-letter
// stream's deadLetterMaxAge (720h). The run list with source=all also holds
// schedule runs for longer (gateway.scheduleRuns.resultRetention, 720h), so
// the operator can raise it with HISTORY_RETENTION_RUN, _TASK, _DEAD_LETTER
// (Go durations such as 720h).
func historyRetention(kind string) time.Duration {
	def := map[string]time.Duration{kindRun: 24 * time.Hour, kindTask: 168 * time.Hour, kindDeadLetter: 720 * time.Hour}[kind]
	name := "HISTORY_RETENTION_" + strings.ToUpper(strings.ReplaceAll(kind, "-", "_"))
	if d, err := time.ParseDuration(os.Getenv(name)); err == nil && d > 0 {
		return d
	}
	return def
}

// historyPos is the position in one list: everything newer than T, and the
// rows at exactly T whose ids are listed, has been returned.
type historyPos struct {
	T    string   `json:"t,omitempty"` // RFC 3339 with nanoseconds; empty = at the start
	IDs  []string `json:"ids,omitempty"`
	Done bool     `json:"done,omitempty"`
}

// historyCursor is the decoded cursor. Q binds it to the request's filters.
type historyCursor struct {
	Q string `json:"q"`
	// S and U are the resolved range, so a request that leaves until open
	// (now) pages through one fixed range.
	S   string                `json:"s"`
	U   string                `json:"u"`
	Pos map[string]historyPos `json:"p"`
}

func encodeHistoryCursor(c historyCursor) string {
	b, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(b)
}

func decodeHistoryCursor(s string) (historyCursor, bool) {
	var c historyCursor
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil || json.Unmarshal(b, &c) != nil || c.Pos == nil {
		return c, false
	}
	for k, p := range c.Pos {
		if k != kindRun && k != kindTask && k != kindDeadLetter {
			return c, false
		}
		if p.T != "" {
			if _, err := time.Parse(time.RFC3339Nano, p.T); err != nil {
				return c, false
			}
		}
		if len(p.IDs) > historyEventsMaxLimit*2 {
			return c, false
		}
	}
	return c, true
}

// historyEvent is one row of the merged page. Record is the gateway's own
// record, relayed byte for byte, so row text from knights and issues is not
// altered.
type historyEvent struct {
	Kind    string          `json:"kind"`
	ID      string          `json:"id"`
	Time    string          `json:"time"`
	Outcome string          `json:"outcome,omitempty"`
	Knight  string          `json:"knight,omitempty"`
	Chain   string          `json:"chain,omitempty"`
	Record  json.RawMessage `json:"record"`

	at  time.Time
	key string // identity within its kind, used by the cursor
}

// historyListError reports a list that could not be read.
type historyListError struct {
	Kind  string `json:"kind"`
	Error string `json:"error"`
}

type historyEventsResponse struct {
	Events     []historyEvent `json:"events"`
	NextCursor string         `json:"nextCursor,omitempty"`
	// Oldest is an estimate per kind from the retention settings (now minus
	// the retention), not the time of the oldest row actually stored.
	Oldest  map[string]string  `json:"oldest"`
	Errors  []historyListError `json:"errors,omitempty"`
	Skipped map[string]string  `json:"skipped,omitempty"` // kind -> why it was not read
	Since   string             `json:"since"`
	Until   string             `json:"until"`
}

// historyFilter is the validated request.
type historyFilter struct {
	since, until time.Time
	kinds        map[string]bool
	knight       string
	chain        string
	outcome      string
	limit        int
	// rawSince and rawUntil are the request's values, "" when absent.
	rawSince, rawUntil string
}

func (f historyFilter) fingerprint() string {
	ks := []string{}
	for _, k := range historyKinds {
		if f.kinds[k] {
			ks = append(ks, k)
		}
	}
	return strings.Join([]string{f.rawSince, f.rawUntil, strings.Join(ks, ","), f.knight, f.chain, f.outcome}, "|")
}

func parseHistoryFilter(w http.ResponseWriter, r *http.Request, now time.Time) (historyFilter, bool) {
	q := r.URL.Query()
	f := historyFilter{until: now.UTC(), rawSince: q.Get("since"), rawUntil: q.Get("until"), kinds: map[string]bool{}, limit: historyEventsDefaultLimit}
	bad := func(msg string) (historyFilter, bool) {
		jsonError(w, msg, http.StatusBadRequest)
		return f, false
	}
	if v := q.Get("until"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return bad("until must be an RFC 3339 time")
		}
		f.until = t.UTC()
	}
	f.since = f.until.Add(-historyEventsDefaultRange)
	if v := q.Get("since"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return bad("since must be an RFC 3339 time")
		}
		f.since = t.UTC()
	}
	if !f.since.Before(f.until) {
		return bad("since must be before until")
	}
	if v := q.Get("kinds"); v == "" {
		for _, k := range historyKinds {
			f.kinds[k] = true
		}
	} else {
		for _, k := range strings.Split(v, ",") {
			if k != kindRun && k != kindTask && k != kindDeadLetter {
				return bad("kinds must be a comma-separated list of run, task, dead-letter")
			}
			f.kinds[k] = true
		}
	}
	if v := q.Get("knight"); v != "" {
		if !validKnightName.MatchString(v) {
			return bad("Invalid knight name")
		}
		f.knight = v
	}
	if v := q.Get("chain"); v != "" {
		if !validK8sName.MatchString(v) {
			return bad("Invalid chain name")
		}
		f.chain = v
	}
	if v := q.Get("outcome"); v != "" {
		if !historyOutcomes[v] {
			return bad("outcome must be one of succeeded, failed, running, pending")
		}
		f.outcome = v
	}
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return bad("limit must be a positive integer")
		}
		f.limit = min(n, historyEventsMaxLimit)
	}
	return f, true
}

// historyFetch is the result of reading one list.
type historyFetch struct {
	rows []historyEvent // raw rows of the page, newest first, local filters not yet applied
	more bool           // the gateway has more rows past this page
	err  error
}

// historyKindSkip says why a kind is not read for the given filters, or "".
// Runs have no knight and tasks have no chain; a dead letter is always a
// failure.
func historyKindSkip(kind string, f historyFilter) string {
	switch kind {
	case kindRun:
		if f.knight != "" {
			return "runs have no knight"
		}
	case kindTask:
		if f.chain != "" {
			return "tasks have no chain"
		}
		if f.outcome == "running" {
			return "tasks are pending, succeeded or failed, never running"
		}
	case kindDeadLetter:
		if f.outcome != "" && f.outcome != "failed" {
			return "dead letters are failures"
		}
	}
	return ""
}

// historyListQuery builds the gateway query for one list. The range starts at the
// position: until is the position's time plus 1 ns (the gateway takes fractional
// seconds), so that rows at the position time itself are read again and then
// skipped by id, and no older row is crowded out by rows already returned.
func historyListQuery(kind string, f historyFilter, pos historyPos, want int) url.Values {
	q := url.Values{}
	until := f.until
	if pos.T != "" {
		if t, err := time.Parse(time.RFC3339Nano, pos.T); err == nil {
			if u := t.UTC().Add(time.Nanosecond); u.Before(until) {
				until = u
			}
		}
	}
	q.Set("since", f.since.Format(time.RFC3339Nano))
	q.Set("until", until.Format(time.RFC3339Nano))
	max := gatewayListMax
	if kind == kindDeadLetter {
		max = deadLetterListMax
	}
	q.Set("limit", strconv.Itoa(min(want, max)))
	switch kind {
	case kindRun:
		q.Set("source", "all")
		if f.chain != "" {
			q.Set("chain", f.chain)
		}
		if f.outcome != "" {
			q.Set("phase", strings.ToUpper(f.outcome[:1])+f.outcome[1:])
		}
	case kindTask:
		if f.knight != "" {
			q.Set("knight", f.knight)
		}
		if f.outcome != "" {
			q.Set("status", f.outcome)
		}
	case kindDeadLetter:
		if f.knight != "" {
			q.Set("knight", f.knight)
		}
	}
	return q
}

var historyPaths = map[string]string{kindRun: "/v1/runs", kindTask: "/v1/tasks", kindDeadLetter: "/v1/dead-letters"}
var historyListKeys = map[string]string{kindRun: "runs", kindTask: "tasks", kindDeadLetter: "deadLetters"}

// historyRow is the part of a gateway record the merge reads.
type historyRow struct {
	Namespace    string `json:"namespace"`
	Run          string `json:"run"`
	Chain        string `json:"chain"`
	Phase        string `json:"phase"`
	TaskID       string `json:"taskId"`
	Table        string `json:"table"`
	Knight       string `json:"knight"`
	Status       string `json:"status"`
	State        string `json:"state"`
	ChainName    string `json:"chainName"`
	CreatedAt    string `json:"createdAt"`
	DeadLettered string `json:"deadLetteredAt"`
	UpdatedAt    string `json:"updatedAt"`
}

func toHistoryEvent(kind string, raw json.RawMessage) (historyEvent, bool) {
	var h historyRow
	if json.Unmarshal(raw, &h) != nil {
		return historyEvent{}, false
	}
	e := historyEvent{Kind: kind, Record: raw, Knight: h.Knight}
	ts := h.CreatedAt
	switch kind {
	case kindRun:
		if h.Run == "" {
			return e, false
		}
		e.key = h.Namespace + "/" + h.Run
		e.ID = e.key
		e.Chain = h.Chain
		e.Outcome = strings.ToLower(h.Phase)
	case kindTask:
		if h.TaskID == "" {
			return e, false
		}
		e.key, e.ID, e.Outcome = h.TaskID, h.TaskID, strings.ToLower(h.Status)
	case kindDeadLetter:
		if h.TaskID == "" {
			return e, false
		}
		e.key = h.Table + "/" + h.TaskID
		e.ID = h.TaskID
		e.Chain = h.ChainName
		e.Outcome = "failed"
		ts = h.DeadLettered
		if ts == "" {
			ts = h.UpdatedAt
		}
	}
	t, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		return e, false
	}
	e.at, e.Time = t.UTC(), t.UTC().Format(time.RFC3339Nano)
	return e, true
}

// historyFetchPages is the most gateway pages read for one list in one request,
// when rows at the position time fill whole pages.
const historyFetchPages = 20

// fetchHistoryList reads one list from its position. Normally that is one
// gateway page; when the rows already returned at the position time fill the
// page, it follows the gateway's own cursor until there are rows not yet
// returned (or enough of them).
func fetchHistoryList(ctx context.Context, g *gatewayClient, kind string, f historyFilter, pos historyPos) historyFetch {
	// Rows at the position time are read again, so ask for that many more.
	q := historyListQuery(kind, f, pos, f.limit+len(pos.IDs)+1)
	seen := map[string]bool{}
	for _, id := range pos.IDs {
		seen[id] = true
	}
	out := historyFetch{}
	fresh := 0
	for page := 0; page < historyFetchPages; page++ {
		status, b, err := g.do(ctx, "/api/history/events", http.MethodGet, historyPaths[kind], q, nil)
		if err != nil {
			slog.WarnContext(ctx, "history list failed", "kind", kind, "error", err)
			return historyFetch{err: fmt.Errorf("gateway unavailable")}
		}
		if status != http.StatusOK {
			slog.WarnContext(ctx, "history list status", "kind", kind, "status", status)
			return historyFetch{err: fmt.Errorf("gateway answered %d", status)}
		}
		var body map[string]json.RawMessage
		if json.Unmarshal(b, &body) != nil {
			return historyFetch{err: fmt.Errorf("gateway answer is not JSON")}
		}
		v, ok := body[historyListKeys[kind]]
		var list []json.RawMessage
		if !ok || json.Unmarshal(v, &list) != nil {
			return historyFetch{err: fmt.Errorf("gateway answer has no %s list", historyListKeys[kind])}
		}
		var next string
		_ = json.Unmarshal(body["nextCursor"], &next)
		out.more = next != ""
		for _, raw := range list {
			if e, ok := toHistoryEvent(kind, raw); ok {
				out.rows = append(out.rows, e)
				if !seen[e.key] {
					fresh++
				}
			}
		}
		if next == "" || fresh > f.limit {
			break
		}
		q.Set("cursor", next)
	}
	// The gateway sorts by its own key; the merge needs time, then id.
	sortHistory(out.rows)
	return out
}

// historyBefore orders rows newest first; equal times go by kind, then by id
// descending, so the order is the same on every request.
func historyBefore(a, b historyEvent) bool {
	if !a.at.Equal(b.at) {
		return a.at.After(b.at)
	}
	if a.Kind != b.Kind {
		return kindRank(a.Kind) < kindRank(b.Kind)
	}
	return a.key > b.key
}

func kindRank(k string) int {
	for i, v := range historyKinds {
		if v == k {
			return i
		}
	}
	return len(historyKinds)
}

func sortHistory(rows []historyEvent) {
	sort.SliceStable(rows, func(i, j int) bool { return historyBefore(rows[i], rows[j]) })
}

// keepHistoryRow applies the filters the gateway list cannot.
func keepHistoryRow(e historyEvent, f historyFilter) bool {
	if e.Kind == kindDeadLetter && f.chain != "" && e.Chain != f.chain {
		return false
	}
	return true
}

// mergeHistoryEvents builds one page from the fetched lists. It returns the
// page and the new position of each list; lists that failed keep their
// position so a retry can read them.
func mergeHistoryEvents(f historyFilter, in map[string]historyPos, fetched map[string]historyFetch) ([]historyEvent, map[string]historyPos) {
	out := map[string]historyPos{}
	for k, p := range in {
		out[k] = p
	}
	// Per list: rows not yet returned, after the position's skip rule.
	type listState struct {
		raw  []historyEvent
		kept []historyEvent
		more bool
	}
	states := map[string]*listState{}
	boundary := time.Time{} // oldest time up to which every list is complete
	for kind, ft := range fetched {
		if ft.err != nil {
			continue
		}
		pos := in[kind]
		st := &listState{more: ft.more}
		var posAt time.Time
		if pos.T != "" {
			posAt, _ = time.Parse(time.RFC3339Nano, pos.T)
		}
		seen := map[string]bool{}
		for _, id := range pos.IDs {
			seen[id] = true
		}
		for _, e := range ft.rows {
			if pos.T != "" && (e.at.After(posAt) || (e.at.Equal(posAt) && seen[e.key])) {
				continue // already returned
			}
			st.raw = append(st.raw, e)
			if keepHistoryRow(e, f) {
				st.kept = append(st.kept, e)
			}
		}
		states[kind] = st
		if st.more && len(st.raw) > 0 {
			if last := st.raw[len(st.raw)-1].at; last.After(boundary) {
				boundary = last
			}
		}
	}
	// A list with more rows past its page is complete only down to its last
	// row; nothing older than that may be returned yet.
	var cands []historyEvent
	for _, st := range states {
		for _, e := range st.kept {
			if e.at.Before(boundary) {
				continue
			}
			cands = append(cands, e)
		}
	}
	sortHistory(cands)
	if len(cands) > f.limit {
		cands = cands[:f.limit]
	}
	emitted := map[string]bool{}
	for _, e := range cands {
		emitted[e.Kind+"\x00"+e.key] = true
	}
	for kind, st := range states {
		// Consumed: raw rows up to the first kept row that was not returned.
		n := len(st.raw)
		for i, e := range st.raw {
			if keepHistoryRow(e, f) && !emitted[kind+"\x00"+e.key] {
				n = i
				break
			}
		}
		consumed := st.raw[:n]
		p := in[kind]
		if len(consumed) > 0 {
			last := consumed[len(consumed)-1].at
			ids := []string{}
			if p.T != "" {
				if pt, _ := time.Parse(time.RFC3339Nano, p.T); pt.Equal(last) {
					ids = append(ids, p.IDs...)
				}
			}
			for _, e := range consumed {
				if e.at.Equal(last) {
					ids = append(ids, e.key)
				}
			}
			p = historyPos{T: last.Format(time.RFC3339Nano), IDs: ids}
		}
		p.Done = n == len(st.raw) && !st.more
		out[kind] = p
	}
	return cands, out
}

// historyEventsHandler serves GET /api/history/events.
func historyEventsHandler(g *gatewayClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if g == nil || g.baseURL == "" {
			jsonError(w, "Gateway not configured (set GATEWAY_URL)", http.StatusServiceUnavailable)
			return
		}
		now := time.Now()
		f, ok := parseHistoryFilter(w, r, now)
		if !ok {
			return
		}
		fp := f.fingerprint()
		pos := map[string]historyPos{}
		if c := r.URL.Query().Get("cursor"); c != "" {
			cur, ok := decodeHistoryCursor(c)
			s, errS := time.Parse(time.RFC3339Nano, cur.S)
			u, errU := time.Parse(time.RFC3339Nano, cur.U)
			if !ok || cur.Q != fp || errS != nil || errU != nil || !s.Before(u) {
				jsonError(w, "Invalid cursor", http.StatusBadRequest)
				return
			}
			pos, f.since, f.until = cur.Pos, s.UTC(), u.UTC()
		}

		resp := historyEventsResponse{
			Events: []historyEvent{},
			Oldest: map[string]string{},
			Since:  f.since.Format(time.RFC3339),
			Until:  f.until.Format(time.RFC3339),
		}
		fetched := map[string]historyFetch{}
		var mu sync.Mutex
		var wg sync.WaitGroup
		for _, kind := range historyKinds {
			if !f.kinds[kind] {
				continue
			}
			resp.Oldest[kind] = now.Add(-historyRetention(kind)).UTC().Format(time.RFC3339)
			if why := historyKindSkip(kind, f); why != "" {
				if resp.Skipped == nil {
					resp.Skipped = map[string]string{}
				}
				resp.Skipped[kind] = why
				continue
			}
			if pos[kind].Done {
				continue
			}
			wg.Add(1)
			go func(kind string) {
				defer wg.Done()
				ft := fetchHistoryList(r.Context(), g, kind, f, pos[kind])
				mu.Lock()
				fetched[kind] = ft
				mu.Unlock()
			}(kind)
		}
		wg.Wait()
		if r.Context().Err() != nil {
			return
		}
		for _, kind := range historyKinds {
			if ft, ok := fetched[kind]; ok && ft.err != nil {
				resp.Errors = append(resp.Errors, historyListError{Kind: kind, Error: ft.err.Error()})
			}
		}

		events, next := mergeHistoryEvents(f, pos, fetched)
		if events != nil {
			resp.Events = events
		}
		// More pages exist while any list asked for is neither done nor skipped.
		more := false
		for _, kind := range historyKinds {
			if !f.kinds[kind] || historyKindSkip(kind, f) != "" {
				continue
			}
			if !next[kind].Done {
				more = true
			}
		}
		if more {
			resp.NextCursor = encodeHistoryCursor(historyCursor{Q: fp, S: f.since.Format(time.RFC3339Nano), U: f.until.Format(time.RFC3339Nano), Pos: next})
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		_ = json.NewEncoder(w).Encode(resp)
	}
}
