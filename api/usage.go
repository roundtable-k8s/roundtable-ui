package main

// GET /api/usage: the table's usage (cost, tokens, task counts) by hour or
// day, read from the gateway's GET /v1/usage (#764, part of #752). The route
// stores and sums nothing: it validates the query, passes it on and relays the
// gateway's answer, including the oldest record time the gateway reports.
// Only work the table runs is counted; sessions of desktop or other clients
// are not.

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
	_ "time/tzdata" // the runtime image has no zoneinfo; tz must work there

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

const (
	usageTimeout      = 10 * time.Second
	usageMaxBody      = 2 << 20 // smaller than gatewayMaxBody: a usage answer is rows, not task output
	usageDefaultRange = 7 * 24 * time.Hour
	usageMaxRange     = 30 * 24 * time.Hour // the gateway's record retention (720h); it refuses longer ranges
	usageMaxHourRange = 7 * 24 * time.Hour  // at most 168 hourly buckets
	usageNotAvailable = "usage not available"
)

var usageGroups = map[string]bool{"knight": true, "model": true, "kind": true, "billing": true, "status": true, "chain": true}

var (
	usageRequestsTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "roundtable_ui_usage_requests_total",
		Help: "GET /api/usage requests that reached the gateway, by result (ok, unavailable, error).",
	}, []string{"result"})
	usageFailuresTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "roundtable_ui_usage_failures_total",
		Help: "GET /api/usage failures, by reason (unavailable, timeout, unreachable, too_large, upstream).",
	}, []string{"reason"})
)

func parseUsageQuery(r *http.Request, now time.Time) (url.Values, string) {
	in := r.URL.Query()
	q := url.Values{}
	end := now.UTC().Truncate(time.Second)
	if v := in.Get("end"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return nil, "end must be an RFC 3339 time"
		}
		end = t.UTC()
	}
	start := end.Add(-usageDefaultRange)
	if v := in.Get("start"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			return nil, "start must be an RFC 3339 time"
		}
		start = t.UTC()
	}
	if !start.Before(end) {
		return nil, "start must be before end"
	}
	if end.Sub(start) > usageMaxRange {
		return nil, "range must not exceed 30 days"
	}
	bucket := in.Get("bucket")
	switch bucket {
	case "", "day":
	case "hour":
		if end.Sub(start) > usageMaxHourRange {
			return nil, "range must not exceed 7 days with bucket=hour"
		}
	default:
		return nil, "bucket must be hour or day"
	}
	if bucket != "" {
		q.Set("bucket", bucket)
	}
	q.Set("since", start.Format(time.RFC3339))
	q.Set("until", end.Format(time.RFC3339))
	if v := in.Get("tz"); v != "" {
		if len(v) > 64 {
			return nil, "tz must be an IANA time zone name"
		}
		if _, err := time.LoadLocation(v); err != nil {
			return nil, "tz must be an IANA time zone name"
		}
		q.Set("tz", v)
	}
	for _, f := range []struct {
		key, msg string
		ok       func(string) bool
	}{
		{"table", "Invalid table name", validK8sName.MatchString},
		{"knight", "Invalid knight name", validKnightName.MatchString},
		{"chain", "Invalid chain name", validK8sName.MatchString},
	} {
		if v := in.Get(f.key); v != "" {
			if !f.ok(v) {
				return nil, f.msg
			}
			q.Set(f.key, v)
		}
	}
	if v := in.Get("groupBy"); v != "" {
		seen := map[string]bool{}
		for _, g := range strings.Split(v, ",") {
			if !usageGroups[g] || seen[g] {
				return nil, "groupBy must list distinct values of knight, model, kind, billing, status, chain"
			}
			seen[g] = true
		}
		q.Set("groupBy", v)
	}
	return q, ""
}

func usageHandler(g *gatewayClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if g == nil || g.baseURL == "" {
			jsonError(w, "Gateway not configured (set GATEWAY_URL)", http.StatusServiceUnavailable)
			return
		}
		q, msg := parseUsageQuery(r, time.Now())
		if msg != "" {
			jsonError(w, msg, http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), usageTimeout)
		defer cancel()
		status, b, hdr, err := g.doKeyed(ctx, routeLabel(r), http.MethodGet, "/v1/usage", q, nil, "")
		if err != nil {
			if errors.Is(err, context.Canceled) || r.Context().Err() == context.Canceled {
				g.fail(w, r, "/v1/usage", err) // client left: logs at debug, not a failure
				return
			}
			usageRequestsTotal.WithLabelValues("error").Inc()
			usageFailuresTotal.WithLabelValues(usageFailReason(err)).Inc()
			g.fail(w, r, "/v1/usage", err)
			return
		}
		switch {
		case status == http.StatusNotFound:
			// An older gateway has no usage route.
			usageRequestsTotal.WithLabelValues("unavailable").Inc()
			usageFailuresTotal.WithLabelValues("unavailable").Inc()
			jsonError(w, usageNotAvailable, http.StatusServiceUnavailable)
			return
		case len(b) > usageMaxBody:
			usageRequestsTotal.WithLabelValues("error").Inc()
			usageFailuresTotal.WithLabelValues("too_large").Inc()
			jsonError(w, "Gateway response too large", http.StatusBadGateway)
			return
		case status >= 400:
			usageRequestsTotal.WithLabelValues("error").Inc()
			usageFailuresTotal.WithLabelValues("upstream").Inc()
		default:
			usageRequestsTotal.WithLabelValues("ok").Inc()
		}
		relayGatewayAnswer(w, r, "/v1/usage", status, b, hdr)
	}
}

func usageFailReason(err error) string {
	var ne net.Error
	switch {
	case errors.Is(err, errGatewayBodyTooLarge):
		return "too_large"
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout()):
		return "timeout"
	default:
		return "unreachable"
	}
}
