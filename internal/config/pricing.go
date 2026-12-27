// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package config

import (
	"sort"
	"strings"
)

// PricingConfig holds the GPU hourly rate card used for cost estimates.
//
// Honesty rules baked into the design, matching CapacityMethodology.NonWasteDisclaimer:
//
//   - An unknown GPU model produces a nil cost, never a zero. "We do not know" and "it is free" are
//     different answers and the console must not conflate them.
//   - These are estimates against a configured rate, not billed amounts. On reserved or owned hardware an
//     idle GPU costs nothing *marginally* — the money was spent at purchase. The UI must keep the word
//     "estimate" on the tile, not hide it in a tooltip.
//   - Nothing is enabled by default beyond a documented default rate card the operator can replace.
type PricingConfig struct {
	// Enabled turns cost estimation on. Defaults to true with the built-in rate card; an operator who
	// does not want dollar figures anywhere sets this to false.
	Enabled bool `json:"enabled"`

	// Currency is a display label only. No conversion is performed.
	Currency string `json:"currency"`

	// GPUHourlyRates maps a GPU model name to its hourly rate. Keys are matched case-insensitively and
	// by substring, so "NVIDIA H100 80GB HBM3" matches the "H100" entry.
	GPUHourlyRates map[string]float64 `json:"gpu_hourly_rates"`

	// DefaultHourlyRate is used when no model matches. Zero (the default) means "unknown", which keeps
	// the cost nil rather than inventing a number.
	DefaultHourlyRate float64 `json:"default_hourly_rate"`

	// Note is shown next to every figure derived from this rate card.
	Note string `json:"note"`
}

// DefaultPricing returns the built-in rate card: public on-demand list prices, rounded, as a starting
// point. Every real deployment should replace these with its own negotiated or amortized numbers.
func DefaultPricing() PricingConfig {
	return PricingConfig{
		Enabled:  true,
		Currency: "USD",
		GPUHourlyRates: map[string]float64{
			"H200":   4.50,
			"H100":   3.50,
			"A100":   2.00,
			"L40S":   1.40,
			"A10":    0.90,
			"L4":     0.70,
			"T4":     0.35,
			"V100":   0.80,
			"MI300X": 3.20,
			"MI250X": 2.20,
			"MI210":  1.30,
		},
		DefaultHourlyRate: 0,
		Note: "Estimate against the configured rate card, not a billed amount. " +
			"On reserved or owned hardware an idle GPU has no marginal cost.",
	}
}

// RateFor resolves the hourly rate for a GPU model.
// The second return value is false when no rate is known — the caller must then report cost as unknown.
func (p PricingConfig) RateFor(model string) (float64, bool) {
	if !p.Enabled {
		return 0, false
	}
	m := strings.ToUpper(strings.TrimSpace(model))
	if m != "" && len(p.GPUHourlyRates) > 0 {
		// Exact match first.
		for k, v := range p.GPUHourlyRates {
			if strings.EqualFold(strings.TrimSpace(k), model) {
				return v, v > 0
			}
		}
		// Then longest substring match, so "H100" does not win over "H100 NVL" if both are configured.
		keys := make([]string, 0, len(p.GPUHourlyRates))
		for k := range p.GPUHourlyRates {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool { return len(keys[i]) > len(keys[j]) })
		for _, k := range keys {
			if strings.Contains(m, strings.ToUpper(strings.TrimSpace(k))) {
				return p.GPUHourlyRates[k], p.GPUHourlyRates[k] > 0
			}
		}
	}
	if p.DefaultHourlyRate > 0 {
		return p.DefaultHourlyRate, true
	}
	return 0, false
}

// KnownModels lists the configured rate-card entries, sorted, for the console tooltip.
func (p PricingConfig) KnownModels() []string {
	out := make([]string, 0, len(p.GPUHourlyRates))
	for k := range p.GPUHourlyRates {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
