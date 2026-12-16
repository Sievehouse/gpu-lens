// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package alert

import (
	"fmt"
	"sort"
	"strings"
	"time"
)

// Weekly waste and crash digest.
//
// Deterministic by construction: the same inputs always produce the same text, there is no sampling, no
// ranking heuristic beyond sorting by value, and nothing is generated. The digest reports what the crash
// timelines and the rate card already contain; it invents nothing.

// EventWeeklyDigest is the event type for the digest.
const EventWeeklyDigest = "digest.weekly"

// DigestCrashLine is one root-cause row.
type DigestCrashLine struct {
	RootCause string  `json:"root_cause"`
	Label     string  `json:"label"`
	Count     int     `json:"count"`
	WasteUSD  float64 `json:"waste_usd"`
	// Unpriced is how many crashes in this bucket had no rate and are excluded from WasteUSD.
	Unpriced int `json:"unpriced"`
}

// DigestNamespaceLine is one namespace row.
type DigestNamespaceLine struct {
	Namespace string  `json:"namespace"`
	WasteUSD  float64 `json:"waste_usd"`
	Crashes   int     `json:"crashes"`
}

// Digest is the weekly executive summary.
type Digest struct {
	Cluster     string    `json:"cluster"`
	PeriodStart time.Time `json:"period_start"`
	PeriodEnd   time.Time `json:"period_end"`
	Currency    string    `json:"currency"`

	TotalCrashes        int     `json:"total_crashes"`
	TotalCrashWasteUSD  float64 `json:"total_crash_waste_usd"`
	UnpricedCrashes     int     `json:"unpriced_crashes"`
	IdleBurnPerHourUSD  float64 `json:"idle_burn_per_hour_usd"`
	IdleBurnPerMonthUSD float64 `json:"idle_burn_per_month_usd"`
	IdleGPUs            int     `json:"idle_gpus"`
	AllocatedGPUs       int     `json:"allocated_gpus"`

	TopRootCauses []DigestCrashLine     `json:"top_root_causes"`
	TopNamespaces []DigestNamespaceLine `json:"top_namespaces"`

	// Caveats are carried through verbatim from the burn report. The digest is the one place a figure is
	// most likely to be read by someone who will not click through, so the qualifications travel with it.
	Caveats []string `json:"caveats,omitempty"`
	// CoverageNote warns when part of the period was not observed.
	CoverageNote string `json:"coverage_note,omitempty"`
}

// digestLimit bounds how many rows a digest lists.
const digestLimit = 5

// BuildDigest assembles the weekly summary from already-computed per-crash and per-namespace figures.
// It is a pure function so the formatting can be tested without a notifier or a cluster.
func BuildDigest(cluster, currency string, start, end time.Time,
	byRootCause map[string]DigestCrashLine, byNamespace map[string]DigestNamespaceLine,
	idlePerHour, idlePerMonth float64, idleGPUs, allocatedGPUs int,
	caveats []string, coverageNote string) Digest {

	d := Digest{
		Cluster: cluster, Currency: currency, PeriodStart: start.UTC(), PeriodEnd: end.UTC(),
		IdleBurnPerHourUSD: round2(idlePerHour), IdleBurnPerMonthUSD: round2(idlePerMonth),
		IdleGPUs: idleGPUs, AllocatedGPUs: allocatedGPUs,
		Caveats: caveats, CoverageNote: coverageNote,
	}
	for _, line := range byRootCause {
		d.TotalCrashes += line.Count
		d.TotalCrashWasteUSD += line.WasteUSD
		d.UnpricedCrashes += line.Unpriced
		d.TopRootCauses = append(d.TopRootCauses, line)
	}
	d.TotalCrashWasteUSD = round2(d.TotalCrashWasteUSD)
	sort.SliceStable(d.TopRootCauses, func(i, j int) bool {
		if d.TopRootCauses[i].Count == d.TopRootCauses[j].Count {
			return d.TopRootCauses[i].RootCause < d.TopRootCauses[j].RootCause
		}
		return d.TopRootCauses[i].Count > d.TopRootCauses[j].Count
	})
	if len(d.TopRootCauses) > digestLimit {
		d.TopRootCauses = d.TopRootCauses[:digestLimit]
	}

	for _, line := range byNamespace {
		d.TopNamespaces = append(d.TopNamespaces, line)
	}
	sort.SliceStable(d.TopNamespaces, func(i, j int) bool {
		if d.TopNamespaces[i].WasteUSD == d.TopNamespaces[j].WasteUSD {
			return d.TopNamespaces[i].Namespace < d.TopNamespaces[j].Namespace
		}
		return d.TopNamespaces[i].WasteUSD > d.TopNamespaces[j].WasteUSD
	})
	if len(d.TopNamespaces) > digestLimit {
		d.TopNamespaces = d.TopNamespaces[:digestLimit]
	}
	return d
}

// Text renders the digest as plain text, for a webhook body or an operator reading it in a terminal.
func (d Digest) Text() string {
	var b strings.Builder
	fmt.Fprintf(&b, "GPU Lens weekly digest — %s\n", orDash(d.Cluster))
	fmt.Fprintf(&b, "%s to %s (UTC)\n\n",
		d.PeriodStart.Format("2 Jan 2006"), d.PeriodEnd.Format("2 Jan 2006"))

	if d.TotalCrashes == 0 {
		b.WriteString("No GPU workload crashes were recorded this week.\n")
	} else {
		fmt.Fprintf(&b, "%d GPU workload crash(es). Estimated cost of lost runs: %s %.2f",
			d.TotalCrashes, d.Currency, d.TotalCrashWasteUSD)
		if d.UnpricedCrashes > 0 {
			fmt.Fprintf(&b, " (%d crash(es) could not be costed and are excluded)", d.UnpricedCrashes)
		}
		b.WriteString(".\n\nTop root causes:\n")
		for _, l := range d.TopRootCauses {
			fmt.Fprintf(&b, "  - %s: %d crash(es), %s %.2f\n", l.Label, l.Count, d.Currency, l.WasteUSD)
		}
	}

	fmt.Fprintf(&b, "\nIdle GPU burn: %s %.2f/hr (%s %.2f/mo projected) across %d of %d allocated GPU(s).\n",
		d.Currency, d.IdleBurnPerHourUSD, d.Currency, d.IdleBurnPerMonthUSD, d.IdleGPUs, d.AllocatedGPUs)

	if len(d.TopNamespaces) > 0 {
		b.WriteString("\nNamespaces by crash cost:\n")
		for _, l := range d.TopNamespaces {
			fmt.Fprintf(&b, "  - %s: %s %.2f (%d crash(es))\n", l.Namespace, d.Currency, l.WasteUSD, l.Crashes)
		}
	}
	if d.CoverageNote != "" {
		fmt.Fprintf(&b, "\n%s\n", d.CoverageNote)
	}
	if len(d.Caveats) > 0 {
		b.WriteString("\nHow to read these figures:\n")
		for _, c := range d.Caveats {
			fmt.Fprintf(&b, "  - %s\n", c)
		}
	}
	return b.String()
}

// SlackDigest renders the digest as a Slack Block Kit message.
func SlackDigest(d Digest) map[string]interface{} {
	header := fmt.Sprintf("GPU Lens weekly digest — %s", orDash(d.Cluster))
	blocks := []map[string]interface{}{
		{"type": "header", "text": map[string]interface{}{"type": "plain_text", "text": truncate(header, 150), "emoji": false}},
		{"type": "context", "elements": []map[string]interface{}{
			{"type": "mrkdwn", "text": fmt.Sprintf("%s to %s (UTC)",
				d.PeriodStart.Format("2 Jan 2006"), d.PeriodEnd.Format("2 Jan 2006"))},
		}},
	}

	crashText := "*No GPU workload crashes* were recorded this week."
	if d.TotalCrashes > 0 {
		crashText = fmt.Sprintf("*%d GPU workload crash(es)*\nEstimated cost of lost runs: *%s %.2f* _(estimate)_",
			d.TotalCrashes, d.Currency, d.TotalCrashWasteUSD)
		if d.UnpricedCrashes > 0 {
			crashText += fmt.Sprintf("\n%d crash(es) had no configured GPU rate and are excluded.", d.UnpricedCrashes)
		}
	}
	blocks = append(blocks, map[string]interface{}{
		"type": "section",
		"fields": []map[string]interface{}{
			{"type": "mrkdwn", "text": crashText},
			{"type": "mrkdwn", "text": fmt.Sprintf("*Idle GPU burn*\n%s %.2f/hr · %s %.2f/mo projected\n%d of %d allocated GPU(s) idle",
				d.Currency, d.IdleBurnPerHourUSD, d.Currency, d.IdleBurnPerMonthUSD, d.IdleGPUs, d.AllocatedGPUs)},
		},
	})

	if len(d.TopRootCauses) > 0 {
		var lines []string
		for _, l := range d.TopRootCauses {
			lines = append(lines, fmt.Sprintf("• %s — %d crash(es), %s %.2f",
				escapeSlack(l.Label), l.Count, d.Currency, l.WasteUSD))
		}
		blocks = append(blocks, map[string]interface{}{
			"type": "section",
			"text": map[string]interface{}{"type": "mrkdwn", "text": "*Top root causes*\n" + truncate(strings.Join(lines, "\n"), 2800)},
		})
	}
	if len(d.TopNamespaces) > 0 {
		var lines []string
		for _, l := range d.TopNamespaces {
			lines = append(lines, fmt.Sprintf("• `%s` — %s %.2f (%d crash(es))",
				escapeSlack(l.Namespace), d.Currency, l.WasteUSD, l.Crashes))
		}
		blocks = append(blocks, map[string]interface{}{
			"type": "section",
			"text": map[string]interface{}{"type": "mrkdwn", "text": "*Namespaces by crash cost*\n" + truncate(strings.Join(lines, "\n"), 2800)},
		})
	}

	var notes []string
	if d.CoverageNote != "" {
		notes = append(notes, d.CoverageNote)
	}
	notes = append(notes, d.Caveats...)
	if len(notes) > 0 {
		blocks = append(blocks, map[string]interface{}{
			"type": "context",
			"elements": []map[string]interface{}{
				{"type": "mrkdwn", "text": truncate(escapeSlack(strings.Join(notes, " ")), 2800)},
			},
		})
	}
	return map[string]interface{}{"text": truncate(header, 150), "blocks": blocks}
}

// SendDigest delivers a weekly digest to every configured destination.
// It returns immediately; delivery happens on the notifier's worker with the usual retries.
func (n *Notifier) SendDigest(d Digest, meta Meta) {
	if !n.Enabled() {
		return
	}
	ev := n.event(EventWeeklyDigest, meta, nil, time.Now().UTC())
	ev.Message = d.Text()
	ev.Digest = &d
	n.mu.Lock()
	n.enqueueLocked(ev)
	n.mu.Unlock()
}

func round2(v float64) float64 {
	return float64(int64(v*100+sign(v)*0.5)) / 100
}

func sign(v float64) float64 {
	if v < 0 {
		return -1
	}
	return 1
}

func orDash(s string) string {
	if strings.TrimSpace(s) == "" {
		return "this cluster"
	}
	return s
}
