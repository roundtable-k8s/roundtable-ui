package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"testing"
	"time"

	"github.com/nats-io/nats.go/jetstream"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/dynamic/fake"
	k8sfake "k8s.io/client-go/kubernetes/fake"
)

// updateGolden rewrites the contract golden files: go test -run TestFixtureContract -update
var updateGolden = flag.Bool("update", false, "rewrite the UI contract golden files in ui/src/test/fixtures/api/contract")

// contractGoldenDir holds the API's real responses; ui/src/test/contract.test.ts
// checks the UI fixtures (ui/src/test/fixtures/pageApi.ts) against them.
const contractGoldenDir = "../ui/src/test/fixtures/api/contract"

// contractNow is the fixed clock of the contract inputs.
var contractNow = time.Date(2026, 11, 27, 9, 0, 0, 0, time.UTC)

// contractEndpoints are the Go-built endpoints the dashboard reads, each
// written to <golden>.json. Chain details are added per input chain, as
// chain-detail-<name>.
var contractEndpoints = []struct{ path, golden string }{
	{"/api/chains", "chains"},
	{"/api/fleet", "fleet"},
	{"/api/roundtables", "roundtables"},
	{"/api/triggers", "triggers"},
	{"/api/running", "running"},
	{"/api/queues", "queues"},
	{"/api/health", "health"},
	{"/api/cards", "cards"},
	{"/api/missions", "missions"},
}

// TestFixtureContract runs the real handlers against the inputs in
// testdata/contract (and testdata/chains) and compares every response with
// its golden file. Run with -update to rewrite them after an intended change,
// then make the UI fixtures follow (the Vitest contract test fails until they do).
func TestFixtureContract(t *testing.T) {
	router, chains := contractRouter(t)
	endpoints := contractEndpoints
	for _, name := range chains {
		endpoints = append(endpoints, struct{ path, golden string }{"/api/chains/" + name, "chain-detail-" + name})
	}
	for _, ep := range endpoints {
		t.Run(ep.golden, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ep.path, nil))
			if rec.Code != http.StatusOK {
				t.Fatalf("GET %s: status %d, body %s", ep.path, rec.Code, rec.Body.String())
			}
			got := normalizeContractJSON(t, ep.path, rec.Body.Bytes())
			file := filepath.Join(contractGoldenDir, ep.golden+".json")
			if *updateGolden {
				if err := os.MkdirAll(contractGoldenDir, 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(file, got, 0o644); err != nil {
					t.Fatal(err)
				}
				return
			}
			want, err := os.ReadFile(file)
			if err != nil {
				t.Fatalf("read golden %s: %v (run `go test -run TestFixtureContract -update` to create it)", file, err)
			}
			if !bytes.Equal(got, want) {
				t.Errorf("GET %s differs from %s; if the change is intended run `go test -run TestFixtureContract -update`, then update the UI fixtures.\ngot:\n%s\nwant:\n%s", ep.path, file, got, want)
			}
		})
	}
}

// volatileTime matches the times the handlers derive from the wall clock.
var volatileAge = regexp.MustCompile(`^\d+(h\d+m)?\d*(\.\d+)?m?s$|^\d+[dhm]$`)

// normalizeContractJSON indents the response and pins values that depend on
// the wall clock (ages), so the golden files are stable.
func normalizeContractJSON(t *testing.T, path string, body []byte) []byte {
	t.Helper()
	var v any
	if err := json.Unmarshal(body, &v); err != nil {
		t.Fatalf("GET %s: invalid JSON %s: %v", path, body, err)
	}
	var walk func(any) any
	walk = func(x any) any {
		switch x := x.(type) {
		case map[string]any:
			for k, val := range x {
				if s, ok := val.(string); ok && k == "age" && volatileAge.MatchString(s) {
					x[k] = "72h0m0s"
					continue
				}
				x[k] = walk(val)
			}
		case []any:
			for i := range x {
				x[i] = walk(x[i])
			}
		}
		return x
	}
	v = walk(v)
	out, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	return append(out, '\n')
}

func loadContractInputs(t *testing.T, name string) []map[string]any {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", "contract", name))
	if err != nil {
		t.Fatal(err)
	}
	var out []map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return out
}

// contractRouter seeds fake Kubernetes, JetStream and NATS backends from
// testdata and returns the real router and the names of the seeded chains.
func contractRouter(t *testing.T) (http.Handler, []string) {
	t.Helper()
	const ns = "roundtable"

	oldDyn, oldK8s, oldQ, oldNow := dynClient, k8sClient, queues, queueNow
	t.Cleanup(func() {
		dynClient, k8sClient, queues, queueNow = oldDyn, oldK8s, oldQ, oldNow
		resetListCache()
	})
	resetListCache()
	// galahad runs one ready pod; the other knights have none.
	podStart := metav1.NewTime(time.Date(2026, 11, 24, 9, 0, 30, 0, time.UTC))
	k8sClient = k8sfake.NewSimpleClientset(&corev1.Pod{
		ObjectMeta: metav1.ObjectMeta{
			Name: "galahad-7f9c-aaaaa", Namespace: ns, CreationTimestamp: podStart,
			Labels: map[string]string{"app.kubernetes.io/name": "knight", "app.kubernetes.io/instance": "galahad"},
		},
		Spec: corev1.PodSpec{NodeName: "node-1", Containers: []corev1.Container{{Name: "knight", Image: "ghcr.io/roundtable/knight:v1"}}},
		Status: corev1.PodStatus{
			Phase: corev1.PodRunning, StartTime: &podStart,
			Conditions: []corev1.PodCondition{{Type: corev1.PodReady, Status: corev1.ConditionTrue}},
			ContainerStatuses: []corev1.ContainerStatus{{Name: "knight", Ready: true, RestartCount: 1, Image: "ghcr.io/roundtable/knight:v1",
				State: corev1.ContainerState{Running: &corev1.ContainerStateRunning{StartedAt: podStart}}}},
		},
	})
	dynClient = fake.NewSimpleDynamicClientWithCustomListKinds(runtime.NewScheme(),
		map[schema.GroupVersionResource]string{
			missionGVR:    "MissionList",
			chainGVR:      "ChainList",
			roundTableGVR: "RoundTableList",
			knightGVR:     "KnightList",
			triggerGVR:    "TriggerList",
		})
	ctx := context.Background()
	create := func(gvr schema.GroupVersionResource, obj map[string]any) {
		t.Helper()
		u := &unstructured.Unstructured{Object: obj}
		u.SetNamespace(ns)
		if _, err := dynClient.Resource(gvr).Namespace(ns).Create(ctx, u, metav1.CreateOptions{}); err != nil {
			t.Fatalf("seed %s %s: %v", u.GetKind(), u.GetName(), err)
		}
	}
	for _, o := range loadContractInputs(t, "knights.json") {
		create(knightGVR, o)
	}
	for _, o := range loadContractInputs(t, "roundtables.json") {
		create(roundTableGVR, o)
	}
	for _, o := range loadContractInputs(t, "missions.json") {
		create(missionGVR, o)
	}
	for _, o := range loadContractInputs(t, "triggers.json") {
		create(triggerGVR, o)
	}
	// Every shared chain input, plus a scheduled, suspended, failed one.
	chainInputs, err := filepath.Glob(filepath.Join("testdata", "chains", "*.json"))
	if err != nil {
		t.Fatal(err)
	}
	chainInputs = append(chainInputs, filepath.Join("testdata", "contract", "chain-scheduled.json"))
	var chainNames []string
	for _, file := range chainInputs {
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		var obj map[string]any
		if err := json.Unmarshal(b, &obj); err != nil {
			t.Fatalf("%s: %v", file, err)
		}
		create(chainGVR, obj)
		chainNames = append(chainNames, (&unstructured.Unstructured{Object: obj}).GetName())
	}

	// Queues: galahad has a backlog, patsy's consumer is missing.
	js := newFakeJetStream()
	js.consumers["fleet_a_tasks/Galahad-consumer"] = &jetstream.ConsumerInfo{
		Config:         jetstream.ConsumerConfig{FilterSubject: "fleet-a.tasks.security.>"},
		NumPending:     4,
		NumAckPending:  2,
		NumRedelivered: 1,
		NumWaiting:     1,
		Delivered:      jetstream.SequenceInfo{Consumer: 120, Stream: 340},
		AckFloor:       jetstream.SequenceInfo{Consumer: 118, Stream: 0},
	}
	dispatch(js, "fleet_a_tasks", "fleet-a.tasks.security.galahad", 4, contractNow.Add(-7*time.Minute))
	queues = js
	queueNow = func() time.Time { return contractNow }

	// Running: replay recorded activity on a fixed clock.
	running := newRunningRegistry(100, 10*time.Second)
	running.now = func() time.Time { return contractNow }
	var events []json.RawMessage
	b, err := os.ReadFile(filepath.Join("testdata", "contract", "activity.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &events); err != nil {
		t.Fatal(err)
	}
	for _, ev := range events {
		running.handleActivity(ev, "galahad")
	}
	running.markLost("task-lost-1", "pod_gone")

	// Cards: a JetStream KV bucket on an embedded NATS server.
	conn, jsc := startCardsNATS(t)
	kv := createCardsBucket(t, jsc, defaultCardsBucket)
	for _, c := range loadContractInputs(t, "cards.json") {
		rt := c["roundtable"].(map[string]any)
		card, _ := json.Marshal(c)
		if _, err := kv.Put(ctx, rt["table"].(string)+"."+rt["knight"].(string), card); err != nil {
			t.Fatal(err)
		}
	}
	cards := testCardStore(conn, jsc, "personal")

	return buildRouter(routerDeps{
		namespace:     ns,
		fleetPrefix:   "fleet-a",
		vaultPath:     t.TempDir(),
		tables:        newTableSource(ns, "", ""),
		running:       running,
		cards:         cards,
		gateway:       &gatewayClient{http: http.DefaultClient},
		dispatchLimit: newDispatchLimiter(),
		k8sStatus:     func() string { return "connected" },
		natsStatus:    func() string { return "connected" },
	}), chainNames
}
