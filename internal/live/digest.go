// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"fmt"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/alert"
	"github.com/Sievehouse/gpu-lens/internal/domain"
	"github.com/Sievehouse/gpu-lens/internal/license"
)

// BuildWeeklyDigest assembles the weekly waste and crash digest from the current crash timelines and burn
// report. Returned ok is false when there is nothing meaningful to send or the licence does not allow it.
func (e *Engine) BuildWeeklyDigest(now time.Time) (alert.Digest, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.buildWeeklyDigestLocked(now)
}

func (e *Engine) buildWeeklyDigestLocked(now time.Time) (alert.Digest, bool) {
	if !e.lic.Has(license.FeatureWeeklyDigest) {
		return alert.Digest{}, false
	}
	if !e.base.Pricing.Enabled {
		return alert.Digest{}, false
	}
	now = now.UTC()

	// The period is the shorter of one week and the retention window: claiming to summarise a week when
	// only 24 hours are retained would overstate what GPU Lens actually saw.
	period := 7 * 24 * time.Hour
	coverage := ""
	if r := e.effectiveRetention(); r < period {
		period = r
		coverage = fmt.Sprintf(
			"Crash-timeline retention on this instance is %.0f hours, so this digest covers that window rather than a full week.",
			r.Hours())
	}
	start := now.Add(-period)

	byRootCause := map[string]alert.DigestCrashLine{}
	byNamespace := map[string]alert.DigestNamespaceLine{}
	for _, t := range e.timelines {
		if t.CrashTime.Before(start) {
			continue
		}
		rc := string(t.LikelyRootCause)
		line := byRootCause[rc]
		line.RootCause, line.Label = rc, domain.RootCauseLabel(t.LikelyRootCause)
		line.Count++
		if t.EstimatedWastedCostUSD != nil {
			line.WasteUSD += *t.EstimatedWastedCostUSD
			ns := byNamespace[t.Namespace]
			ns.Namespace = t.Namespace
			ns.WasteUSD += *t.EstimatedWastedCostUSD
			ns.Crashes++
			byNamespace[t.Namespace] = ns
		} else {
			line.Unpriced++
		}
		byRootCause[rc] = line
	}

	if gaps := e.timeline.GapsOverlapping(start, now); len(gaps) > 0 {
		if coverage != "" {
			coverage += " "
		}
		coverage += fmt.Sprintf("%d period(s) in this window had no telemetry, so the figures below may be incomplete.", len(gaps))
	}

	d := alert.BuildDigest(
		e.clusterNameLocked(), e.base.Pricing.Currency, start, now,
		byRootCause, byNamespace,
		e.burn.IdleBurnPerHour, e.burn.IdleBurnPerMonth, e.burn.IdleGPUs, e.burn.AllocatedGPUs,
		e.burn.Caveats, coverage)
	return d, true
}

// SendWeeklyDigest builds and delivers the digest now. Returns false when the licence or configuration
// does not allow it, or when no alert destination is configured.
func (e *Engine) SendWeeklyDigest(now time.Time) bool {
	d, ok := e.BuildWeeklyDigest(now)
	if !ok {
		return false
	}
	e.mu.Lock()
	n := e.alerts
	meta := alert.Meta{Cluster: e.clusterNameLocked(), DataMode: "live_telemetry", Version: Version}
	e.mu.Unlock()
	if n == nil || !n.Enabled() {
		return false
	}
	n.SendDigest(d, meta)
	e.AddAudit("Weekly digest sent",
		fmt.Sprintf("%d crash(es), estimated %s %.2f in lost runs.", d.TotalCrashes, d.Currency, d.TotalCrashWasteUSD))
	return true
}

// RunWeeklyDigest sends the digest on a schedule until ctx is done.
//
// The schedule is deliberately simple and local: a ticker from process start, not a cron expression. GPU
// Lens has no scheduler, no job store and no leader election, so a cron-shaped promise would be a lie on a
// restart or in a two-replica deployment. Operators who want a precise send time run it from their own
// scheduler against the API.
func (e *Engine) RunWeeklyDigest(stop <-chan struct{}, every time.Duration) {
	if every <= 0 {
		every = 7 * 24 * time.Hour
	}
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-stop:
			return
		case <-t.C:
			e.SendWeeklyDigest(time.Now().UTC())
		}
	}
}
