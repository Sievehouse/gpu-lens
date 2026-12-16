// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package source

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/domain"
)

// FaultTracker turns successive DCGM scrapes into discrete GPU fault events for the crash timeline.
//
// Three problems it exists to solve:
//
//  1. DCGM_FI_DEV_XID_ERRORS is a *gauge* holding the last XID code, not a counter. Reading its value on
//     every scrape cannot tell "XID 79 happened again" from "XID 79 is still the last one seen". The
//     tracker therefore emits on a *transition* of that gauge, and prefers DCGM_EXP_XID_ERRORS_TOTAL
//     (a real monotonic counter, per XID code) whenever the exporter publishes it.
//
//  2. Counters reset. When dcgm-exporter restarts, every total drops back to zero. A naive delta would
//     report a huge negative, or worse, treat the next increment from zero as a fresh burst. A decrease is
//     treated as a reset: the baseline is re-seeded and no event is emitted.
//
//  3. The first scrape of a session must not emit. A GPU that has had 400 PCIe replays since boot is not
//     having 400 replays right now. The first observation only seeds the baseline.
//
// Every event it produces is PrecisionPollBounded: the fault happened at some point between the previous
// scrape and this one, so the uncertainty is the scrape gap, and the UI must show it as a range.
type FaultTracker struct {
	// state is keyed by GPU UUID.
	state map[string]*gpuFaultState
}

type gpuFaultState struct {
	seeded       bool
	lastSeen     time.Time
	counters     map[string]float64
	lastXID      int
	lastHealth   int
	lastThrottle string
	node         string
}

// NewFaultTracker builds an empty tracker.
func NewFaultTracker() *FaultTracker {
	return &FaultTracker{state: make(map[string]*gpuFaultState)}
}

// Reset forgets all baselines. Called when a live session restarts, so that pre-existing counter values
// from the previous session are not replayed as new faults.
func (ft *FaultTracker) Reset() {
	ft.state = make(map[string]*gpuFaultState)
}

// counterSpec describes one cumulative fault counter and how to render its increments.
type counterSpec struct {
	metric   string
	code     string
	label    string
	severity domain.Severity
	// minDelta suppresses noise: PCIe replays tick up harmlessly on healthy links, so only a jump
	// matters. ECC double-bit errors matter at one.
	minDelta float64
}

// Observe compares one DCGM scrape against the previous one and returns the fault events in between.
//
// `devices` is the normalized output of the scrape, `raw` the parsed series (needed for the per-code XID
// totals and per-reason clock events, which carry their own labels), and `at` the scrape time.
func (ft *FaultTracker) Observe(devices []domain.GPUDevice, raw []ParsedSeries, mapping config.MetricMappingConfig, at time.Time) []domain.TimelineEvent {
	at = at.UTC()
	var out []domain.TimelineEvent

	xidTotals := labelledTotals(raw, mapping.XIDErrorsTotalMetric, mapping.UUIDLabelCandidates, "xid")
	clockTotals := labelledTotals(raw, mapping.ClockEventsTotalMetric, mapping.UUIDLabelCandidates, "clock_event")

	specs := []counterSpec{
		{metric: "ecc_dbe", code: "ECC_DBE", label: "uncorrectable (double-bit) ECC errors", severity: domain.SeverityCritical, minDelta: 1},
		{metric: "pcie_replay", code: "PCIe_REPLAY", label: "PCIe replays", severity: domain.SeverityWarning, minDelta: 10},
		{metric: "nvlink_crc", code: "NVLINK_CRC", label: "NVLink CRC FLIT errors", severity: domain.SeverityWarning, minDelta: 1},
		{metric: "remapped_rows", code: "REMAPPED_ROWS", label: "uncorrectable remapped rows", severity: domain.SeverityCritical, minDelta: 1},
	}

	for _, dev := range devices {
		if dev.UUID == "" {
			continue
		}
		st, known := ft.state[dev.UUID]
		if !known {
			st = &gpuFaultState{counters: make(map[string]float64), lastXID: -1, lastHealth: -1}
			ft.state[dev.UUID] = st
		}
		gap := scrapeGap(st.lastSeen, at)
		st.node = dev.NodeName

		base := domain.TimelineEvent{
			Source: domain.TimelineSourceGPU, OccurredAt: at, ObservedAt: at,
			Precision: domain.PrecisionPollBounded, UncertaintySeconds: gap,
			Node: dev.NodeName, GPUUUID: dev.UUID,
			Namespace: dev.AllocatedNamespace, Pod: dev.AllocatedPod, Container: dev.AllocatedContainer,
		}

		cur := currentCounters(dev)
		for _, sp := range specs {
			v, ok := cur[sp.metric]
			if !ok {
				continue
			}
			prev, had := st.counters[sp.metric]
			st.counters[sp.metric] = v
			if !st.seeded || !had {
				continue // first observation only seeds the baseline
			}
			if v < prev {
				continue // exporter restarted: counter reset, re-seeded above, nothing to report
			}
			if delta := v - prev; delta >= sp.minDelta {
				ev := base
				ev.Severity = sp.severity
				ev.Code = fmt.Sprintf("%s:+%s", sp.code, trimFloat(delta))
				ev.Summary = fmt.Sprintf("GPU %s on %s reported %s new %s (total %s)",
					shortID(dev.UUID), orUnknown(dev.NodeName), trimFloat(delta), sp.label, trimFloat(v))
				ev.Details = map[string]string{
					"metric": sp.metric, "delta": trimFloat(delta),
					"total": trimFloat(v), "previous_total": trimFloat(prev),
					"gpu_model": dev.ModelName,
				}
				out = append(out, ev)
			}
		}

		// Per-code XID totals (DCGM_EXP_XID_ERRORS_TOTAL{xid="79"}) — the reliable path.
		if codes, ok := xidTotals[dev.UUID]; ok {
			for _, code := range sortedKeysOf(codes) {
				v := codes[code]
				key := "xid_total:" + code
				prev, had := st.counters[key]
				st.counters[key] = v
				if !st.seeded || !had || v <= prev {
					continue
				}
				ev := base
				ev.Severity = domain.SeverityCritical
				ev.Code = "XID:" + code
				ev.Summary = fmt.Sprintf("GPU %s on %s raised XID %s (%s new, %s total)",
					shortID(dev.UUID), orUnknown(dev.NodeName), code, trimFloat(v-prev), trimFloat(v))
				ev.Details = map[string]string{
					"xid": code, "delta": trimFloat(v - prev), "total": trimFloat(v),
					"metric": mapping.XIDErrorsTotalMetric, "gpu_model": dev.ModelName,
					"xid_meaning": XIDMeaning(code),
				}
				out = append(out, ev)
			}
		} else if xid := dev.Latest.XIDErrorCode; xid != 0 && xid != st.lastXID {
			// Fallback: the last-XID gauge changed. Honest but lossy — note that in the details so an
			// operator reading the postmortem knows why a repeat may be missing.
			if st.seeded {
				ev := base
				ev.Severity = domain.SeverityCritical
				ev.Code = "XID:" + strconv.Itoa(xid)
				ev.Summary = fmt.Sprintf("GPU %s on %s raised XID %d",
					shortID(dev.UUID), orUnknown(dev.NodeName), xid)
				ev.Details = map[string]string{
					"xid": strconv.Itoa(xid), "metric": mapping.XIDErrorsMetric,
					"gpu_model": dev.ModelName, "xid_meaning": XIDMeaning(strconv.Itoa(xid)),
					"detection": "last-XID gauge transition; enable DCGM_EXP_XID_ERRORS_TOTAL for per-code counts",
				}
				out = append(out, ev)
			}
		}
		if dev.Latest.XIDErrorCode != 0 {
			st.lastXID = dev.Latest.XIDErrorCode
		}

		// Health status: 0 PASS, 10 WARN, 20 FAIL. Report transitions only.
		if h := dev.Latest.HealthStatus; h != nil {
			if st.seeded && *h != st.lastHealth && *h >= 10 {
				ev := base
				ev.Severity = domain.SeverityWarning
				label := "WARN"
				if *h >= 20 {
					ev.Severity = domain.SeverityCritical
					label = "FAIL"
				}
				ev.Code = "Health:" + label
				ev.Summary = fmt.Sprintf("GPU %s on %s moved to health %s",
					shortID(dev.UUID), orUnknown(dev.NodeName), label)
				ev.Details = map[string]string{
					"health_status": strconv.Itoa(*h), "previous": healthLabel(st.lastHealth),
					"metric": mapping.ExporterHealthStatusMetric, "gpu_model": dev.ModelName,
				}
				out = append(out, ev)
			}
			st.lastHealth = *h
		}

		// Throttling. Prefer the cumulative per-reason totals; fall back to the current reason label.
		if reasons, ok := clockTotals[dev.UUID]; ok {
			for _, reason := range sortedKeysOf(reasons) {
				if !throttleMatters(reason) {
					continue
				}
				v := reasons[reason]
				key := "clock_total:" + reason
				prev, had := st.counters[key]
				st.counters[key] = v
				if !st.seeded || !had || v <= prev {
					continue
				}
				ev := base
				ev.Severity = domain.SeverityWarning
				ev.Code = "Throttle:" + reason
				ev.Summary = fmt.Sprintf("GPU %s on %s throttled (%s)",
					shortID(dev.UUID), orUnknown(dev.NodeName), reason)
				ev.Details = map[string]string{
					"clock_event": reason, "delta": trimFloat(v - prev), "total": trimFloat(v),
					"metric": mapping.ClockEventsTotalMetric, "gpu_model": dev.ModelName,
				}
				out = append(out, ev)
			}
		} else if r := dev.Latest.ClockThrottleReason; r != "" && r != st.lastThrottle && throttleMatters(r) {
			if st.seeded {
				ev := base
				ev.Severity = domain.SeverityWarning
				ev.Code = "Throttle:" + r
				ev.Summary = fmt.Sprintf("GPU %s on %s started throttling (%s)",
					shortID(dev.UUID), orUnknown(dev.NodeName), r)
				ev.Details = map[string]string{
					"clock_event": r, "metric": mapping.ClockEventsCountMetric, "gpu_model": dev.ModelName,
				}
				out = append(out, ev)
			}
		}
		if dev.Latest.ClockThrottleReason != "" {
			st.lastThrottle = dev.Latest.ClockThrottleReason
		}

		st.seeded = true
		st.lastSeen = at
	}

	sort.SliceStable(out, func(i, j int) bool { return out[i].Code < out[j].Code })
	return out
}

// currentCounters extracts the cumulative fault counters present on a normalized device.
func currentCounters(dev domain.GPUDevice) map[string]float64 {
	cur := make(map[string]float64, 4)
	if dev.Latest.ECCDBEVolTotal != nil {
		cur["ecc_dbe"] = float64(*dev.Latest.ECCDBEVolTotal)
	}
	if dev.Latest.PCIeReplayCounter > 0 {
		cur["pcie_replay"] = float64(dev.Latest.PCIeReplayCounter)
	}
	if dev.Latest.NVLinkCRCFlitErrors != nil {
		cur["nvlink_crc"] = float64(*dev.Latest.NVLinkCRCFlitErrors)
	}
	if dev.Latest.UncorrectableRemappedRows > 0 {
		cur["remapped_rows"] = float64(dev.Latest.UncorrectableRemappedRows)
	}
	return cur
}

// labelledTotals groups a cumulative metric by GPU UUID and by one discriminating label
// (the XID code, or the clock-event reason).
func labelledTotals(raw []ParsedSeries, metric string, uuidCandidates []string, label string) map[string]map[string]float64 {
	if metric == "" {
		return nil
	}
	var out map[string]map[string]float64
	for _, s := range raw {
		if s.MetricName != metric {
			continue
		}
		uuid := firstLabel(s.Labels, uuidCandidates)
		key := strings.TrimSpace(s.Labels[label])
		if uuid == "" || key == "" {
			continue
		}
		if out == nil {
			out = make(map[string]map[string]float64)
		}
		if out[uuid] == nil {
			out[uuid] = make(map[string]float64)
		}
		out[uuid][key] += s.Value
	}
	return out
}

// scrapeGap is how long it has been since this GPU was last observed, which is the uncertainty window for
// anything that changed in between. The first observation has no previous scrape, so it reports 0.
func scrapeGap(last, now time.Time) float64 {
	if last.IsZero() {
		return 0
	}
	d := now.Sub(last).Seconds()
	if d < 0 {
		return 0
	}
	return math.Round(d*10) / 10
}

func throttleMatters(reason string) bool {
	r := strings.ToLower(reason)
	return strings.Contains(r, "thermal") || strings.Contains(r, "power") ||
		strings.Contains(r, "hw_slowdown") || strings.Contains(r, "hw_thermal") ||
		strings.Contains(r, "sw_thermal") || strings.Contains(r, "brake")
}

func healthLabel(v int) string {
	switch {
	case v < 0:
		return "unknown"
	case v >= 20:
		return "FAIL"
	case v >= 10:
		return "WARN"
	default:
		return "PASS"
	}
}

func trimFloat(v float64) string {
	if v == math.Trunc(v) && math.Abs(v) < 1e15 {
		return strconv.FormatInt(int64(v), 10)
	}
	return strconv.FormatFloat(v, 'f', 2, 64)
}

func shortID(uuid string) string {
	if len(uuid) <= 12 {
		return uuid
	}
	return uuid[:12] + "…"
}

func sortedKeysOf(m map[string]float64) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// XIDMeaning gives the short, well-known meaning of the XID codes that matter most for workload crashes.
// This is a static lookup table, not a diagnosis: unknown codes return an empty string rather than a guess.
func XIDMeaning(code string) string {
	switch code {
	case "13":
		return "Graphics engine exception (often an illegal memory access from the application)"
	case "31":
		return "GPU memory page fault (usually an application bug: illegal address)"
	case "43":
		return "GPU stopped processing (application-level error)"
	case "48":
		return "Double-bit ECC error (hardware)"
	case "63", "64":
		return "ECC page retirement or row remapping event (hardware)"
	case "74":
		return "NVLink error (hardware or link/cable)"
	case "79":
		return "GPU has fallen off the bus (hardware, driver or power)"
	case "92":
		return "High single-bit ECC error rate (hardware)"
	case "94":
		return "Contained ECC error"
	case "95":
		return "Uncontained ECC error (hardware; workloads on this GPU are lost)"
	case "119", "120":
		return "GSP RPC timeout / GSP error (firmware)"
	default:
		return ""
	}
}
