// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"strings"
	"testing"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/domain"
	"github.com/Sievehouse/gpu-lens/internal/timelinestore"
)

var crashAt = time.Date(2026, 10, 18, 12, 0, 0, 0, time.UTC)

func containerExit(at time.Time, code int, reason, pod, ns, node string) domain.TimelineEvent {
	c := "ExitCode:" + itoa(code)
	if reason == "OOMKilled" {
		c = "OOMKilled"
	}
	return domain.TimelineEvent{
		ID: "c-" + pod + "-" + at.Format("150405"), Source: domain.TimelineSourceContainer,
		Severity: domain.SeverityCritical, OccurredAt: at, ObservedAt: at, Precision: domain.PrecisionExact,
		Node: node, Namespace: ns, Pod: pod, Container: "trainer", Code: c,
		Summary: "Container trainer terminated",
		Details: map[string]string{
			"exit_code": itoa(code), "reason": reason, "restart_count": "1",
			"started_at": at.Add(-2 * time.Hour).Format(time.RFC3339),
		},
	}
}

func gpuFault(at time.Time, code, uuid, node, ns, pod string, uncertainty float64) domain.TimelineEvent {
	return domain.TimelineEvent{
		ID: "g-" + code + "-" + at.Format("150405"), Source: domain.TimelineSourceGPU,
		Severity: domain.SeverityCritical, OccurredAt: at, ObservedAt: at.Add(time.Duration(uncertainty) * time.Second),
		Precision: domain.PrecisionPollBounded, UncertaintySeconds: uncertainty,
		Node: node, Namespace: ns, Pod: pod, GPUUUID: uuid, Code: code, Summary: code + " on " + uuid,
	}
}

func k8sEvent(at time.Time, code, ns, pod, node string) domain.TimelineEvent {
	return domain.TimelineEvent{
		ID: "k-" + code + "-" + at.Format("150405"), Source: domain.TimelineSourceKubernetes,
		Severity: domain.SeverityWarning, OccurredAt: at, ObservedAt: at, Precision: domain.PrecisionExact,
		Node: node, Namespace: ns, Pod: pod, Code: code, Summary: code + " for " + pod,
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b []byte
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	if neg {
		return "-" + string(b)
	}
	return string(b)
}

func baseInput(events []domain.TimelineEvent) CorrelatorInput {
	return CorrelatorInput{
		Events:     events,
		Thresholds: config.DefaultRuleThresholds(),
		Pricing:    config.DefaultPricing(),
		Pods: []domain.WorkloadPod{{
			Name: "trainer-0", Namespace: "ml", NodeName: "n1", RequestedGPUs: 2,
			AssignedGPUUUIDs: []string{"GPU-A", "GPU-B"}, OwnerKind: "PyTorchJob", OwnerName: "sft",
		}},
		GPUs: []domain.GPUDevice{
			{UUID: "GPU-A", NodeName: "n1", ModelName: "NVIDIA H100 80GB HBM3"},
			{UUID: "GPU-B", NodeName: "n1", ModelName: "NVIDIA H100 80GB HBM3"},
		},
		DataMode: "live_telemetry", Now: crashAt.Add(time.Minute),
	}
}

// --- the root-cause ladder -------------------------------------------------------------------------

func TestGPUHardwareFaultBeatsEverythingElse(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		gpuFault(crashAt.Add(-90*time.Second), "XID:79", "GPU-A", "n1", "ml", "trainer-0", 5),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
		k8sEvent(crashAt.Add(11*time.Second), "BackOff", "ml", "trainer-0", "n1"),
	})
	got := BuildTimelines(in)
	if len(got) != 1 {
		t.Fatalf("want 1 timeline, got %d", len(got))
	}
	tl := got[0]
	if tl.LikelyRootCause != domain.RootCauseGPUFault {
		t.Fatalf("root cause = %s, want gpu_hardware_fault", tl.LikelyRootCause)
	}
	if tl.RootCauseConfidence != domain.EvidenceStrong {
		t.Errorf("a fault on this pod's own GPU, well before the crash, is strong evidence; got %s", tl.RootCauseConfidence)
	}
	if !strings.Contains(tl.RootCauseBasis, "XID:79") {
		t.Errorf("the basis must name the fault, got %q", tl.RootCauseBasis)
	}
	if len(tl.Events) != 3 {
		t.Errorf("all three events belong on this timeline, got %d", len(tl.Events))
	}
}

// A fault whose uncertainty window is wider than its lead on the crash cannot be proven to have come
// first, so the verdict must be downgraded and must say so. This is the honesty rule that keeps the
// product's "deterministic, evidence-backed" claim true against a polling pipeline.
func TestFaultInsideItsOwnUncertaintyWindowIsDowngraded(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		gpuFault(crashAt.Add(-3*time.Second), "XID:79", "GPU-A", "n1", "ml", "trainer-0", 30),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if tl.LikelyRootCause != domain.RootCauseGPUFault {
		t.Fatalf("it is still the most likely cause, got %s", tl.LikelyRootCause)
	}
	if tl.RootCauseConfidence != domain.EvidenceContextual {
		t.Errorf("confidence must drop when the order cannot be proven, got %s", tl.RootCauseConfidence)
	}
	if !strings.Contains(tl.RootCauseBasis, "cannot be proven") {
		t.Errorf("the basis must admit the ordering problem, got %q", tl.RootCauseBasis)
	}
}

func TestOOMKilledWinsWhenGPUsAreHealthy(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		k8sEvent(crashAt.Add(-2*time.Second), "OOMKilling", "ml", "trainer-0", "n1"),
		containerExit(crashAt, 137, "OOMKilled", "trainer-0", "ml", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if tl.LikelyRootCause != domain.RootCauseOOMKilled {
		t.Fatalf("root cause = %s, want container_oom_killed", tl.LikelyRootCause)
	}
	if !strings.Contains(tl.RootCauseBasis, "host RAM") {
		t.Errorf("the basis must distinguish host RAM from GPU VRAM, got %q", tl.RootCauseBasis)
	}
}

func TestExit137WithoutOOMEventStillNeedsCorroboration(t *testing.T) {
	// 137 is any SIGKILL, not necessarily an OOM. With no OOM event and no GPU telemetry, the verdict
	// must not claim OOM.
	in := baseInput([]domain.TimelineEvent{
		containerExit(crashAt, 137, "Error", "trainer-0", "ml", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if tl.LikelyRootCause == domain.RootCauseOOMKilled {
		t.Fatal("exit 137 alone must not be reported as OOMKilled: any SIGKILL produces it")
	}
}

func TestEvictionBeatsApplicationError(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		k8sEvent(crashAt.Add(-5*time.Second), "Evicted", "ml", "trainer-0", "n1"),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if tl.LikelyRootCause != domain.RootCauseEviction {
		t.Fatalf("root cause = %s, want kubernetes_eviction_or_node_failure", tl.LikelyRootCause)
	}
}

// The application bucket is a residual, and the product must say so rather than implying a diagnosis it
// cannot make: pods/log and dmesg are outside read-only RBAC.
func TestApplicationErrorIsReportedAsAResidual(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		gpuFault(crashAt.Add(-10*time.Minute), "Throttle:thermal", "GPU-A", "n1", "ml", "trainer-0", 5),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if tl.LikelyRootCause != domain.RootCauseAppError {
		t.Fatalf("throttling is not a hardware fault; want application_or_cuda_error, got %s", tl.LikelyRootCause)
	}
	for _, want := range []string{"elimination", "read-only", "pods/log"} {
		if !strings.Contains(tl.RootCauseBasis, want) {
			t.Errorf("the basis must admit it is a residual (missing %q): %q", want, tl.RootCauseBasis)
		}
	}
}

func TestMissingGPUTelemetryMakesTheVerdictInconclusive(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")})
	in.Pods[0].AssignedGPUUUIDs = nil
	in.GPUs = nil
	tl := BuildTimelines(in)[0]
	if tl.RootCauseConfidence != domain.EvidenceInconclusive {
		t.Fatalf("with no GPU telemetry the verdict must be inconclusive, got %s", tl.RootCauseConfidence)
	}
	if !strings.Contains(tl.RootCauseBasis, "cannot be ruled out") {
		t.Errorf("the basis must say a hardware fault cannot be ruled out, got %q", tl.RootCauseBasis)
	}
}

// --- windowing and identity ------------------------------------------------------------------------

func TestEventsOutsideTheWindowAreExcluded(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		gpuFault(crashAt.Add(-2*time.Hour), "XID:48", "GPU-A", "n1", "ml", "trainer-0", 5),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
		k8sEvent(crashAt.Add(2*time.Hour), "BackOff", "ml", "trainer-0", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if len(tl.Events) != 1 {
		t.Fatalf("only the crash itself is inside the default -15m/+5m window, got %d", len(tl.Events))
	}
	if tl.LikelyRootCause == domain.RootCauseGPUFault {
		t.Fatal("a fault two hours earlier must not be blamed for this crash")
	}
}

func TestAnotherPodsEventsDoNotLeakIn(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		gpuFault(crashAt.Add(-30*time.Second), "XID:79", "GPU-Z", "n2", "other", "other-pod", 5),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
	})
	tl := BuildTimelines(in)[0]
	if len(tl.Events) != 1 {
		t.Fatalf("an unrelated pod's GPU fault must not appear, got %d events", len(tl.Events))
	}
	if tl.LikelyRootCause == domain.RootCauseGPUFault {
		t.Fatal("another node's GPU fault must not be blamed for this crash")
	}
}

func TestTimelineIDIsStableAcrossRebuilds(t *testing.T) {
	events := []domain.TimelineEvent{containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")}
	a := BuildTimelines(baseInput(events))[0]
	b := BuildTimelines(baseInput(events))[0]
	if a.ID != b.ID {
		t.Fatalf("the same crash must always get the same id so links stay valid: %s vs %s", a.ID, b.ID)
	}
}

func TestCleanExitIsNotACrash(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{containerExit(crashAt, 0, "Completed", "trainer-0", "ml", "n1")})
	if got := BuildTimelines(in); len(got) != 0 {
		t.Fatalf("exit 0 is a finished job, not a crash: got %d timelines", len(got))
	}
}

func TestEachRestartGetsItsOwnTimelineNewestFirst(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		containerExit(crashAt.Add(-40*time.Minute), 1, "Error", "trainer-0", "ml", "n1"),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
	})
	got := BuildTimelines(in)
	if len(got) != 2 {
		t.Fatalf("each failed run deserves its own postmortem, got %d", len(got))
	}
	if !got[0].CrashTime.After(got[1].CrashTime) {
		t.Fatal("timelines must be newest first")
	}
}

func TestCoverageGapsSurfaceOnTheTimeline(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{
		gpuFault(crashAt.Add(-60*time.Second), "XID:79", "GPU-A", "n1", "ml", "trainer-0", 5),
		containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1"),
	})
	in.Gaps = []timelinestore.Gap{{
		From: crashAt.Add(-10 * time.Minute), To: crashAt.Add(-5 * time.Minute),
		Source: "kubernetes", Reason: "the Kubernetes API could not be read",
	}}
	tl := BuildTimelines(in)[0]
	if len(tl.CoverageGaps) == 0 {
		t.Fatal("a gap overlapping the window must be reported on the timeline")
	}
	if !strings.Contains(strings.Join(tl.CoverageGaps, " "), "kubernetes") {
		t.Errorf("the gap must name its source: %v", tl.CoverageGaps)
	}
}

// --- honest relative offsets -------------------------------------------------------------------------

func TestRelativeOffsetCarriesTheErrorBar(t *testing.T) {
	exact := k8sEvent(crashAt.Add(-42*time.Second), "BackOff", "ml", "trainer-0", "n1")
	if got := RelativeOffset(exact, crashAt); got != "-42s" {
		t.Errorf("an authoritative timestamp gets an exact offset, got %q", got)
	}
	polled := gpuFault(crashAt.Add(-42*time.Second), "XID:79", "GPU-A", "n1", "ml", "trainer-0", 15)
	got := RelativeOffset(polled, crashAt)
	if !strings.HasPrefix(got, "≈") || !strings.Contains(got, "±15s") {
		t.Errorf("a poll-discovered event must show its uncertainty, got %q", got)
	}
	at := containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")
	if got := RelativeOffset(at, crashAt); got != "0s CRASH" {
		t.Errorf("the crash itself is the origin, got %q", got)
	}
}

// --- cost ----------------------------------------------------------------------------------------

func TestCrashCostUsesTheRateCard(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")})
	tl := BuildTimelines(in)[0]
	if tl.EstimatedWastedCostUSD == nil {
		t.Fatal("an H100 crash with a default rate card must be costed")
	}
	// 2 hours run x 2 GPUs x $3.50 = $14.00
	if got := *tl.EstimatedWastedCostUSD; got < 13.9 || got > 14.1 {
		t.Errorf("cost = %.2f, want about 14.00", got)
	}
	if !strings.Contains(tl.CostBasis, "3.50") {
		t.Errorf("the basis must show the rate used so the number can be checked: %q", tl.CostBasis)
	}
}

// An unknown GPU model must produce "unknown", never zero: those are different facts and conflating them
// would understate real spend.
func TestUnknownGPUModelCostsNilNotZero(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")})
	in.GPUs = []domain.GPUDevice{
		{UUID: "GPU-A", NodeName: "n1", ModelName: "Experimental Accelerator XYZ"},
		{UUID: "GPU-B", NodeName: "n1", ModelName: "Experimental Accelerator XYZ"},
	}
	tl := BuildTimelines(in)[0]
	if tl.EstimatedWastedCostUSD != nil {
		t.Fatalf("an unpriced model must yield an unknown cost, got %v", *tl.EstimatedWastedCostUSD)
	}
	if !strings.Contains(tl.CostBasis, "No hourly rate") {
		t.Errorf("the basis must say why there is no figure: %q", tl.CostBasis)
	}
}

func TestPricingDisabledYieldsNoCost(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")})
	in.Pricing.Enabled = false
	tl := BuildTimelines(in)[0]
	if tl.EstimatedWastedCostUSD != nil {
		t.Fatal("no cost must be produced when pricing is switched off")
	}
}

func TestBurnExcludesStaleAndUnpricedGPUs(t *testing.T) {
	th := config.DefaultRuleThresholds()
	pricing := config.DefaultPricing()
	pods := []domain.WorkloadPod{{Name: "p", Namespace: "ml", Phase: "Running"}}
	gpus := []domain.GPUDevice{
		// idle and priced -> counts as idle burn
		{UUID: "1", ModelName: "NVIDIA H100", AllocatedPod: "p", AllocatedNamespace: "ml",
			Latest: domain.GPUMetricPoint{GPUUtilPercent: 2}},
		// busy and priced -> allocated burn only
		{UUID: "2", ModelName: "NVIDIA H100", AllocatedPod: "p", AllocatedNamespace: "ml",
			Latest: domain.GPUMetricPoint{GPUUtilPercent: 90}},
		// stale -> a blind spot, not idle: counting it would manufacture waste from a monitoring failure
		{UUID: "3", ModelName: "NVIDIA H100", AllocatedPod: "p", AllocatedNamespace: "ml",
			IsStale: true, Latest: domain.GPUMetricPoint{GPUUtilPercent: 0}},
		// unpriced -> excluded and counted
		{UUID: "4", ModelName: "Mystery GPU", AllocatedPod: "p", AllocatedNamespace: "ml",
			Latest: domain.GPUMetricPoint{GPUUtilPercent: 0}},
	}
	br := ComputeBurn(gpus, pods, nil, pricing, th, 24)
	if br.IdleGPUs != 1 {
		t.Errorf("idle GPUs = %d, want 1 (stale is not idle, unpriced is excluded)", br.IdleGPUs)
	}
	if br.UnpricedGPUs != 1 {
		t.Errorf("unpriced GPUs = %d, want 1", br.UnpricedGPUs)
	}
	if br.IdleBurnPerHour != 3.50 {
		t.Errorf("idle burn = %.2f, want 3.50", br.IdleBurnPerHour)
	}
	if br.IdleBurnPerMonth != 3.50*24*30 {
		t.Errorf("monthly projection = %.2f", br.IdleBurnPerMonth)
	}
	joined := strings.Join(br.Caveats, " ")
	if !strings.Contains(joined, "no marginal cost") {
		t.Errorf("the reserved-capacity caveat must travel with the figures: %v", br.Caveats)
	}
	if !strings.Contains(joined, "Mystery GPU") {
		t.Errorf("unpriced models must be named so a low figure is not mistaken for low spend: %v", br.Caveats)
	}
}

// --- postmortem ------------------------------------------------------------------------------------

func TestPostmortemRedactsCredentialsAndStatesItsLimits(t *testing.T) {
	ev := containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")
	ev.Details["message"] = "boot failed: api_key=sk-live-abcdef123456 and Authorization: Bearer eyJhbGciOiJIUzI1NiJ9abcdefghijklmno"
	in := baseInput([]domain.TimelineEvent{ev})
	tl := BuildTimelines(in)[0]

	md := PostmortemMarkdown(tl, crashAt)
	for _, secret := range []string{"sk-live-abcdef123456", "eyJhbGciOiJIUzI1NiJ9abcdefghijklmno"} {
		if strings.Contains(md, secret) {
			t.Errorf("a credential leaked into the export: %q", secret)
		}
	}
	if !strings.Contains(md, "[redacted]") {
		t.Error("redaction must be visible, not silent")
	}
	for _, want := range []string{"pods/log", "estimates", "GPU crash postmortem"} {
		if !strings.Contains(md, want) {
			t.Errorf("the export must contain %q", want)
		}
	}

	raw, err := PostmortemJSONBytes(tl, crashAt)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "sk-live-abcdef123456") {
		t.Error("the JSON export must be redacted too")
	}
}

func TestPostmortemMarksSimulatedData(t *testing.T) {
	in := baseInput([]domain.TimelineEvent{containerExit(crashAt, 1, "Error", "trainer-0", "ml", "n1")})
	in.DataMode = "simulated_fixture"
	md := PostmortemMarkdown(BuildTimelines(in)[0], crashAt)
	if !strings.Contains(md, "simulated scenario") {
		t.Error("a postmortem from the simulation must say so: it could otherwise be pasted into a real ticket")
	}
}

func TestRedactStripsCommonSecretShapes(t *testing.T) {
	for _, s := range []string{
		"token=abc123secret", "password: hunter2hunter2", "ghp_abcdefghijklmnopqrstuvwxyz012345",
		"AKIAIOSFODNN7EXAMPLE", "https://user:topsecret@example.com/hook",
	} {
		if out := Redact(s); out == s {
			t.Errorf("Redact left %q untouched", s)
		}
	}
}
