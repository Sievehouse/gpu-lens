// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package api

import (
	"net/http"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/domain"
	"github.com/Sievehouse/gpu-lens/internal/live"
)

// Simulation-mode crash timelines.
//
// The offline scenarios run through exactly the same correlator as live telemetry (live.BuildTimelines),
// so what someone sees in the simulation is what the real thing does. A fixture that carries no
// timeline_events simply yields an empty feed rather than a fabricated one.

func (s *Server) registerSimTimelineRoutes() {
	s.mux.HandleFunc("/api/v1/timelines", s.handleSimTimelines)
	s.mux.HandleFunc("/api/v1/timelines/", s.handleSimTimelineDetail)
}

// simTimelines builds the crash timelines of the active fixture scenario.
func (s *Server) simTimelines(r *http.Request) ([]domain.CrashTimeline, *domain.ClusterSnapshot, error) {
	snap, _, _, err := s.evaluateActive(r)
	if err != nil {
		return nil, nil, err
	}
	now := snap.CollectedAt
	if now.IsZero() {
		now = time.Now().UTC()
	}
	in := live.CorrelatorInput{
		Events:      snap.TimelineEvents,
		Pods:        snap.Pods,
		GPUs:        snap.GPUs,
		Nodes:       snap.Nodes,
		Thresholds:  s.cfg.Thresholds,
		Pricing:     s.cfg.Pricing,
		ClusterName: snap.ClusterName,
		DataMode:    snap.DataMode,
		Now:         now,
	}
	return live.BuildTimelines(in), snap, nil
}

func (s *Server) handleSimTimelines(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	timelines, snap, err := s.simTimelines(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	resp := domain.TimelineListResponse{
		GeneratedAt: time.Now().UTC(),
		DataMode:    snap.DataMode,
		Total:       len(timelines),
		Timelines:   []domain.TimelineSummary{},
	}
	nsSet, nodeSet, rcSet := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, t := range timelines {
		resp.Timelines = append(resp.Timelines, t.Summarize())
		nsSet[t.Namespace] = true
		nodeSet[t.Node] = true
		rcSet[string(t.LikelyRootCause)] = true
	}
	resp.Returned = len(resp.Timelines)
	resp.StoredEvents = len(snap.TimelineEvents)
	resp.Namespaces = sortedStrings(nsSet)
	resp.Nodes = sortedStrings(nodeSet)
	resp.AvailableRootCauses = sortedStrings(rcSet)
	if len(snap.TimelineEvents) == 0 {
		resp.CoverageGaps = []string{
			"This simulation scenario carries no crash-timeline events. Pick the correlated-failure scenario to see one.",
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleSimTimelineDetail(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	rest := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/v1/timelines/"), "/")
	if rest == "" {
		s.handleSimTimelines(w, r)
		return
	}
	id, action, _ := strings.Cut(rest, "/")
	timelines, _, err := s.simTimelines(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	for _, t := range timelines {
		if t.ID != id {
			continue
		}
		switch action {
		case "":
			writeJSON(w, http.StatusOK, t)
		case "export":
			// The simulation export is always available: there is nothing to license about a fixture,
			// and locking it would make it impossible to see what a Pro export actually looks like.
			now := time.Now().UTC()
			if strings.EqualFold(r.URL.Query().Get("format"), "json") {
				body, err := live.PostmortemJSONBytes(t, now)
				if err != nil {
					writeError(w, http.StatusInternalServerError, "could not render the postmortem")
					return
				}
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.Write(body)
				return
			}
			w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
			w.Write([]byte(live.PostmortemMarkdown(t, now)))
		default:
			writeError(w, http.StatusNotFound, "unknown crash timeline action")
		}
		return
	}
	writeError(w, http.StatusNotFound, "no crash timeline with that id in this scenario")
}

func sortedStrings(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		if k != "" {
			out = append(out, k)
		}
	}
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j] < out[j-1]; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}
