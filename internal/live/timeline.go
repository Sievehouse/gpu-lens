// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/domain"
	"github.com/Sievehouse/gpu-lens/internal/timelinestore"
)

// The crash correlator is a *projection over the event store*, not a second diagnostic engine.
//
// GPU-CORR-004 in internal/rules already correlates terminations with GPU and node signals and produces
// evidence with polarity. It keeps doing exactly that, and keeps owning the incident. What this file adds
// is the thing a rule evaluation cannot give you: a durable, replayable, chronological record that survives
// the crash, the restart and the pod being garbage-collected, plus a ranked verdict and a cost.
//
// Deliberately the same thresholds (CorrelationLeadMinutes / CorrelationLagMinutes) are used, so GPU Lens
// never shows two different answers to "what happened around this crash".

// TimelineWindow is the correlation window around a crash.
type TimelineWindow struct {
	Lead time.Duration
	Lag  time.Duration
}

func windowFrom(th config.RuleThresholds) TimelineWindow {
	lead := time.Duration(th.CorrelationLeadMinutes * float64(time.Minute))
	lag := time.Duration(th.CorrelationLagMinutes * float64(time.Minute))
	if lead <= 0 {
		lead = 15 * time.Minute
	}
	if lag <= 0 {
		lag = 5 * time.Minute
	}
	return TimelineWindow{Lead: lead, Lag: lag}
}

// CorrelatorInput is everything the correlator needs. It is a plain value so the correlator can be unit
// tested without an Engine, a store or a cluster.
type CorrelatorInput struct {
	Events      []domain.TimelineEvent
	Pods        []domain.WorkloadPod
	GPUs        []domain.GPUDevice
	Nodes       []domain.NodeState
	Thresholds  config.RuleThresholds
	Pricing     config.PricingConfig
	Gaps        []timelinestore.Gap
	ClusterName string
	DataMode    string
	Now         time.Time
}

// BuildTimelines groups the stored events into one CrashTimeline per crash, newest first.
//
// A crash is anchored on a container termination event with a non-zero exit code. Successive restarts of
// the same container produce separate timelines, because an operator reading a postmortem wants the run
// that failed, not a merged blur of five runs.
func BuildTimelines(in CorrelatorInput) []domain.CrashTimeline {
	if in.Now.IsZero() {
		in.Now = time.Now()
	}
	in.Now = in.Now.UTC()
	win := windowFrom(in.Thresholds)

	events := append([]domain.TimelineEvent(nil), in.Events...)
	sort.SliceStable(events, func(i, j int) bool {
		if events[i].OccurredAt.Equal(events[j].OccurredAt) {
			return events[i].ID < events[j].ID
		}
		return events[i].OccurredAt.Before(events[j].OccurredAt)
	})

	podByKey := make(map[string]domain.WorkloadPod, len(in.Pods))
	for _, p := range in.Pods {
		podByKey[p.Namespace+"/"+p.Name] = p
	}

	out := make([]domain.CrashTimeline, 0, 8)
	seen := make(map[string]bool)

	for _, anchor := range events {
		if anchor.Source != domain.TimelineSourceContainer || !isCrashCode(anchor.Code) {
			continue
		}
		t := buildOne(anchor, events, podByKey, in, win)
		if seen[t.ID] {
			continue
		}
		seen[t.ID] = true
		out = append(out, t)
	}

	sort.SliceStable(out, func(i, j int) bool { return out[i].CrashTime.After(out[j].CrashTime) })
	return out
}

// isCrashCode reports whether a container event code represents a failure worth a timeline.
// A clean exit 0 is a finished job, not a crash.
func isCrashCode(code string) bool {
	if code == "OOMKilled" {
		return true
	}
	if !strings.HasPrefix(code, "ExitCode:") {
		return false
	}
	return code != "ExitCode:0"
}

func buildOne(anchor domain.TimelineEvent, all []domain.TimelineEvent, pods map[string]domain.WorkloadPod,
	in CorrelatorInput, win TimelineWindow) domain.CrashTimeline {

	crashAt := anchor.OccurredAt.UTC()
	from, to := crashAt.Add(-win.Lead), crashAt.Add(win.Lag)
	key := anchor.Namespace + "/" + anchor.Pod
	pod := pods[key]

	// GPUs: those the Kubernetes API says the pod holds, otherwise every GPU on the same node that
	// DCGM attributed to this pod, otherwise every GPU on the node.
	gpuUUIDs, gpuModel := resolveGPUs(pod, anchor, in.GPUs)
	gpuSet := make(map[string]bool, len(gpuUUIDs))
	for _, u := range gpuUUIDs {
		gpuSet[u] = true
	}

	var picked []domain.TimelineEvent
	for _, ev := range all {
		if ev.OccurredAt.Before(from) || ev.OccurredAt.After(to) {
			continue
		}
		if !eventRelevant(ev, anchor, gpuSet) {
			continue
		}
		picked = append(picked, ev)
	}

	started := anchor.OccurredAt
	if pod.StartedAt != nil && !pod.StartedAt.IsZero() {
		started = pod.StartedAt.UTC()
	}
	if s := anchor.Details["started_at"]; s != "" {
		if ts, err := time.Parse(time.RFC3339, s); err == nil && !ts.IsZero() {
			started = ts.UTC()
		}
	}
	runSeconds := crashAt.Sub(started).Seconds()
	if runSeconds < 0 {
		runSeconds = 0
	}

	exitCode := exitCodeOf(anchor)
	reason := anchor.Details["reason"]
	if anchor.Code == "OOMKilled" && reason == "" {
		reason = "OOMKilled"
	}

	rc, basis, strength, ruleRef := classify(anchor, picked, gpuSet)

	node := anchor.Node
	if node == "" {
		node = pod.NodeName
	}

	t := domain.CrashTimeline{
		ID:                  timelineID(anchor),
		Anchor:              domain.AnchorCrash,
		Pod:                 anchor.Pod,
		Namespace:           anchor.Namespace,
		Node:                node,
		Container:           anchor.Container,
		OwnerKind:           pod.OwnerKind,
		OwnerName:           pod.OwnerName,
		GPUUUIDs:            gpuUUIDs,
		GPUModel:            gpuModel,
		GPUCount:            gpuCountFor(pod, gpuUUIDs),
		StartedAt:           started,
		CrashTime:           crashAt,
		RunSeconds:          math.Round(runSeconds*10) / 10,
		ExitCode:            exitCode,
		TerminationReason:   reason,
		RestartCount:        restartCountOf(anchor, pod),
		LikelyRootCause:     rc,
		RootCauseLabel:      domain.RootCauseLabel(rc),
		RootCauseBasis:      basis,
		RootCauseRuleRef:    ruleRef,
		RootCauseConfidence: strength,
		Events:              picked,
		DataMode:            in.DataMode,
		ClusterName:         in.ClusterName,
		GeneratedAt:         in.Now,
	}

	t.EstimatedWastedCostUSD, t.CostBasis = EstimateCrashCost(t, in.Pricing)
	t.CoverageGaps = coverageGapsFor(from, to, in.Gaps, picked)
	return t
}

// eventRelevant decides whether an event belongs on this crash's timeline.
func eventRelevant(ev, anchor domain.TimelineEvent, gpuSet map[string]bool) bool {
	switch ev.Source {
	case domain.TimelineSourceContainer:
		return ev.Namespace == anchor.Namespace && ev.Pod == anchor.Pod
	case domain.TimelineSourceKubernetes:
		if ev.Pod != "" {
			return ev.Namespace == anchor.Namespace && ev.Pod == anchor.Pod
		}
		// A node-scoped event (NodeNotReady, SystemOOM) is relevant to every pod on that node.
		return ev.Node != "" && ev.Node == anchor.Node
	case domain.TimelineSourceGPU:
		if ev.GPUUUID != "" && gpuSet[ev.GPUUUID] {
			return true
		}
		// DCGM attributed the GPU to this pod directly.
		if ev.Pod != "" && ev.Pod == anchor.Pod && ev.Namespace == anchor.Namespace {
			return true
		}
		// Fall back to node scope only when we could not resolve the pod's GPUs at all: without this a
		// crash on a node whose GPU mapping is missing would show an empty timeline and look clean.
		return len(gpuSet) == 0 && ev.Node != "" && ev.Node == anchor.Node
	}
	return false
}

// classify applies the deterministic root-cause ladder. Order is fixed and documented; it never guesses.
//
//  1. GPU hardware fault   — an XID / ECC / health-FAIL event on this pod's GPUs *before* the crash
//  2. Container OOMKilled  — the kubelet said OOMKilled, or exit 137 with an OOM event alongside
//  3. Eviction / node      — Evicted, Preempted, NodeNotReady in the window
//  4. Application or CUDA  — a *residual*: nothing above fired, and the container exited non-zero
//
// Bucket 4 is explicitly residual. Container logs (pods/log) and dmesg are outside read-only RBAC, so GPU
// Lens cannot positively identify an application fault; it can only say nothing else explained it.
func classify(anchor domain.TimelineEvent, events []domain.TimelineEvent, gpuSet map[string]bool) (domain.RootCause, string, domain.EvidenceStrength, string) {
	crashAt := anchor.OccurredAt

	// 1. GPU hardware fault preceding the crash.
	var hw []domain.TimelineEvent
	for _, ev := range events {
		if ev.Source != domain.TimelineSourceGPU || ev.OccurredAt.After(crashAt) {
			continue
		}
		if isHardwareFaultCode(ev.Code) {
			hw = append(hw, ev)
		}
	}
	if len(hw) > 0 {
		worst := pickPrimaryFault(hw)
		lead := crashAt.Sub(worst.OccurredAt)
		// Strength depends on whether we know the fault hit *this pod's* GPUs, and how tight the timing is.
		strength := domain.EvidenceModerate
		if worst.GPUUUID != "" && gpuSet[worst.GPUUUID] && worst.UncertaintySeconds <= lead.Seconds() {
			strength = domain.EvidenceStrong
		}
		basis := fmt.Sprintf("%s was reported on %s %s before the container exited.",
			worst.Code, gpuPhrase(worst), humanLead(lead))
		if worst.Precision == domain.PrecisionPollBounded && worst.UncertaintySeconds > 0 {
			basis += fmt.Sprintf(" The GPU fault was found by a scrape, so its time is known to within %.0fs.", worst.UncertaintySeconds)
			if lead.Seconds() < worst.UncertaintySeconds {
				// Honest downgrade: we cannot actually prove the fault came first.
				strength = domain.EvidenceContextual
				basis += " That is wider than the gap to the crash, so the order of the two cannot be proven from telemetry alone."
			}
		}
		return domain.RootCauseGPUFault, basis, strength, "GPU-HEALTH-002"
	}

	// 2. OOMKilled.
	if anchor.Code == "OOMKilled" || strings.EqualFold(anchor.Details["reason"], "OOMKilled") {
		return domain.RootCauseOOMKilled,
			"The kubelet reported the container as OOMKilled: it exceeded its memory limit. This is host RAM, not GPU VRAM.",
			domain.EvidenceStrong, "GPU-CORR-004"
	}
	if exitCodeOf(anchor) != nil && *exitCodeOf(anchor) == 137 {
		for _, ev := range events {
			if ev.Source == domain.TimelineSourceKubernetes && (ev.Code == "OOMKilling" || ev.Code == "SystemOOM") {
				return domain.RootCauseOOMKilled,
					fmt.Sprintf("Exit code 137 (SIGKILL) together with a %s event from Kubernetes in the same window.", ev.Code),
					domain.EvidenceStrong, "GPU-CORR-004"
			}
		}
	}

	// 3. Eviction, preemption or node failure.
	for _, ev := range events {
		if ev.Source != domain.TimelineSourceKubernetes {
			continue
		}
		switch ev.Code {
		case "Evicted", "Preempted", "Preempting", "NodeNotReady":
			return domain.RootCauseEviction,
				fmt.Sprintf("Kubernetes reported %s for this workload %s the container exited: %s",
					ev.Code, beforeOrAfter(ev.OccurredAt, crashAt), truncate(ev.Summary, 160)),
				domain.EvidenceStrong, "GPU-CORR-004"
		}
	}

	// 4. Residual.
	basis := "No GPU hardware fault, OOM kill, eviction or node failure was observed in the correlation window, " +
		"so the failure is attributed to the application or the CUDA runtime by elimination. " +
		"GPU Lens is strictly read-only and has no access to container logs (pods/log) or dmesg, so it cannot confirm this positively."
	if msg := strings.TrimSpace(anchor.Details["message"]); msg != "" {
		basis += " The kubelet recorded this termination message: " + truncate(msg, 300)
	}
	strength := domain.EvidenceContextual
	if hasGPUTelemetryGap(events, gpuSet) {
		strength = domain.EvidenceInconclusive
		basis += " No GPU telemetry was available for this pod's GPUs during the window, so a hardware fault cannot be ruled out."
	}
	return domain.RootCauseAppError, basis, strength, "GPU-CORR-004"
}

// pickPrimaryFault chooses which hardware fault to name in the verdict.
//
// Not simply the last one: Health:FAIL is DCGM's derived summary of a fault, so when a specific cause
// (an XID, a double-bit ECC error, a remapped row) is present in the same window, that is the fact an
// operator needs — it is what goes on the RMA ticket. Among equally specific faults the latest wins,
// because it is the one closest to the crash.
func pickPrimaryFault(hw []domain.TimelineEvent) domain.TimelineEvent {
	best := hw[0]
	bestRank := faultRank(best.Code)
	for _, ev := range hw[1:] {
		r := faultRank(ev.Code)
		if r > bestRank || (r == bestRank && !ev.OccurredAt.Before(best.OccurredAt)) {
			best, bestRank = ev, r
		}
	}
	return best
}

// faultRank orders hardware faults by how specific and actionable they are.
func faultRank(code string) int {
	switch {
	case strings.HasPrefix(code, "XID:"):
		return 4
	case strings.HasPrefix(code, "ECC_DBE"), strings.HasPrefix(code, "REMAPPED_ROWS"):
		return 3
	case strings.HasPrefix(code, "NVLINK_CRC"):
		return 2
	case code == "Health:FAIL":
		return 1
	default:
		return 0
	}
}

func isHardwareFaultCode(code string) bool {
	switch {
	case strings.HasPrefix(code, "XID:"):
		return true
	case strings.HasPrefix(code, "ECC_DBE"):
		return true
	case strings.HasPrefix(code, "REMAPPED_ROWS"):
		return true
	case strings.HasPrefix(code, "NVLINK_CRC"):
		return true
	case code == "Health:FAIL":
		return true
	}
	return false
}

// hasGPUTelemetryGap reports whether the window contains no GPU-layer events at all for this pod's GPUs.
// That is not the same as "the GPUs were healthy": it means we could not see them.
func hasGPUTelemetryGap(events []domain.TimelineEvent, gpuSet map[string]bool) bool {
	if len(gpuSet) == 0 {
		return true
	}
	for _, ev := range events {
		if ev.Source == domain.TimelineSourceGPU {
			return false
		}
	}
	return true
}

func resolveGPUs(pod domain.WorkloadPod, anchor domain.TimelineEvent, gpus []domain.GPUDevice) ([]string, string) {
	model := ""
	if len(pod.AssignedGPUUUIDs) > 0 {
		for _, g := range gpus {
			for _, u := range pod.AssignedGPUUUIDs {
				if g.UUID == u && model == "" {
					model = g.ModelName
				}
			}
		}
		return append([]string(nil), pod.AssignedGPUUUIDs...), model
	}
	var out []string
	for _, g := range gpus {
		if g.AllocatedPod == anchor.Pod && g.AllocatedNamespace == anchor.Namespace {
			out = append(out, g.UUID)
			if model == "" {
				model = g.ModelName
			}
		}
	}
	if len(out) > 0 {
		sort.Strings(out)
		return out, model
	}
	// Nothing attributed: fall back to the node's model for costing, but claim no specific GPUs.
	node := anchor.Node
	if node == "" {
		node = pod.NodeName
	}
	for _, g := range gpus {
		if g.NodeName == node && model == "" {
			model = g.ModelName
		}
	}
	return nil, model
}

func gpuCountFor(pod domain.WorkloadPod, uuids []string) int {
	if pod.RequestedGPUs > 0 {
		return pod.RequestedGPUs
	}
	return len(uuids)
}

func exitCodeOf(ev domain.TimelineEvent) *int {
	raw, ok := ev.Details["exit_code"]
	if !ok {
		return nil
	}
	var n int
	if _, err := fmt.Sscanf(raw, "%d", &n); err != nil {
		return nil
	}
	return &n
}

func restartCountOf(ev domain.TimelineEvent, pod domain.WorkloadPod) int {
	if raw, ok := ev.Details["restart_count"]; ok {
		var n int
		if _, err := fmt.Sscanf(raw, "%d", &n); err == nil {
			return n
		}
	}
	return pod.RestartCount
}

// timelineID is stable across restarts and re-evaluations: the same crash always gets the same id, so a
// postmortem link stays valid and the UI does not flicker between polls.
func timelineID(anchor domain.TimelineEvent) string {
	h := sha256.Sum256([]byte(strings.Join([]string{
		anchor.Namespace, anchor.Pod, anchor.Container,
		anchor.OccurredAt.UTC().Format(time.RFC3339Nano), anchor.Code,
	}, "\x00")))
	return "ct-" + hex.EncodeToString(h[:])[:16]
}

func coverageGapsFor(from, to time.Time, gaps []timelinestore.Gap, picked []domain.TimelineEvent) []string {
	var out []string
	for _, g := range gaps {
		if g.To.Before(from) || g.From.After(to) {
			continue
		}
		out = append(out, g.Describe())
	}
	if len(picked) <= 1 {
		out = append(out, "Only the container termination itself was recorded in this window. "+
			"Kubernetes deletes Warning events about an hour after they fire, so a crash correlated after "+
			"that point cannot recover them.")
	}
	return out
}

func gpuPhrase(ev domain.TimelineEvent) string {
	if ev.GPUUUID != "" {
		return "GPU " + shortUUID(ev.GPUUUID)
	}
	if ev.Node != "" {
		return "a GPU on node " + ev.Node
	}
	return "a GPU"
}

func humanLead(d time.Duration) string {
	s := d.Seconds()
	switch {
	case s < 0:
		return "0s"
	case s < 90:
		return fmt.Sprintf("%.0fs", s)
	case s < 3600:
		return fmt.Sprintf("%.1f min", s/60)
	default:
		return fmt.Sprintf("%.1f h", s/3600)
	}
}

func beforeOrAfter(a, b time.Time) string {
	if a.Before(b) {
		return "before"
	}
	return "around the time"
}

// RelativeOffset renders an event's position against the crash, honestly.
//
// Exact timestamps get an exact offset. Poll-bounded ones get a tilde and an error bar, because GPU Lens
// learned about them on a scrape and the real instant is only known to within the scrape gap. Showing a
// bare "-3s" for something discovered 20 seconds late would be fabricated precision.
func RelativeOffset(ev domain.TimelineEvent, crashAt time.Time) string {
	d := ev.OccurredAt.Sub(crashAt).Seconds()
	mag := math.Abs(d)
	var body string
	switch {
	case mag < 1:
		body = "0s"
	case mag < 90:
		body = fmt.Sprintf("%+.0fs", d)
	case mag < 3600:
		body = fmt.Sprintf("%+.1fm", d/60)
	default:
		body = fmt.Sprintf("%+.1fh", d/3600)
	}
	if mag < 1 {
		return "0s CRASH"
	}
	if ev.Precision == domain.PrecisionPollBounded && ev.UncertaintySeconds >= 1 {
		return fmt.Sprintf("≈%s (±%.0fs)", body, ev.UncertaintySeconds)
	}
	return body
}
