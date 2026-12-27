// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/domain"
)

// Postmortem export.
//
// The point of this file is the artifact: a correct, timestamped, honestly-gapped incident report that can
// be pasted straight into Slack, a Jira ticket or an NVIDIA RMA. Two things make it worth more than a
// screenshot — it states what GPU Lens could *not* see, and every relative offset carries its error bar.

// redactors strip anything that looks like a credential out of free-text fields before export. Termination
// messages are the container's own stdout tail, and people put tokens in logs.
var redactors = []*regexp.Regexp{
	regexp.MustCompile(`(?i)\b(bearer\s+)[A-Za-z0-9._\-]{16,}`),
	regexp.MustCompile(`(?i)\b(eyJ[A-Za-z0-9._\-]{20,})`), // JWTs
	regexp.MustCompile(`(?i)\b((?:api[_-]?key|token|secret|password|passwd|pwd)\s*[=:]\s*)\S+`),
	regexp.MustCompile(`(?i)\b(gh[pousr]_[A-Za-z0-9]{20,})`), // GitHub tokens
	regexp.MustCompile(`(?i)\b(AKIA[0-9A-Z]{16})`),           // AWS access key ids
	regexp.MustCompile(`(?i)(https?://)[^:/\s]+:[^@/\s]+@`),  // credentials in URLs
}

// Redact removes credential-shaped substrings from text bound for an exported report.
func Redact(s string) string {
	for _, re := range redactors {
		s = re.ReplaceAllString(s, "${1}[redacted]")
	}
	return s
}

// PostmortemJSON is the machine-readable export shape. It is deliberately not the raw CrashTimeline:
// details are redacted and the honest-precision fields are rendered rather than left as raw numbers.
type PostmortemJSON struct {
	Schema      string    `json:"schema"`
	GeneratedAt time.Time `json:"generated_at"`
	GeneratedBy string    `json:"generated_by"`

	ID          string `json:"id"`
	ClusterName string `json:"cluster_name,omitempty"`
	DataMode    string `json:"data_mode"`

	Workload struct {
		Pod       string `json:"pod"`
		Namespace string `json:"namespace"`
		Container string `json:"container,omitempty"`
		Owner     string `json:"owner,omitempty"`
		Node      string `json:"node"`
	} `json:"workload"`

	GPU struct {
		Model string   `json:"model"`
		Count int      `json:"count"`
		UUIDs []string `json:"uuids,omitempty"`
	} `json:"gpu"`

	Run struct {
		StartedAt         time.Time `json:"started_at"`
		CrashTime         time.Time `json:"crash_time"`
		DurationSeconds   float64   `json:"duration_seconds"`
		DurationHuman     string    `json:"duration_human"`
		ExitCode          *int      `json:"exit_code,omitempty"`
		TerminationReason string    `json:"termination_reason,omitempty"`
		RestartCount      int       `json:"restart_count"`
	} `json:"run"`

	RootCause struct {
		Verdict    string `json:"verdict"`
		Label      string `json:"label"`
		Confidence string `json:"confidence"`
		Basis      string `json:"basis"`
		RuleRef    string `json:"rule_ref,omitempty"`
	} `json:"root_cause"`

	Cost struct {
		EstimatedWastedUSD *float64 `json:"estimated_wasted_usd,omitempty"`
		Basis              string   `json:"basis,omitempty"`
	} `json:"cost"`

	CoverageGaps []string          `json:"coverage_gaps,omitempty"`
	Events       []PostmortemEvent `json:"events"`
	Notes        []string          `json:"notes"`
}

// PostmortemEvent is one exported timeline row.
type PostmortemEvent struct {
	Offset             string            `json:"offset"`
	OccurredAt         time.Time         `json:"occurred_at"`
	ObservedAt         time.Time         `json:"observed_at"`
	Precision          string            `json:"precision"`
	UncertaintySeconds float64           `json:"uncertainty_seconds,omitempty"`
	Source             string            `json:"source"`
	Severity           string            `json:"severity"`
	Code               string            `json:"code"`
	Summary            string            `json:"summary"`
	Target             string            `json:"target,omitempty"`
	Details            map[string]string `json:"details,omitempty"`
}

const postmortemSchema = "gpulens.postmortem/v1"

var exportNotes = []string{
	"Produced by GPU Lens from read-only telemetry: the Kubernetes API, DCGM and the local GPU driver.",
	"GPU Lens has no access to container logs (pods/log) or dmesg, so an application-level fault can only " +
		"be reached by elimination, never confirmed positively.",
	"Relative offsets marked with ≈ and a ± range were discovered by polling: the true instant is known " +
		"only to within that range.",
	"Cost figures are estimates against a configured rate card, not billed amounts.",
}

// BuildPostmortem converts a timeline into the redacted export structure.
func BuildPostmortem(t domain.CrashTimeline, now time.Time) PostmortemJSON {
	var pm PostmortemJSON
	pm.Schema = postmortemSchema
	pm.GeneratedAt = now.UTC()
	pm.GeneratedBy = "GPU Lens " + Version
	pm.ID = t.ID
	pm.ClusterName = t.ClusterName
	pm.DataMode = t.DataMode

	pm.Workload.Pod = t.Pod
	pm.Workload.Namespace = t.Namespace
	pm.Workload.Container = t.Container
	pm.Workload.Node = t.Node
	if t.OwnerKind != "" {
		pm.Workload.Owner = t.OwnerKind + "/" + t.OwnerName
	}

	pm.GPU.Model = t.GPUModel
	pm.GPU.Count = t.GPUCount
	pm.GPU.UUIDs = t.GPUUUIDs

	pm.Run.StartedAt = t.StartedAt
	pm.Run.CrashTime = t.CrashTime
	pm.Run.DurationSeconds = t.RunSeconds
	pm.Run.DurationHuman = humanLead(time.Duration(t.RunSeconds * float64(time.Second)))
	pm.Run.ExitCode = t.ExitCode
	pm.Run.TerminationReason = t.TerminationReason
	pm.Run.RestartCount = t.RestartCount

	pm.RootCause.Verdict = string(t.LikelyRootCause)
	pm.RootCause.Label = t.RootCauseLabel
	pm.RootCause.Confidence = string(t.RootCauseConfidence)
	pm.RootCause.Basis = Redact(t.RootCauseBasis)
	pm.RootCause.RuleRef = t.RootCauseRuleRef

	pm.Cost.EstimatedWastedUSD = t.EstimatedWastedCostUSD
	pm.Cost.Basis = t.CostBasis

	pm.CoverageGaps = t.CoverageGaps
	pm.Notes = exportNotes

	for _, ev := range t.Events {
		pe := PostmortemEvent{
			Offset:             RelativeOffset(ev, t.CrashTime),
			OccurredAt:         ev.OccurredAt,
			ObservedAt:         ev.ObservedAt,
			Precision:          string(ev.Precision),
			UncertaintySeconds: ev.UncertaintySeconds,
			Source:             string(ev.Source),
			Severity:           string(ev.Severity),
			Code:               ev.Code,
			Summary:            Redact(ev.Summary),
			Target:             targetOf(ev),
		}
		if len(ev.Details) > 0 {
			pe.Details = make(map[string]string, len(ev.Details))
			for k, v := range ev.Details {
				pe.Details[k] = Redact(v)
			}
		}
		pm.Events = append(pm.Events, pe)
	}
	return pm
}

// PostmortemJSONBytes renders the export as indented JSON.
func PostmortemJSONBytes(t domain.CrashTimeline, now time.Time) ([]byte, error) {
	return json.MarshalIndent(BuildPostmortem(t, now), "", "  ")
}

// PostmortemMarkdown renders the export as Markdown, ready to paste into Slack, Jira or an RMA ticket.
func PostmortemMarkdown(t domain.CrashTimeline, now time.Time) string {
	pm := BuildPostmortem(t, now)
	var b strings.Builder

	fmt.Fprintf(&b, "# GPU crash postmortem — %s/%s\n\n", pm.Workload.Namespace, pm.Workload.Pod)
	if pm.DataMode != "live_telemetry" {
		fmt.Fprintf(&b, "> **%s data.** This report was produced from a simulated scenario, not a real cluster.\n\n",
			strings.ToUpper(strings.ReplaceAll(pm.DataMode, "_", " ")))
	}

	fmt.Fprintf(&b, "**Verdict: %s** (evidence: %s)\n\n", pm.RootCause.Label, pm.RootCause.Confidence)
	fmt.Fprintf(&b, "%s\n\n", pm.RootCause.Basis)

	b.WriteString("## Summary\n\n")
	b.WriteString("| | |\n|:--|:--|\n")
	row := func(k, v string) {
		if strings.TrimSpace(v) != "" {
			fmt.Fprintf(&b, "| **%s** | %s |\n", k, strings.ReplaceAll(v, "|", "\\|"))
		}
	}
	row("Pod", pm.Workload.Namespace+"/"+pm.Workload.Pod)
	row("Container", pm.Workload.Container)
	row("Owner", pm.Workload.Owner)
	row("Node", pm.Workload.Node)
	row("GPU model", pm.GPU.Model)
	if pm.GPU.Count > 0 {
		row("GPU count", fmt.Sprintf("%d", pm.GPU.Count))
	}
	if len(pm.GPU.UUIDs) > 0 {
		row("GPU UUIDs", "`"+strings.Join(pm.GPU.UUIDs, "`, `")+"`")
	} else {
		row("GPU UUIDs", "_not attributed — DCGM pod labels were not available for this workload_")
	}
	row("Started", pm.Run.StartedAt.Format(time.RFC3339))
	row("Crashed", pm.Run.CrashTime.Format(time.RFC3339))
	row("Run duration", pm.Run.DurationHuman)
	if pm.Run.ExitCode != nil {
		row("Exit code", fmt.Sprintf("%d", *pm.Run.ExitCode))
	}
	row("Termination reason", pm.Run.TerminationReason)
	row("Restart count", fmt.Sprintf("%d", pm.Run.RestartCount))
	if pm.Cost.EstimatedWastedUSD != nil {
		row("Estimated cost of lost run", fmt.Sprintf("$%.2f _(estimate)_", *pm.Cost.EstimatedWastedUSD))
	} else {
		row("Estimated cost of lost run", "_unknown — no hourly rate configured for this GPU model_")
	}
	if pm.RootCause.RuleRef != "" {
		row("Related rule", "`"+pm.RootCause.RuleRef+"`")
	}
	b.WriteString("\n")

	if pm.Cost.Basis != "" {
		fmt.Fprintf(&b, "_%s_\n\n", pm.Cost.Basis)
	}

	b.WriteString("## Correlated timeline\n\n")
	if len(pm.Events) == 0 {
		b.WriteString("_No correlated events were recorded in the window._\n\n")
	} else {
		b.WriteString("| Offset | UTC | Source | Code | What happened |\n")
		b.WriteString("|:--|:--|:--|:--|:--|\n")
		for _, ev := range pm.Events {
			fmt.Fprintf(&b, "| `%s` | %s | %s | `%s` | %s |\n",
				ev.Offset, ev.OccurredAt.Format("15:04:05"), ev.Source, ev.Code,
				strings.ReplaceAll(ev.Summary, "|", "\\|"))
		}
		b.WriteString("\n")
	}

	if len(pm.CoverageGaps) > 0 {
		b.WriteString("## Coverage gaps\n\n")
		b.WriteString("This timeline may be incomplete:\n\n")
		for _, g := range pm.CoverageGaps {
			fmt.Fprintf(&b, "- %s\n", g)
		}
		b.WriteString("\n")
	}

	// Hardware detail block: this is the section that makes the report usable as RMA evidence.
	if hw := hardwareEvidence(pm); len(hw) > 0 {
		b.WriteString("## Hardware evidence\n\n")
		for _, line := range hw {
			fmt.Fprintf(&b, "- %s\n", line)
		}
		b.WriteString("\n")
	}

	b.WriteString("## How to read this report\n\n")
	for _, n := range pm.Notes {
		fmt.Fprintf(&b, "- %s\n", n)
	}
	fmt.Fprintf(&b, "\n_Generated %s by %s — report id `%s`._\n",
		pm.GeneratedAt.Format(time.RFC3339), pm.GeneratedBy, pm.ID)
	return b.String()
}

// hardwareEvidence pulls out the GPU-layer facts an RMA ticket needs, with their XID meanings.
func hardwareEvidence(pm PostmortemJSON) []string {
	var out []string
	seen := map[string]bool{}
	for _, ev := range pm.Events {
		if ev.Source != string(domain.TimelineSourceGPU) {
			continue
		}
		key := ev.Code + "|" + ev.Target
		if seen[key] {
			continue
		}
		seen[key] = true
		line := fmt.Sprintf("`%s` on %s at %s", ev.Code, orDashStr(ev.Target), ev.OccurredAt.Format(time.RFC3339))
		if m := ev.Details["xid_meaning"]; m != "" {
			line += " — " + m
		}
		if t := ev.Details["total"]; t != "" {
			line += fmt.Sprintf(" (cumulative total %s)", t)
		}
		out = append(out, line)
	}
	sort.Strings(out)
	return out
}

func targetOf(ev domain.TimelineEvent) string {
	switch {
	case ev.GPUUUID != "":
		return ev.GPUUUID
	case ev.Container != "":
		return ev.Namespace + "/" + ev.Pod + "/" + ev.Container
	case ev.Pod != "":
		return ev.Namespace + "/" + ev.Pod
	default:
		return ev.Node
	}
}
