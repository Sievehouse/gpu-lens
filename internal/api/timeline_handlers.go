// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/license"
	"github.com/Sievehouse/gpu-lens/internal/live"
)

// Crash-timeline routes.
//
// These are deliberately *not* folded into GET /api/v1/live/state. The console polls that payload every
// couple of seconds; shipping every crash timeline on every poll would multiply the response size for data
// that changes rarely and is only looked at on one tab.
//
// The path prefix is /api/v1/live/ to match every other live route. guardLive applies the same same-origin,
// Host-header and method checks the rest of the live API uses.

const timelinesPrefix = "/api/v1/live/timelines"

func (s *Server) registerTimelineRoutes() {
	s.mux.HandleFunc(timelinesPrefix, s.handleTimelines)
	s.mux.HandleFunc(timelinesPrefix+"/", s.handleTimelineDetail)
	s.mux.HandleFunc("/api/v1/live/license", s.handleLicense)
	s.mux.HandleFunc("/api/v1/live/burn", s.handleBurn)
}

// handleTimelines serves the crash feed.
func (s *Server) handleTimelines(w http.ResponseWriter, r *http.Request) {
	if !s.guardLive(w, r, http.MethodGet) {
		return
	}
	q := r.URL.Query()
	f := live.TimelineFilter{
		Namespace: strings.TrimSpace(q.Get("namespace")),
		Node:      strings.TrimSpace(q.Get("node")),
		RootCause: strings.TrimSpace(q.Get("root_cause")),
		Limit:     100,
	}
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 1000 {
			writeError(w, http.StatusBadRequest, "limit must be a whole number between 1 and 1000")
			return
		}
		f.Limit = n
	}
	if raw := strings.TrimSpace(q.Get("since")); raw != "" {
		since, err := parseSince(raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		f.Since = since
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, s.live.Timelines(f))
}

// parseSince accepts either an RFC3339 timestamp or a relative duration such as "24h" or "90m".
func parseSince(raw string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UTC(), nil
	}
	if d, err := time.ParseDuration(raw); err == nil {
		if d <= 0 {
			return time.Time{}, fmt.Errorf("since must be a positive duration, for example 24h")
		}
		return time.Now().UTC().Add(-d), nil
	}
	return time.Time{}, fmt.Errorf("since must be an RFC3339 timestamp (2026-12-16T10:00:00Z) or a duration (24h, 90m)")
}

// handleTimelineDetail serves one timeline, or its postmortem export.
//
//	/api/v1/live/timelines/{id}
//	/api/v1/live/timelines/{id}/export?format=markdown|json
func (s *Server) handleTimelineDetail(w http.ResponseWriter, r *http.Request) {
	if !s.guardLive(w, r, http.MethodGet) {
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, timelinesPrefix+"/")
	rest = strings.Trim(rest, "/")
	if rest == "" {
		s.handleTimelines(w, r)
		return
	}
	id, action, _ := strings.Cut(rest, "/")
	if id == "" {
		writeError(w, http.StatusBadRequest, "a crash timeline id is required")
		return
	}
	t, ok := s.live.TimelineByID(id)
	if !ok {
		writeError(w, http.StatusNotFound, "no crash timeline with that id is in the retention window")
		return
	}
	w.Header().Set("Cache-Control", "no-store")

	switch action {
	case "":
		writeJSON(w, http.StatusOK, t)
	case "export":
		if !s.live.License().Has(license.FeaturePostmortemExport) {
			// 402 rather than 403: this is not an authorization failure, it is an entitlement one, and
			// the message says exactly what to do about it.
			writeError(w, http.StatusPaymentRequired,
				"Postmortem export needs a GPU Lens Pro licence. The full timeline is available on this instance "+
					"at /api/v1/live/timelines/"+id+" and in the console; only the formatted export is licensed.")
			return
		}
		now := time.Now().UTC()
		switch strings.ToLower(strings.TrimSpace(r.URL.Query().Get("format"))) {
		case "", "markdown", "md":
			body := live.PostmortemMarkdown(t, now)
			w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
			w.Header().Set("Content-Disposition",
				fmt.Sprintf("attachment; filename=%q", exportFilename(t.Namespace, t.Pod, t.CrashTime, "md")))
			w.WriteHeader(http.StatusOK)
			w.Write([]byte(body))
		case "json":
			body, err := live.PostmortemJSONBytes(t, now)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "could not render the postmortem")
				return
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Content-Disposition",
				fmt.Sprintf("attachment; filename=%q", exportFilename(t.Namespace, t.Pod, t.CrashTime, "json")))
			w.WriteHeader(http.StatusOK)
			w.Write(body)
		default:
			writeError(w, http.StatusBadRequest, "format must be markdown or json")
		}
	default:
		writeError(w, http.StatusNotFound, "unknown crash timeline action")
	}
}

// exportFilename builds a safe, descriptive download name.
func exportFilename(namespace, pod string, at time.Time, ext string) string {
	safe := func(s string) string {
		var b strings.Builder
		for _, r := range s {
			switch {
			case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_':
				b.WriteRune(r)
			default:
				b.WriteByte('-')
			}
		}
		return strings.Trim(b.String(), "-")
	}
	return fmt.Sprintf("gpulens-postmortem-%s-%s-%s.%s",
		safe(namespace), safe(pod), at.UTC().Format("20060102-150405"), ext)
}

// handleLicense reports the resolved entitlement. Never includes the key itself.
func (s *Server) handleLicense(w http.ResponseWriter, r *http.Request) {
	if !s.guardLive(w, r, http.MethodGet) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, s.live.License())
}

// handleBurn reports the FinOps picture.
func (s *Server) handleBurn(w http.ResponseWriter, r *http.Request) {
	if !s.guardLive(w, r, http.MethodGet) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, s.live.Burn())
}
