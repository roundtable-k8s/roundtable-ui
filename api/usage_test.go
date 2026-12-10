package main

import (
	"context"
	"go/parser"
	"go/token"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/mux"
	"github.com/prometheus/client_golang/prometheus/testutil"
)

func usageRouter(t *testing.T, h http.HandlerFunc) (*mux.Router, *[]string) {
	t.Helper()
	var qs []string
	var mu sync.Mutex
	gw := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		qs = append(qs, r.URL.Path+"?"+r.URL.RawQuery)
		mu.Unlock()
		h(w, r)
	}))
	t.Cleanup(gw.Close)
	r := mux.NewRouter()
	r.HandleFunc("/api/usage", usageHandler(&gatewayClient{baseURL: gw.URL, http: gw.Client()})).Methods("GET")
	return r, &qs
}

func TestUsageNormal(t *testing.T) {
	body := `{"oldestRecordAt":"2026-12-01T00:00:00Z","rows":[{"bucket":"2026-12-08T00:00:00Z","group":{"knight":"k1"},"tasks":2,"costUSD":1.5}]}`
	r, qs := usageRouter(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	})
	ok := testutil.ToFloat64(usageRequestsTotal.WithLabelValues("ok"))
	w := doReq(r, "GET", "/api/usage?start=2026-12-01T00:00:00Z&end=2026-12-08T00:00:00Z&table=dev&knight=k1&chain=c-1&bucket=day&tz=Europe/Berlin&groupBy=knight,model&bogus=1", "")
	if w.Code != 200 || w.Body.String() != body {
		t.Fatalf("got %d %s", w.Code, w.Body)
	}
	got := (*qs)[0]
	for _, want := range []string{"/v1/usage?", "since=2026-12-01T00%3A00%3A00Z", "until=2026-12-08T00%3A00%3A00Z", "table=dev", "knight=k1", "chain=c-1", "bucket=day", "tz=Europe%2FBerlin", "groupBy=knight%2Cmodel"} {
		if !strings.Contains(got, want) {
			t.Errorf("query %q lacks %q", got, want)
		}
	}
	if strings.Contains(got, "bogus") {
		t.Errorf("unknown key forwarded: %s", got)
	}
	if testutil.ToFloat64(usageRequestsTotal.WithLabelValues("ok"))-ok != 1 {
		t.Error("ok counter not incremented")
	}
}

func TestUsageOlderGateway404(t *testing.T) {
	r, _ := usageRouter(t, func(w http.ResponseWriter, _ *http.Request) { http.NotFound(w, nil) })
	f := testutil.ToFloat64(usageFailuresTotal.WithLabelValues("unavailable"))
	w := doReq(r, "GET", "/api/usage", "")
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "usage not available") {
		t.Fatalf("got %d %s", w.Code, w.Body)
	}
	if testutil.ToFloat64(usageFailuresTotal.WithLabelValues("unavailable"))-f != 1 {
		t.Error("failure counter not incremented")
	}
}

func TestUsageUnreachable(t *testing.T) {
	gw := httptest.NewServer(http.NotFoundHandler())
	g := &gatewayClient{baseURL: gw.URL, http: gw.Client()}
	gw.Close()
	r := mux.NewRouter()
	r.HandleFunc("/api/usage", usageHandler(g))
	f := testutil.ToFloat64(usageFailuresTotal.WithLabelValues("unreachable"))
	w := doReq(r, "GET", "/api/usage", "")
	if w.Code != http.StatusBadGateway {
		t.Fatalf("got %d %s", w.Code, w.Body)
	}
	if testutil.ToFloat64(usageFailuresTotal.WithLabelValues("unreachable"))-f != 1 {
		t.Error("failure counter not incremented")
	}
}

func TestUsageTimeout(t *testing.T) {
	release := make(chan struct{})
	r, _ := usageRouter(t, func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	})
	t.Cleanup(func() { close(release) })
	req := httptest.NewRequest("GET", "/api/usage", nil)
	// The handler's own timeout is fixed; shorten the client's to exercise
	// the same deadline path without waiting usageTimeout.
	ctx, cancel := context.WithTimeout(req.Context(), 50*time.Millisecond)
	defer cancel()
	w := httptest.NewRecorder()
	f := testutil.ToFloat64(usageFailuresTotal.WithLabelValues("timeout"))
	r.ServeHTTP(w, req.WithContext(ctx))
	if w.Code != http.StatusGatewayTimeout {
		t.Fatalf("got %d %s", w.Code, w.Body)
	}
	if testutil.ToFloat64(usageFailuresTotal.WithLabelValues("timeout"))-f != 1 {
		t.Error("timeout counter not incremented")
	}
}

func TestUsageTooLarge(t *testing.T) {
	r, _ := usageRouter(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(strings.Repeat("x", usageMaxBody+1)))
	})
	if w := doReq(r, "GET", "/api/usage", ""); w.Code != http.StatusBadGateway {
		t.Fatalf("got %d", w.Code)
	}
}

func TestUsageInvalid(t *testing.T) {
	r, qs := usageRouter(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(`{}`)) })
	for _, q := range []string{
		"start=yesterday", "end=nope",
		"start=2026-12-08T00:00:00Z&end=2026-12-01T00:00:00Z",
		"start=2026-10-01T00:00:00Z&end=2026-12-01T00:00:00Z",
		"start=2026-11-01T00:00:00Z&end=2026-12-01T12:00:00Z",
		"bucket=week",
		"bucket=hour&start=2026-12-01T00:00:00Z&end=2026-12-20T00:00:00Z",
		"tz=Mars/Base", "tz=" + strings.Repeat("a", 100),
		"table=Bad_Name", "knight=1x", "chain=a%20b",
		"groupBy=cost", "groupBy=knight,knight", "groupBy=knight,",
	} {
		if w := doReq(r, "GET", "/api/usage?"+q, ""); w.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d %s", q, w.Code, w.Body)
		}
	}
	if len(*qs) != 0 {
		t.Errorf("invalid requests reached the gateway: %v", *qs)
	}
}

func TestUsageGatewayNotConfigured(t *testing.T) {
	r := mux.NewRouter()
	r.HandleFunc("/api/usage", usageHandler(&gatewayClient{}))
	if w := doReq(r, "GET", "/api/usage", ""); w.Code != http.StatusServiceUnavailable {
		t.Fatalf("got %d", w.Code)
	}
}

func TestGatewayRouteTemplateUsage(t *testing.T) {
	if got := gatewayRouteTemplate("/v1/usage"); got != "/v1/usage" {
		t.Fatalf("got %q", got)
	}
}

// The runtime image (alpine, no tzdata) cannot resolve zone names unless the
// binary embeds them, so usage.go must import time/tzdata.
func TestUsageEmbedsTzdata(t *testing.T) {
	f, err := parser.ParseFile(token.NewFileSet(), "usage.go", nil, parser.ImportsOnly)
	if err != nil {
		t.Fatal(err)
	}
	for _, im := range f.Imports {
		if im.Path.Value == `"time/tzdata"` {
			return
		}
	}
	t.Fatal("usage.go does not import time/tzdata")
}

func TestUsageCancelledNotCounted(t *testing.T) {
	r, _ := usageRouter(t, func(w http.ResponseWriter, r *http.Request) { <-r.Context().Done() })
	req := httptest.NewRequest("GET", "/api/usage", nil)
	ctx, cancel := context.WithCancel(req.Context())
	time.AfterFunc(50*time.Millisecond, cancel)
	before := testutil.ToFloat64(usageFailuresTotal.WithLabelValues("unreachable")) + testutil.ToFloat64(usageRequestsTotal.WithLabelValues("error"))
	r.ServeHTTP(httptest.NewRecorder(), req.WithContext(ctx))
	after := testutil.ToFloat64(usageFailuresTotal.WithLabelValues("unreachable")) + testutil.ToFloat64(usageRequestsTotal.WithLabelValues("error"))
	if after != before {
		t.Fatal("cancelled request counted as a failure")
	}
}
