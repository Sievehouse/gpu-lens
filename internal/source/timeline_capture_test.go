// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package source

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/domain"
)

// --- Kubernetes: AMD GPUs and container terminations ------------------------------------------------

// TestAMDGPUPodsAreRecognised: until amd.com/gpu was added, normalizePod silently dropped every AMD GPU
// pod, so AMD workloads never reached capacity, incidents or crash timelines.
func TestAMDGPUPodsAreRecognised(t *testing.T) {
	raw := `{"metadata":{"name":"rocm-train-0","namespace":"ml","uid":"u1"},
	 "spec":{"nodeName":"mi300-01","containers":[{"name":"trainer","resources":{"limits":{"amd.com/gpu":"4"}}}]},
	 "status":{"phase":"Running"}}`
	var item k8sPodItem
	if err := json.Unmarshal([]byte(raw), &item); err != nil {
		t.Fatal(err)
	}
	pod, ok := normalizePod(item)
	if !ok {
		t.Fatal("a pod requesting amd.com/gpu must be recognised as a GPU workload")
	}
	if pod.RequestedGPUs != 4 {
		t.Errorf("requested GPUs = %d, want 4", pod.RequestedGPUs)
	}
}

func TestNvidiaGPUPodsStillWork(t *testing.T) {
	raw := `{"metadata":{"name":"t","namespace":"ml"},
	 "spec":{"containers":[{"name":"c","resources":{"requests":{"nvidia.com/gpu":"2"}}}]},
	 "status":{"phase":"Running"}}`
	var item k8sPodItem
	json.Unmarshal([]byte(raw), &item)
	pod, ok := normalizePod(item)
	if !ok || pod.RequestedGPUs != 2 {
		t.Fatalf("nvidia.com/gpu must keep working: ok=%v gpus=%d", ok, pod.RequestedGPUs)
	}
}

func TestNonGPUPodsAreStillIgnored(t *testing.T) {
	raw := `{"metadata":{"name":"web","namespace":"default"},
	 "spec":{"containers":[{"name":"c","resources":{"limits":{"cpu":"2"}}}]},"status":{"phase":"Running"}}`
	var item k8sPodItem
	json.Unmarshal([]byte(raw), &item)
	if _, ok := normalizePod(item); ok {
		t.Fatal("a pod with no GPU request must not be collected")
	}
}

func TestAMDNodeCapacityAndModel(t *testing.T) {
	raw := `{"metadata":{"name":"mi300-01","labels":{"amd.com/gpu.product":"Instinct MI300X"}},
	 "spec":{},"status":{"capacity":{"amd.com/gpu":"8"},"allocatable":{"amd.com/gpu":"8"},
	 "conditions":[{"type":"Ready","status":"True"}]}}`
	var item k8sNodeItem
	json.Unmarshal([]byte(raw), &item)
	n := normalizeNode(item)
	if n.GPUCapacity != 8 || n.GPUAllocatable != 8 {
		t.Errorf("AMD node capacity not read: %+v", n)
	}
	if n.GPUModel != "Instinct MI300X" {
		t.Errorf("GPU model = %q, want the AMD product label", n.GPUModel)
	}
}

func TestUnlabelledNodeDoesNotClaimNvidia(t *testing.T) {
	var item k8sNodeItem
	json.Unmarshal([]byte(`{"metadata":{"name":"n"},"spec":{},"status":{"capacity":{"nvidia.com/gpu":"1"}}}`), &item)
	if got := normalizeNode(item).GPUModel; strings.Contains(got, "NVIDIA") {
		t.Errorf("with no product label the model must stay vendor-neutral, got %q", got)
	}
}

// TestEveryContainerTerminationIsCaptured: normalizePod keeps only the pod's single most recent
// termination for the rules engine. A crash timeline needs each container separately, because a
// multi-container GPU pod can lose its sidecar and its trainer for different reasons seconds apart.
func TestEveryContainerTerminationIsCaptured(t *testing.T) {
	raw := `{"metadata":{"name":"p","namespace":"ml"},
	 "spec":{"nodeName":"n1","containers":[{"name":"trainer","resources":{"limits":{"nvidia.com/gpu":"1"}}}]},
	 "status":{"phase":"Running","containerStatuses":[
	   {"name":"trainer","restartCount":3,
	    "state":{"terminated":{"exitCode":1,"reason":"Error","message":"CUDA error","startedAt":"2026-10-18T10:00:00Z","finishedAt":"2026-10-18T11:00:00Z"}},
	    "lastState":{"terminated":{"exitCode":137,"reason":"OOMKilled","startedAt":"2026-10-18T09:00:00Z","finishedAt":"2026-10-18T09:50:00Z"}}},
	   {"name":"sidecar","restartCount":1,
	    "lastState":{"terminated":{"exitCode":2,"reason":"Error","startedAt":"2026-10-18T09:00:00Z","finishedAt":"2026-10-18T10:59:50Z"}}}
	 ]}}`
	var item k8sPodItem
	if err := json.Unmarshal([]byte(raw), &item); err != nil {
		t.Fatal(err)
	}
	recs := containerTerminations(item)
	if len(recs) != 3 {
		t.Fatalf("want 3 termination records (trainer current + trainer previous + sidecar), got %d", len(recs))
	}
	states := map[string]bool{}
	for _, r := range recs {
		states[r.Container+"/"+r.State] = true
	}
	for _, want := range []string{"trainer/terminated", "trainer/last_terminated", "sidecar/last_terminated"} {
		if !states[want] {
			t.Errorf("missing %s", want)
		}
	}
}

func TestPodTimelineEventsCodeAndPrecision(t *testing.T) {
	pod := domain.WorkloadPod{Name: "p", Namespace: "ml", NodeName: "n1"}
	at := time.Date(2026, 10, 18, 11, 0, 0, 0, time.UTC)
	recs := []ContainerTerminationRecord{
		{Container: "trainer", RestartCount: 2, State: "last_terminated", Termination: domain.ContainerTermination{
			ExitCode: 137, Reason: "OOMKilled", StartedAt: at.Add(-time.Hour), FinishedAt: at}},
		{Container: "side", RestartCount: 0, State: "terminated", Termination: domain.ContainerTermination{
			ExitCode: 1, Reason: "Error", FinishedAt: at.Add(-10 * time.Second)}},
	}
	evs := PodTimelineEvents(pod, recs, at.Add(7*time.Second))
	var codes []string
	for _, e := range evs {
		codes = append(codes, e.Code)
		// Container timestamps come from the kubelet and are authoritative even though we polled.
		if e.Precision != domain.PrecisionExact {
			t.Errorf("container events are exact, %s was %s", e.Code, e.Precision)
		}
		if e.ObservedAt.Before(e.OccurredAt) {
			t.Errorf("%s: observed_at must not precede occurred_at", e.Code)
		}
	}
	joined := strings.Join(codes, ",")
	// OOMKilled is named explicitly: exit 137 alone is ambiguous, any SIGKILL produces it.
	if !strings.Contains(joined, "OOMKilled") {
		t.Errorf("an OOMKilled termination must be coded as such, got %v", codes)
	}
	if !strings.Contains(joined, "ExitCode:1") {
		t.Errorf("a plain error exit must carry its code, got %v", codes)
	}
	if !strings.Contains(joined, "ContainerStarted") {
		t.Errorf("the start of the failed run belongs on the timeline, got %v", codes)
	}
}

func TestOnlyRelevantWarningEventsReachTheTimeline(t *testing.T) {
	at := time.Date(2026, 10, 18, 11, 0, 0, 0, time.UTC)
	for _, reason := range []string{"OOMKilling", "Evicted", "NodeNotReady", "BackOff", "FailedScheduling"} {
		ev := domain.K8sEvent{ID: "x", Type: "Warning", Reason: reason, InvolvedObjectKind: "Pod",
			InvolvedObjectNamespace: "ml", InvolvedObjectName: "p", LastTimestamp: at}
		if _, ok := EventTimelineEvent(ev, at); !ok {
			t.Errorf("%s must reach the crash timeline", reason)
		}
	}
	noise := domain.K8sEvent{ID: "y", Type: "Warning", Reason: "FailedToRetrieveImagePullSecret",
		InvolvedObjectKind: "Pod", InvolvedObjectName: "p", LastTimestamp: at}
	if _, ok := EventTimelineEvent(noise, at); ok {
		t.Error("unrelated warnings must stay out of the crash timeline")
	}
}

func TestClusterWideEventsAreScopedToGPUWorkloads(t *testing.T) {
	nodes := []domain.NodeState{{Name: "gpu-1", GPUCapacity: 8}, {Name: "cpu-1"}}
	pods := []domain.WorkloadPod{{Name: "trainer", Namespace: "ml", NodeName: "gpu-1"}}
	gpuNodes, gpuPods := gpuScopeOf(nodes, pods)

	mine := domain.K8sEvent{InvolvedObjectKind: "Pod", InvolvedObjectNamespace: "ml", InvolvedObjectName: "trainer"}
	if !eventTouchesGPUWorkload(mine, gpuNodes, gpuPods) {
		t.Error("an event about a GPU pod must be kept")
	}
	theirs := domain.K8sEvent{InvolvedObjectKind: "Pod", InvolvedObjectNamespace: "web", InvolvedObjectName: "nginx"}
	if eventTouchesGPUWorkload(theirs, gpuNodes, gpuPods) {
		t.Error("an event about a non-GPU pod must be dropped")
	}
	gpuNode := domain.K8sEvent{InvolvedObjectKind: "Node", InvolvedObjectName: "gpu-1"}
	if !eventTouchesGPUWorkload(gpuNode, gpuNodes, gpuPods) {
		t.Error("an event about a GPU node must be kept")
	}
	cpuNode := domain.K8sEvent{InvolvedObjectKind: "Node", InvolvedObjectName: "cpu-1"}
	if eventTouchesGPUWorkload(cpuNode, gpuNodes, gpuPods) {
		t.Error("an event about a node with no GPUs must be dropped")
	}
}

// --- DCGM fault transitions ---------------------------------------------------------------------

func dev(uuid string, opts func(*domain.GPUDevice)) domain.GPUDevice {
	d := domain.GPUDevice{UUID: uuid, NodeName: "n1", ModelName: "NVIDIA H100 80GB HBM3"}
	if opts != nil {
		opts(&d)
	}
	return d
}

func intp(v int) *int { return &v }

// TestFirstScrapeOnlySeeds: a GPU with 400 PCIe replays since boot is not having 400 replays right now.
func TestFirstScrapeOnlySeeds(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	now := time.Now().UTC()
	got := ft.Observe([]domain.GPUDevice{
		dev("GPU-A", func(d *domain.GPUDevice) {
			d.Latest.PCIeReplayCounter = 400
			d.Latest.ECCDBEVolTotal = intp(7)
			d.Latest.XIDErrorCode = 79
			d.Latest.HealthStatus = intp(20)
		}),
	}, nil, m, now)
	if len(got) != 0 {
		t.Fatalf("the first observation must only seed the baseline, got %d events: %+v", len(got), got)
	}
}

func TestCounterIncrementsEmitOnceWithUncertainty(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(0) })}, nil, m, t0)

	got := ft.Observe([]domain.GPUDevice{
		dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(2) }),
	}, nil, m, t0.Add(5*time.Second))
	if len(got) != 1 {
		t.Fatalf("one increment, one event; got %d", len(got))
	}
	e := got[0]
	if !strings.HasPrefix(e.Code, "ECC_DBE:+2") {
		t.Errorf("code = %q, want the delta", e.Code)
	}
	if e.Precision != domain.PrecisionPollBounded {
		t.Error("a fault found between scrapes is poll-bounded, not exact")
	}
	if e.UncertaintySeconds != 5 {
		t.Errorf("uncertainty = %v, want the 5s scrape gap", e.UncertaintySeconds)
	}

	// No further change: no further event.
	again := ft.Observe([]domain.GPUDevice{
		dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(2) }),
	}, nil, m, t0.Add(10*time.Second))
	if len(again) != 0 {
		t.Fatalf("a standing total must not re-fire, got %+v", again)
	}
}

// TestExporterRestartIsNotAFault: when dcgm-exporter restarts, every total drops to zero. Treating that
// as a delta would invent faults, and treating the next climb from zero as new would invent a burst.
func TestExporterRestartIsNotAFault(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(9) })}, nil, m, t0)

	reset := ft.Observe([]domain.GPUDevice{
		dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(0) }),
	}, nil, m, t0.Add(5*time.Second))
	if len(reset) != 0 {
		t.Fatalf("a counter reset must not emit anything, got %+v", reset)
	}
	// Re-seeded at 0: a genuine new error after the restart must still be caught.
	after := ft.Observe([]domain.GPUDevice{
		dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(1) }),
	}, nil, m, t0.Add(10*time.Second))
	if len(after) != 1 {
		t.Fatalf("a real error after a reset must be reported, got %d", len(after))
	}
}

func TestPCIeReplayNeedsAJumpNotATick(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.PCIeReplayCounter = 100 })}, nil, m, t0)

	// Healthy links tick up a little; that is not an incident.
	small := ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.PCIeReplayCounter = 103 })}, nil, m, t0.Add(5*time.Second))
	if len(small) != 0 {
		t.Fatalf("a 3-replay tick must not raise an event, got %+v", small)
	}
	big := ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.PCIeReplayCounter = 160 })}, nil, m, t0.Add(10*time.Second))
	if len(big) != 1 {
		t.Fatalf("a 57-replay jump must raise one event, got %d", len(big))
	}
}

// TestPerCodeXIDTotalsBeatTheLastXIDGauge covers the reason DCGM_EXP_XID_ERRORS_TOTAL was added:
// DCGM_FI_DEV_XID_ERRORS is a gauge of the last XID, so a repeat of the same code is invisible.
func TestPerCodeXIDTotalsDetectRepeats(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	series := func(n float64) []ParsedSeries {
		return []ParsedSeries{{MetricName: "DCGM_EXP_XID_ERRORS_TOTAL",
			Labels: map[string]string{"UUID": "GPU-A", "xid": "79"}, Value: n}}
	}
	d := dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.XIDErrorCode = 79 })

	ft.Observe([]domain.GPUDevice{d}, series(1), m, t0)
	got := ft.Observe([]domain.GPUDevice{d}, series(2), m, t0.Add(5*time.Second))
	if len(got) != 1 || got[0].Code != "XID:79" {
		t.Fatalf("a second XID 79 must be detected from the per-code total, got %+v", got)
	}
	if got[0].Details["xid_meaning"] == "" {
		t.Error("a known XID must carry its meaning for the RMA ticket")
	}
}

func TestLastXIDGaugeFallbackFlagsItsOwnLimitation(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	ft.Observe([]domain.GPUDevice{dev("GPU-A", nil)}, nil, m, t0)
	got := ft.Observe([]domain.GPUDevice{
		dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.XIDErrorCode = 79 }),
	}, nil, m, t0.Add(5*time.Second))
	if len(got) != 1 {
		t.Fatalf("a change in the last-XID gauge must be reported, got %d", len(got))
	}
	if !strings.Contains(got[0].Details["detection"], "DCGM_EXP_XID_ERRORS_TOTAL") {
		t.Errorf("the fallback must say what would make it reliable: %v", got[0].Details)
	}
}

func TestHealthTransitionsOnlyFireOnChange(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.HealthStatus = intp(0) })}, nil, m, t0)

	got := ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.HealthStatus = intp(20) })}, nil, m, t0.Add(5*time.Second))
	if len(got) != 1 || got[0].Code != "Health:FAIL" {
		t.Fatalf("PASS -> FAIL must raise one event, got %+v", got)
	}
	same := ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.HealthStatus = intp(20) })}, nil, m, t0.Add(10*time.Second))
	if len(same) != 0 {
		t.Fatalf("a standing FAIL must not re-fire every scrape, got %+v", same)
	}
}

func TestResetForgetsBaselines(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(5) })}, nil, m, t0)
	ft.Reset()
	// After a session reset the first scrape seeds again; carrying the old baseline over would replay
	// pre-existing counters as a burst of brand-new faults.
	got := ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) { d.Latest.ECCDBEVolTotal = intp(9) })}, nil, m, t0.Add(time.Minute))
	if len(got) != 0 {
		t.Fatalf("after Reset the next scrape only seeds, got %+v", got)
	}
}

func TestFaultsCarryWorkloadAttributionWhenDCGMHasIt(t *testing.T) {
	ft := NewFaultTracker()
	m := config.DefaultMetricMapping()
	t0 := time.Now().UTC()
	withPod := func(d *domain.GPUDevice) {
		d.AllocatedNamespace, d.AllocatedPod, d.AllocatedContainer = "ml", "trainer-0", "trainer"
	}
	ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) {
		withPod(d)
		d.Latest.ECCDBEVolTotal = intp(0)
	})}, nil, m, t0)
	got := ft.Observe([]domain.GPUDevice{dev("GPU-A", func(d *domain.GPUDevice) {
		withPod(d)
		d.Latest.ECCDBEVolTotal = intp(1)
	})}, nil, m, t0.Add(5*time.Second))
	if len(got) != 1 {
		t.Fatalf("want 1 event, got %d", len(got))
	}
	if got[0].Pod != "trainer-0" || got[0].Namespace != "ml" {
		t.Errorf("DCGM pod labels must be carried onto the fault: %+v", got[0])
	}
}

func TestXIDMeaningIsLookupNotGuess(t *testing.T) {
	if XIDMeaning("79") == "" {
		t.Error("XID 79 is well known and must be explained")
	}
	if XIDMeaning("4242") != "" {
		t.Error("an unknown XID must return nothing rather than a guess")
	}
}
