// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// FreeRetentionHours is the crash-timeline window available without a licence.
const FreeRetentionHours = 24

// MaxRetentionHours is the ceiling any licence can raise retention to (90 days).
const MaxRetentionHours = 90 * 24

// TimelineConfig configures the crash-timeline event buffer.
type TimelineConfig struct {
	// Enabled turns crash-timeline collection on.
	Enabled bool `json:"enabled"`
	// StoreDir holds the day-segment files. Empty means memory only: timelines survive a config change
	// but not a restart, which is honestly reported in the console rather than silently assumed.
	StoreDir string `json:"store_dir"`
	// RetentionHours is how far back events are kept. Capped at FreeRetentionHours without a licence.
	RetentionHours float64 `json:"retention_hours"`
	// DedupWindowSeconds suppresses re-reports of the same standing fact by the scrape loop.
	DedupWindowSeconds float64 `json:"dedup_window_seconds"`
	// MaxTimelines bounds how many crash timelines one API response may return.
	MaxTimelines int `json:"max_timelines"`
}

// DefaultTimelineConfig returns the Free-tier defaults.
func DefaultTimelineConfig() TimelineConfig {
	return TimelineConfig{
		Enabled: true,
		// Empty by default: a plain `gpulens` run must not scatter a directory into whatever folder it
		// was started from. Durability is opted into with -timeline-dir or GPULENS_TIMELINE_DIR, and the
		// console says plainly when the timeline is memory-only.
		StoreDir:           "",
		RetentionHours:     FreeRetentionHours,
		DedupWindowSeconds: 120,
		MaxTimelines:       500,
	}
}

// Retention returns the configured retention as a duration, clamped to sane bounds.
func (t TimelineConfig) Retention() time.Duration {
	h := t.RetentionHours
	if h <= 0 {
		h = FreeRetentionHours
	}
	if h > MaxRetentionHours {
		h = MaxRetentionHours
	}
	return time.Duration(h * float64(time.Hour))
}

// DedupWindow returns the configured dedup window as a duration.
func (t TimelineConfig) DedupWindow() time.Duration {
	if t.DedupWindowSeconds <= 0 {
		return 2 * time.Minute
	}
	return time.Duration(t.DedupWindowSeconds * float64(time.Second))
}

// Validate checks the timeline settings.
func (t TimelineConfig) Validate() error {
	if t.RetentionHours < 0 {
		return fmt.Errorf("config: timeline.retention_hours must not be negative")
	}
	if t.RetentionHours > MaxRetentionHours {
		return fmt.Errorf("config: timeline.retention_hours must not exceed %d (90 days)", MaxRetentionHours)
	}
	if t.DedupWindowSeconds < 0 {
		return fmt.Errorf("config: timeline.dedup_window_seconds must not be negative")
	}
	if t.MaxTimelines < 0 {
		return fmt.Errorf("config: timeline.max_timelines must not be negative")
	}
	return nil
}

// ApplyTimelineEnv overlays GPULENS_TIMELINE_* environment variables.
func (t *TimelineConfig) ApplyEnv(getenv func(string) string) {
	if getenv == nil {
		getenv = os.Getenv
	}
	if v, ok := envBool(getenv("GPULENS_TIMELINE_ENABLED")); ok {
		t.Enabled = v
	}
	if v := strings.TrimSpace(getenv("GPULENS_TIMELINE_DIR")); v != "" {
		t.StoreDir = v
	}
	if v, err := strconv.ParseFloat(strings.TrimSpace(getenv("GPULENS_TIMELINE_RETENTION_HOURS")), 64); err == nil && v >= 0 {
		t.RetentionHours = v
	}
	if v, err := strconv.ParseFloat(strings.TrimSpace(getenv("GPULENS_TIMELINE_DEDUP_SECONDS")), 64); err == nil && v >= 0 {
		t.DedupWindowSeconds = v
	}
}
