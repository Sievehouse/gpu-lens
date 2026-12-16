// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/config"
	"github.com/Sievehouse/gpu-lens/internal/rules"
	"github.com/Sievehouse/gpu-lens/internal/source"
	"github.com/Sievehouse/gpu-lens/internal/store"
)

// newSimServer builds a fixture-only server on the crash-timeline scenario, with no live engine: the
// hosted demo and `-mode fixture` run exactly that way.
func newSimServer(t *testing.T) *Server {
	t.Helper()
	cfg := config.DefaultConfig()
	cfg.Source.FixturesDir = "../../fixtures"
	cfg.Source.DefaultScenarioID = "scenario-7-crash-timeline"
	fs, err := source.NewFixtureSource(cfg.Source.FixturesDir, cfg.Source.DefaultScenarioID)
	if err != nil {
		t.Skipf("fixtures unavailable: %v", err)
	}
	return NewServer(cfg, fs, rules.NewDefaultEngine(), store.NewIncidentStore(""), nil)
}

func TestParseSinceAcceptsTimestampsAndDurations(t *testing.T) {
	if _, err := parseSince("2026-10-18T12:00:00Z"); err != nil {
		t.Errorf("RFC3339 must be accepted: %v", err)
	}
	got, err := parseSince("24h")
	if err != nil {
		t.Fatalf("a duration must be accepted: %v", err)
	}
	if d := time.Since(got); d < 23*time.Hour || d > 25*time.Hour {
		t.Errorf("24h resolved to %v ago", d)
	}
	for _, bad := range []string{"yesterday", "-5h", "0s", ""} {
		if _, err := parseSince(bad); err == nil {
			t.Errorf("%q should be rejected", bad)
		}
	}
}

// Export filenames end up on an operator's disk and in ticket attachments: they must be safe and
// descriptive, with no path traversal from a hostile pod or namespace name.
func TestExportFilenameIsSafe(t *testing.T) {
	at := time.Date(2026, 10, 18, 11, 54, 0, 0, time.UTC)
	got := exportFilename("ml/../../etc", "pod name;rm -rf", at, "md")
	for _, bad := range []string{"/", "..", ";", " "} {
		if strings.Contains(got, bad) {
			t.Errorf("filename %q must not contain %q", got, bad)
		}
	}
	if !strings.HasPrefix(got, "gpulens-postmortem-") || !strings.HasSuffix(got, ".md") {
		t.Errorf("unexpected filename %q", got)
	}
	if !strings.Contains(got, "20261018-115400") {
		t.Errorf("the filename must carry the crash time, got %q", got)
	}
}

// The simulation timeline routes must work with no live engine attached, because the hosted demo and
// the fixture mode run exactly that way.
func TestSimulationTimelineRoutesWorkWithoutLiveEngine(t *testing.T) {
	s := newSimServer(t)

	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/timelines", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/timelines = %d, body %s", rec.Code, rec.Body.String())
	}
	var list struct {
		Total     int `json:"total"`
		Timelines []struct {
			ID              string   `json:"id"`
			LikelyRootCause string   `json:"likely_root_cause"`
			RootCauseLabel  string   `json:"root_cause_label"`
			Confidence      string   `json:"root_cause_confidence"`
			Cost            *float64 `json:"estimated_wasted_cost_usd"`
		} `json:"timelines"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if list.Total == 0 {
		t.Skip("the active scenario carries no crash-timeline events")
	}

	id := list.Timelines[0].ID
	rec = httptest.NewRecorder()
	s.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/timelines/"+id, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("detail = %d: %s", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	s.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/timelines/"+id+"/export?format=markdown", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("markdown export = %d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{"# GPU crash postmortem", "## Correlated timeline", "pods/log"} {
		if !strings.Contains(body, want) {
			t.Errorf("the export must contain %q", want)
		}
	}

	rec = httptest.NewRecorder()
	s.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/timelines/"+id+"/export?format=json", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("json export = %d", rec.Code)
	}
	var pm map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &pm); err != nil {
		t.Fatalf("the JSON export must be valid JSON: %v", err)
	}
	if pm["schema"] != "gpulens.postmortem/v1" {
		t.Errorf("schema = %v", pm["schema"])
	}

	rec = httptest.NewRecorder()
	s.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/timelines/does-not-exist", nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("an unknown id must 404, got %d", rec.Code)
	}
}

func TestSimulationTimelinesRejectNonGET(t *testing.T) {
	s := newSimServer(t)
	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/timelines", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST must be refused, got %d", rec.Code)
	}
}
