// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/domain"
)

// Cost attribution.
//
// The existing capacity calculator is scrupulous about this and calls its figure an "optional sample cost
// estimate" with a NonWasteDisclaimer, and that discipline is kept here. Two rules:
//
//   - An unknown GPU model yields a nil cost, never zero. Unknown and free are different facts.
//   - Every figure carries a basis string naming the rate and the arithmetic, so a number on screen can
//     always be checked by hand.

// EstimateCrashCost returns the GPU cost of the run that crashed: run_hours * gpu_count * hourly_rate.
func EstimateCrashCost(t domain.CrashTimeline, p config.PricingConfig) (*float64, string) {
	if !p.Enabled {
		return nil, "Cost estimation is switched off (pricing.enabled = false)."
	}
	gpus := t.GPUCount
	if gpus <= 0 {
		gpus = len(t.GPUUUIDs)
	}
	if gpus <= 0 {
		return nil, "No GPU count could be attributed to this workload, so the cost of the lost run is unknown."
	}
	rate, ok := p.RateFor(t.GPUModel)
	if !ok {
		return nil, fmt.Sprintf(
			"No hourly rate is configured for GPU model %q, so the cost of the lost run is unknown. Add it under pricing.gpu_hourly_rates.",
			orDashStr(t.GPUModel))
	}
	hours := t.RunSeconds / 3600
	cost := round2(hours * float64(gpus) * rate)
	basis := fmt.Sprintf("%s GPU-hours (%s run x %d GPU) at %s %.2f/GPU-hr = %s %.2f. %s",
		trimNum(round2(hours*float64(gpus))), humanLead(time.Duration(t.RunSeconds*float64(time.Second))), gpus,
		p.Currency, rate, p.Currency, cost, p.Note)
	return &cost, basis
}

// BurnReport is the live GPU spend picture shown on the Command Center and Capacity views.
type BurnReport struct {
	Enabled  bool   `json:"enabled"`
	Currency string `json:"currency"`

	// AllocatedBurnPerHour is what every allocated GPU costs per hour at the configured rate.
	AllocatedBurnPerHour float64 `json:"allocated_burn_per_hour"`
	// IdleBurnPerHour is the share of that attributable to GPUs that are allocated but running at or
	// below the low-utilization threshold.
	IdleBurnPerHour  float64 `json:"idle_burn_per_hour"`
	IdleBurnPerMonth float64 `json:"idle_burn_per_month"`

	// UnpricedGPUs is how many GPUs had no matching rate. Their cost is excluded, not guessed, and the
	// console shows this count so a low figure is never mistaken for a low spend.
	UnpricedGPUs   int      `json:"unpriced_gpus"`
	UnpricedModels []string `json:"unpriced_models,omitempty"`

	PricedGPUs    int `json:"priced_gpus"`
	IdleGPUs      int `json:"idle_gpus"`
	AllocatedGPUs int `json:"allocated_gpus"`

	// CrashedRunWasteUSD totals EstimatedWastedCostUSD across the timelines in the current window.
	CrashedRunWasteUSD  float64 `json:"crashed_run_waste_usd"`
	CrashedRunsCounted  int     `json:"crashed_runs_counted"`
	CrashedRunsUnpriced int     `json:"crashed_runs_unpriced"`
	CrashWindowHours    float64 `json:"crash_window_hours"`

	TopWastingNamespace    string  `json:"top_wasting_namespace,omitempty"`
	TopWastingNamespaceUSD float64 `json:"top_wasting_namespace_usd"`

	RateCard map[string]float64 `json:"rate_card,omitempty"`
	Note     string             `json:"note"`
	// Caveats are the honest qualifications; the console shows them, it does not bury them.
	Caveats []string `json:"caveats,omitempty"`
}

// ComputeBurn builds the FinOps picture from the current GPU set, pods and crash timelines.
func ComputeBurn(gpus []domain.GPUDevice, pods []domain.WorkloadPod, timelines []domain.CrashTimeline,
	p config.PricingConfig, th config.RuleThresholds, windowHours float64) BurnReport {

	br := BurnReport{
		Enabled:          p.Enabled,
		Currency:         p.Currency,
		RateCard:         p.GPUHourlyRates,
		Note:             p.Note,
		CrashWindowHours: windowHours,
	}
	if !p.Enabled {
		return br
	}

	allocatedPods := make(map[string]bool, len(pods))
	for _, pod := range pods {
		if pod.Phase == "Succeeded" || pod.Phase == "Failed" {
			continue
		}
		allocatedPods[pod.Namespace+"/"+pod.Name] = true
	}

	unpriced := map[string]bool{}
	for _, g := range gpus {
		allocated := g.AllocatedPod != "" && allocatedPods[g.AllocatedNamespace+"/"+g.AllocatedPod]
		if !allocated {
			continue
		}
		br.AllocatedGPUs++
		rate, ok := p.RateFor(g.ModelName)
		if !ok {
			br.UnpricedGPUs++
			if g.ModelName != "" {
				unpriced[g.ModelName] = true
			}
			continue
		}
		br.PricedGPUs++
		br.AllocatedBurnPerHour += rate
		// Stale telemetry is not idle: an unreadable GPU is a blind spot, and counting it as idle would
		// manufacture waste out of a monitoring failure.
		if g.IsStale {
			continue
		}
		if g.Latest.GPUUtilPercent <= th.LowUtilThresholdPercent {
			br.IdleGPUs++
			br.IdleBurnPerHour += rate
		}
	}
	for m := range unpriced {
		br.UnpricedModels = append(br.UnpricedModels, m)
	}
	sort.Strings(br.UnpricedModels)

	byNamespace := map[string]float64{}
	for _, t := range timelines {
		if t.EstimatedWastedCostUSD == nil {
			br.CrashedRunsUnpriced++
			continue
		}
		br.CrashedRunsCounted++
		br.CrashedRunWasteUSD += *t.EstimatedWastedCostUSD
		byNamespace[t.Namespace] += *t.EstimatedWastedCostUSD
	}
	for ns, v := range byNamespace {
		if v > br.TopWastingNamespaceUSD {
			br.TopWastingNamespace, br.TopWastingNamespaceUSD = ns, v
		}
	}

	br.AllocatedBurnPerHour = round2(br.AllocatedBurnPerHour)
	br.IdleBurnPerHour = round2(br.IdleBurnPerHour)
	br.IdleBurnPerMonth = round2(br.IdleBurnPerHour * 24 * 30)
	br.CrashedRunWasteUSD = round2(br.CrashedRunWasteUSD)
	br.TopWastingNamespaceUSD = round2(br.TopWastingNamespaceUSD)

	br.Caveats = append(br.Caveats,
		"Estimates against the configured rate card, not billed amounts.",
		"On reserved or owned hardware an idle GPU has no marginal cost: the spend happened at purchase.")
	if br.UnpricedGPUs > 0 {
		br.Caveats = append(br.Caveats, fmt.Sprintf(
			"%d allocated GPU(s) have no configured rate (%s) and are excluded from these figures.",
			br.UnpricedGPUs, strings.Join(br.UnpricedModels, ", ")))
	}
	if br.CrashedRunsUnpriced > 0 {
		br.Caveats = append(br.Caveats, fmt.Sprintf(
			"%d crashed run(s) could not be costed and are excluded.", br.CrashedRunsUnpriced))
	}
	return br
}

func round2(v float64) float64 { return math.Round(v*100) / 100 }

func trimNum(v float64) string {
	if v == math.Trunc(v) {
		return fmt.Sprintf("%.0f", v)
	}
	return fmt.Sprintf("%.2f", v)
}

func orDashStr(s string) string {
	if strings.TrimSpace(s) == "" {
		return "unknown"
	}
	return s
}
