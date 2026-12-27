// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"sort"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/domain"
	"github.com/Sievehouse/gpu-lens/internal/license"
	"github.com/Sievehouse/gpu-lens/internal/source"
	"github.com/Sievehouse/gpu-lens/internal/timelinestore"
)

// Engine wiring for the crash timeline.
//
// Lock discipline: the event store has its own mutex and never calls back into the Engine, so the lock
// order is always engine -> store and a deadlock is not reachable. Reads of the store from the HTTP path
// deliberately do not take e.mu at all, so a slow timeline query cannot stall the 2-second collection tick.

// timelineEnabled reports whether crash-timeline collection is on.
func (e *Engine) timelineEnabled() bool {
	return e.timeline != nil && e.base.Timeline.Enabled
}

// ingestTimelineLocked records this tick's crash-timeline facts. Called from integrateLocked.
func (e *Engine) ingestTimelineLocked(outs []outcome, tickTime time.Time) {
	if !e.timelineEnabled() {
		return
	}
	var events []domain.TimelineEvent

	for _, out := range outs {
		switch out.id {
		case SourceKubernetes:
			if out.err != nil {
				// The API server could not be read: note the window so a timeline drawn across it says
				// it may be incomplete, instead of looking clean.
				e.noteGapLocked(SourceKubernetes, out.at, "the Kubernetes API could not be read")
				continue
			}
			if out.k8s != nil {
				events = append(events, out.k8s.TimelineEvents...)
			}
			e.lastK8sOKAt = out.at

		case SourceDCGM:
			if out.err != nil {
				e.noteGapLocked(SourceDCGM, out.at, "the DCGM exporter could not be scraped")
				continue
			}
			st := e.src[SourceDCGM]
			if out.dcgm != nil && st != nil && st.dcgmNorm != nil {
				events = append(events, e.faults.Observe(
					st.dcgmNorm.GPUs, out.dcgm.Series, source.LiveMetricMapping(e.base.MetricMappings), out.at)...)
			}
			e.lastDCGMOKAt = out.at
		}
	}

	// Faults seen by the local driver (nvidia-smi / amd-smi) when no DCGM exporter is present. The local
	// driver cannot report XID or ECC counters, so this only ever contributes health and throttle facts;
	// that limitation is already surfaced by Sources → Checks in the console.
	if len(events) > 0 {
		e.timeline.Append(events...)
	}
}

// noteGapLocked records that a source was unreadable around `at`.
func (e *Engine) noteGapLocked(sourceID string, at time.Time, reason string) {
	var last time.Time
	switch sourceID {
	case SourceKubernetes:
		last = e.lastK8sOKAt
	case SourceDCGM:
		last = e.lastDCGMOKAt
	}
	if last.IsZero() {
		last = at.Add(-e.refreshPeriodLocked(sourceID))
	}
	if !at.After(last) {
		return
	}
	e.timeline.RecordGap(timelinestore.Gap{From: last, To: at, Source: sourceID, Reason: reason})
}

// rebuildTimelinesLocked recomputes the crash timelines and the burn report from the event store.
func (e *Engine) rebuildTimelinesLocked(now time.Time) {
	if !e.timelineEnabled() {
		e.timelines, e.burn = nil, BurnReport{}
		return
	}
	retention := e.effectiveRetention()
	from := now.Add(-retention)
	events := e.timeline.Query(from, now)

	in := CorrelatorInput{
		Events:      events,
		Pods:        e.viewPods,
		Nodes:       e.viewNodes,
		Thresholds:  e.thresholds,
		Pricing:     e.base.Pricing,
		Gaps:        e.timeline.GapsOverlapping(from, now),
		ClusterName: e.clusterNameLocked(),
		DataMode:    "live_telemetry",
		Now:         now,
	}
	if e.snapshot != nil {
		in.GPUs = e.snapshot.GPUs
	}
	e.timelines = BuildTimelines(in)
	if max := e.base.Timeline.MaxTimelines; max > 0 && len(e.timelines) > max {
		e.timelines = e.timelines[:max]
	}
	var gpus []domain.GPUDevice
	if e.snapshot != nil {
		gpus = e.snapshot.GPUs
	}
	e.burn = ComputeBurn(gpus, e.viewPods, e.timelines, e.base.Pricing, e.thresholds, retention.Hours())
}

func (e *Engine) clusterNameLocked() string {
	if n := strings.TrimSpace(e.cfg.ClusterName); n != "" {
		return n
	}
	if e.snapshot != nil && e.snapshot.ClusterName != "" {
		return e.snapshot.ClusterName
	}
	return e.hostname
}

// effectiveRetention is the configured retention capped by the current licence entitlement.
func (e *Engine) effectiveRetention() time.Duration {
	want := e.base.Timeline.Retention()
	if cap := e.lic.RetentionCap(); want > cap {
		return cap
	}
	return want
}

// ----------------------------------------------------------------------------------------------
// Public accessors used by the API layer. These take the engine lock only briefly and copy out.
// ----------------------------------------------------------------------------------------------

// TimelineFilter narrows a crash-timeline query.
type TimelineFilter struct {
	Namespace string
	Node      string
	RootCause string
	Since     time.Time
	Limit     int
}

// Timelines returns the crash feed matching a filter, newest first.
func (e *Engine) Timelines(f TimelineFilter) domain.TimelineListResponse {
	e.mu.Lock()
	all := append([]domain.CrashTimeline(nil), e.timelines...)
	retention := e.effectiveRetention()
	dataMode := "live_telemetry"
	enabled := e.timelineEnabled()
	var gaps []timelinestore.Gap
	stored := 0
	if enabled {
		now := time.Now().UTC()
		gaps = e.timeline.GapsOverlapping(now.Add(-retention), now)
		stored = e.timeline.Len()
	}
	e.mu.Unlock()

	resp := domain.TimelineListResponse{
		GeneratedAt:    time.Now().UTC(),
		DataMode:       dataMode,
		RetentionHours: retention.Hours(),
		WindowHours:    retention.Hours(),
		StoredEvents:   stored,
	}
	for _, g := range gaps {
		resp.CoverageGaps = append(resp.CoverageGaps, g.Describe())
	}

	nsSet, nodeSet, rcSet := map[string]bool{}, map[string]bool{}, map[string]bool{}
	var matched []domain.CrashTimeline
	for _, t := range all {
		// The facet lists describe everything retained, not just what passed the filter, so the
		// dropdowns do not collapse to one entry as soon as a filter is applied.
		if t.Namespace != "" {
			nsSet[t.Namespace] = true
		}
		if t.Node != "" {
			nodeSet[t.Node] = true
		}
		rcSet[string(t.LikelyRootCause)] = true

		if f.Namespace != "" && !strings.EqualFold(t.Namespace, f.Namespace) {
			continue
		}
		if f.Node != "" && !strings.EqualFold(t.Node, f.Node) {
			continue
		}
		if f.RootCause != "" && !strings.EqualFold(string(t.LikelyRootCause), f.RootCause) {
			continue
		}
		if !f.Since.IsZero() && t.CrashTime.Before(f.Since) {
			continue
		}
		matched = append(matched, t)
	}
	resp.Total = len(matched)
	if f.Limit > 0 && len(matched) > f.Limit {
		matched = matched[:f.Limit]
	}
	for _, t := range matched {
		resp.Timelines = append(resp.Timelines, t.Summarize())
	}
	resp.Returned = len(resp.Timelines)
	resp.Namespaces = sortedSet(nsSet)
	resp.Nodes = sortedSet(nodeSet)
	resp.AvailableRootCauses = sortedSet(rcSet)
	if resp.Timelines == nil {
		resp.Timelines = []domain.TimelineSummary{}
	}
	return resp
}

// TimelineByID returns one full crash timeline.
func (e *Engine) TimelineByID(id string) (domain.CrashTimeline, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, t := range e.timelines {
		if t.ID == id {
			return t, true
		}
	}
	return domain.CrashTimeline{}, false
}

// Burn returns the current FinOps picture.
func (e *Engine) Burn() BurnReport {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.burn
}

// License returns the resolved entitlement, with the live node count filled in.
func (e *Engine) License() license.Status {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.licenseStatusLocked()
}

func (e *Engine) licenseStatusLocked() license.Status {
	st := e.lic
	nodes := 0
	for _, n := range e.viewNodes {
		if n.GPUCapacity > 0 || n.GPUAllocatable > 0 {
			nodes++
		}
	}
	if nodes == 0 && len(e.gpuViews) > 0 {
		nodes = 1 // a standalone GPU host is one node even with no Kubernetes
	}
	st.NodesObserved = nodes
	st.OverNodeLimit = st.Valid && st.MaxNodes > 0 && nodes > st.MaxNodes
	return st
}

// SetLicense installs a resolved entitlement and applies its retention cap immediately.
func (e *Engine) SetLicense(st license.Status) {
	e.mu.Lock()
	e.lic = st
	store := e.timeline
	retention := e.effectiveRetention()
	e.mu.Unlock()
	if store != nil {
		store.SetRetention(retention)
	}
}

// TimelineStats exposes the event store's state for the console.
func (e *Engine) TimelineStats() timelinestore.Stats {
	e.mu.Lock()
	store := e.timeline
	enabled := e.base.Timeline.Enabled
	e.mu.Unlock()
	if store == nil || !enabled {
		return timelinestore.Stats{Enabled: false}
	}
	return store.Stats()
}

func sortedSet(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		if k != "" {
			out = append(out, k)
		}
	}
	sort.Strings(out)
	return out
}
