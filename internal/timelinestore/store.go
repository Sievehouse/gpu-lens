// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

// Package timelinestore keeps the rolling buffer of crash-timeline events.
//
// Why this is not internal/store: IncidentStore holds a map of currently-open incidents and rewrites its
// whole JSON file on every upsert. That is fine for a few dozen live incidents, and completely wrong for a
// retention window measured in days — a single node crash-looping every 30 seconds produces on the order of
// a quarter of a million events over 90 days, and rewriting the entire file on every collection tick would
// dominate the process.
//
// The design here is an append-only log split into UTC day segments:
//
//	<dir>/events-2026-12-16.jsonl
//	<dir>/events-2026-12-17.jsonl
//
// Appends are O(1) and touch only the current segment. Pruning deletes whole segment files, so expiring a
// day of history costs one unlink instead of a rewrite. Reads walk only the segments that overlap the
// requested window. A short-window dedup table suppresses the scrape-loop repetition of standing conditions.
//
// Everything is standard library: no SQLite, no cgo, no new module dependency.
package timelinestore

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/domain"
)

const (
	segmentPrefix = "events-"
	segmentSuffix = ".jsonl"
	segmentLayout = "2006-01-02"

	// DefaultDedupWindow suppresses an identical (source, code, pod, gpu, node) fact reported again
	// within this long. Standing conditions are re-reported by every scrape; one row per window is enough
	// to reconstruct the timeline without flooding it.
	DefaultDedupWindow = 2 * time.Minute

	// DefaultRetention is the Free-tier window. A licensed instance may raise this.
	DefaultRetention = 24 * time.Hour

	// maxEventsPerRead bounds a single query so a pathological segment cannot exhaust memory.
	maxEventsPerRead = 200000
)

// Options configures a Store.
type Options struct {
	// Dir is the directory holding segment files. Empty means memory-only (nothing survives a restart).
	Dir string
	// Retention is how far back events are kept. Zero means DefaultRetention.
	Retention time.Duration
	// DedupWindow is the suppression window for repeated identical facts. Zero means DefaultDedupWindow.
	DedupWindow time.Duration
}

// Store is a durable, append-only, time-bucketed event buffer. It is safe for concurrent use and holds its
// own lock: callers must never reach it while holding the live engine's mutex.
type Store struct {
	mu sync.RWMutex

	dir         string
	retention   time.Duration
	dedupWindow time.Duration

	// hot is the in-memory copy of everything inside the retention window, kept sorted by OccurredAt.
	// Reads are served from here; segments exist so that it can be rebuilt after a restart.
	hot []domain.TimelineEvent

	// lastSeen is the dedup table: DedupKey -> when that fact was last admitted.
	lastSeen map[string]time.Time

	// seq makes event IDs unique within a process even when two facts share a timestamp.
	seq uint64

	// gaps records windows where collection was not running or a source was unreachable, so a timeline
	// drawn across such a window can say it may be incomplete instead of looking clean.
	gaps []Gap

	lastErr     string
	lastPruneAt time.Time
	writeCount  int
	dropCount   int
}

// Gap is a period where GPU Lens could not see part of the picture.
type Gap struct {
	From   time.Time `json:"from"`
	To     time.Time `json:"to"`
	Source string    `json:"source"`
	Reason string    `json:"reason"`
}

// Describe renders a gap as one operator-facing line.
func (g Gap) Describe() string {
	d := g.To.Sub(g.From).Round(time.Second)
	return fmt.Sprintf("%s: no data from %s to %s (%s) — %s",
		g.Source, g.From.UTC().Format(time.RFC3339), g.To.UTC().Format(time.RFC3339), d, g.Reason)
}

// Stats reports the store's current state for the console and /metrics.
type Stats struct {
	Enabled          bool      `json:"enabled"`
	Dir              string    `json:"dir"`
	Events           int       `json:"events"`
	Segments         int       `json:"segments"`
	RetentionHours   float64   `json:"retention_hours"`
	OldestEvent      time.Time `json:"oldest_event"`
	NewestEvent      time.Time `json:"newest_event"`
	Written          int       `json:"written"`
	DeduplicatedAway int       `json:"deduplicated_away"`
	Gaps             []Gap     `json:"gaps,omitempty"`
	LastError        string    `json:"last_error,omitempty"`
}

// New opens (or creates) a store and loads whatever is still inside the retention window.
// A load failure is reported through Stats().LastError and never prevents the store from working.
func New(opts Options) *Store {
	s := &Store{
		dir:         strings.TrimSpace(opts.Dir),
		retention:   opts.Retention,
		dedupWindow: opts.DedupWindow,
		lastSeen:    make(map[string]time.Time),
	}
	if s.retention <= 0 {
		s.retention = DefaultRetention
	}
	if s.dedupWindow <= 0 {
		s.dedupWindow = DefaultDedupWindow
	}
	if s.dir != "" {
		if err := os.MkdirAll(s.dir, 0o700); err != nil {
			s.lastErr = err.Error()
			s.dir = ""
		} else if err := s.loadLocked(time.Now().UTC()); err != nil {
			s.lastErr = err.Error()
		}
	}
	return s
}

// Retention returns the active retention window.
func (s *Store) Retention() time.Duration {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.retention
}

// SetRetention changes the retention window and prunes immediately. Used when a licence raises the limit
// above the Free-tier 24 hours, and when it expires and the limit drops back.
func (s *Store) SetRetention(d time.Duration) {
	if d <= 0 {
		d = DefaultRetention
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.retention == d {
		return
	}
	grew := d > s.retention
	s.retention = d
	if grew && s.dir != "" {
		// A wider window may expose segments that were out of range before.
		if err := s.loadLocked(time.Now().UTC()); err != nil {
			s.lastErr = err.Error()
		}
		return
	}
	s.pruneLocked(time.Now().UTC())
}

// Append admits events that are not duplicates of a fact already recorded inside the dedup window.
// It returns how many were actually stored. Events are stamped with an ID if they do not have one.
func (s *Store) Append(events ...domain.TimelineEvent) int {
	if len(events) == 0 {
		return 0
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().UTC()
	cutoff := now.Add(-s.retention)
	admitted := make([]domain.TimelineEvent, 0, len(events))

	for _, ev := range events {
		if ev.OccurredAt.IsZero() {
			ev.OccurredAt = now
		}
		ev.OccurredAt = ev.OccurredAt.UTC()
		if ev.ObservedAt.IsZero() {
			ev.ObservedAt = ev.OccurredAt
		}
		ev.ObservedAt = ev.ObservedAt.UTC()
		if ev.Precision == "" {
			ev.Precision = domain.PrecisionExact
		}
		// Events older than the retention window are pointless to store.
		if ev.OccurredAt.Before(cutoff) {
			s.dropCount++
			continue
		}
		key := ev.DedupKey()
		if prev, ok := s.lastSeen[key]; ok && ev.OccurredAt.Sub(prev) < s.dedupWindow && !ev.OccurredAt.Before(prev) {
			s.dropCount++
			continue
		}
		s.lastSeen[key] = ev.OccurredAt
		if ev.ID == "" {
			s.seq++
			ev.ID = fmt.Sprintf("tev-%d-%06d", ev.OccurredAt.UnixNano()/int64(time.Millisecond), s.seq)
		}
		admitted = append(admitted, ev)
	}
	if len(admitted) == 0 {
		return 0
	}

	s.hot = append(s.hot, admitted...)
	s.sortHotLocked()
	s.writeCount += len(admitted)

	if s.dir != "" {
		if err := s.appendSegmentsLocked(admitted); err != nil {
			s.lastErr = err.Error()
		} else {
			s.lastErr = ""
		}
	}
	// Prune at most once a minute: pruning walks the directory, and the tick loop calls us often.
	if now.Sub(s.lastPruneAt) > time.Minute {
		s.pruneLocked(now)
	}
	return len(admitted)
}

func (s *Store) sortHotLocked() {
	sort.SliceStable(s.hot, func(i, j int) bool {
		if s.hot[i].OccurredAt.Equal(s.hot[j].OccurredAt) {
			return s.hot[i].ID < s.hot[j].ID
		}
		return s.hot[i].OccurredAt.Before(s.hot[j].OccurredAt)
	})
}

// Query returns every stored event whose OccurredAt falls in [from, to], in chronological order.
// A zero `from` means the start of the retention window; a zero `to` means now.
func (s *Store) Query(from, to time.Time) []domain.TimelineEvent {
	s.mu.RLock()
	defer s.mu.RUnlock()
	now := time.Now().UTC()
	if to.IsZero() {
		to = now
	}
	if from.IsZero() {
		from = now.Add(-s.retention)
	}
	from, to = from.UTC(), to.UTC()

	out := make([]domain.TimelineEvent, 0, 64)
	for _, ev := range s.hot {
		if ev.OccurredAt.Before(from) {
			continue
		}
		if ev.OccurredAt.After(to) {
			break // hot is sorted
		}
		out = append(out, ev)
		if len(out) >= maxEventsPerRead {
			break
		}
	}
	return out
}

// Len reports how many events are currently held.
func (s *Store) Len() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.hot)
}

// RecordGap notes a window in which a source could not be read, so timelines overlapping it can say so.
// Consecutive gaps from the same source are merged.
func (s *Store) RecordGap(g Gap) {
	if g.From.IsZero() || g.To.IsZero() || !g.To.After(g.From) {
		return
	}
	g.From, g.To = g.From.UTC(), g.To.UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.gaps {
		if s.gaps[i].Source == g.Source && !g.From.After(s.gaps[i].To.Add(time.Minute)) {
			if g.To.After(s.gaps[i].To) {
				s.gaps[i].To = g.To
			}
			if g.From.Before(s.gaps[i].From) {
				s.gaps[i].From = g.From
			}
			return
		}
	}
	s.gaps = append(s.gaps, g)
	if len(s.gaps) > 64 {
		s.gaps = s.gaps[len(s.gaps)-64:]
	}
}

// GapsOverlapping returns every recorded gap that intersects [from, to].
func (s *Store) GapsOverlapping(from, to time.Time) []Gap {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var out []Gap
	for _, g := range s.gaps {
		if g.To.Before(from) || g.From.After(to) {
			continue
		}
		out = append(out, g)
	}
	return out
}

// Stats snapshots the store for the console.
func (s *Store) Stats() Stats {
	s.mu.RLock()
	defer s.mu.RUnlock()
	st := Stats{
		Enabled:          true,
		Dir:              s.dir,
		Events:           len(s.hot),
		RetentionHours:   s.retention.Hours(),
		Written:          s.writeCount,
		DeduplicatedAway: s.dropCount,
		Gaps:             append([]Gap(nil), s.gaps...),
		LastError:        s.lastErr,
	}
	if len(s.hot) > 0 {
		st.OldestEvent = s.hot[0].OccurredAt
		st.NewestEvent = s.hot[len(s.hot)-1].OccurredAt
	}
	if s.dir != "" {
		if names, err := s.segmentNamesLocked(); err == nil {
			st.Segments = len(names)
		}
	}
	return st
}

// ----------------------------------------------------------------------------------------------
// Segment files
// ----------------------------------------------------------------------------------------------

func (s *Store) segmentPath(day time.Time) string {
	return filepath.Join(s.dir, segmentPrefix+day.UTC().Format(segmentLayout)+segmentSuffix)
}

func (s *Store) segmentNamesLocked() ([]string, error) {
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range entries {
		n := e.Name()
		if e.IsDir() || !strings.HasPrefix(n, segmentPrefix) || !strings.HasSuffix(n, segmentSuffix) {
			continue
		}
		out = append(out, n)
	}
	sort.Strings(out)
	return out, nil
}

func segmentDay(name string) (time.Time, bool) {
	raw := strings.TrimSuffix(strings.TrimPrefix(name, segmentPrefix), segmentSuffix)
	d, err := time.ParseInLocation(segmentLayout, raw, time.UTC)
	if err != nil {
		return time.Time{}, false
	}
	return d, true
}

// appendSegmentsLocked writes each event as one JSON line into its own UTC day segment.
func (s *Store) appendSegmentsLocked(events []domain.TimelineEvent) error {
	byDay := make(map[string][]domain.TimelineEvent)
	for _, ev := range events {
		key := ev.OccurredAt.UTC().Format(segmentLayout)
		byDay[key] = append(byDay[key], ev)
	}
	days := make([]string, 0, len(byDay))
	for d := range byDay {
		days = append(days, d)
	}
	sort.Strings(days)

	for _, d := range days {
		day, _ := time.ParseInLocation(segmentLayout, d, time.UTC)
		f, err := os.OpenFile(s.segmentPath(day), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		w := bufio.NewWriter(f)
		for _, ev := range byDay[d] {
			b, err := json.Marshal(ev)
			if err != nil {
				continue // one unserializable event must not stop the rest
			}
			w.Write(b)
			w.WriteByte('\n')
		}
		flushErr := w.Flush()
		closeErr := f.Close()
		if flushErr != nil {
			return flushErr
		}
		if closeErr != nil {
			return closeErr
		}
	}
	return nil
}

// loadLocked rebuilds the hot set from the segments that overlap the retention window.
// Corrupt lines (a half-written append after a hard kill) are skipped, not fatal.
func (s *Store) loadLocked(now time.Time) error {
	names, err := s.segmentNamesLocked()
	if err != nil {
		return err
	}
	cutoff := now.Add(-s.retention)
	cutoffDay := cutoff.UTC().Truncate(24 * time.Hour)

	s.hot = s.hot[:0]
	var firstErr error
	for _, n := range names {
		day, ok := segmentDay(n)
		if !ok || day.Before(cutoffDay) {
			continue
		}
		f, err := os.Open(filepath.Join(s.dir, n))
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
		for sc.Scan() {
			line := sc.Bytes()
			if len(line) == 0 {
				continue
			}
			var ev domain.TimelineEvent
			if err := json.Unmarshal(line, &ev); err != nil {
				continue
			}
			if ev.OccurredAt.Before(cutoff) {
				continue
			}
			s.hot = append(s.hot, ev)
			if len(s.hot) >= maxEventsPerRead {
				break
			}
		}
		f.Close()
	}
	s.sortHotLocked()
	return firstErr
}

// pruneLocked drops expired events from memory and deletes whole segment files that are entirely expired.
func (s *Store) pruneLocked(now time.Time) {
	s.lastPruneAt = now
	cutoff := now.Add(-s.retention)

	if n := len(s.hot); n > 0 {
		keep := 0
		for keep < n && s.hot[keep].OccurredAt.Before(cutoff) {
			keep++
		}
		if keep > 0 {
			s.hot = append(s.hot[:0], s.hot[keep:]...)
		}
	}
	for k, t := range s.lastSeen {
		if t.Before(cutoff) {
			delete(s.lastSeen, k)
		}
	}
	if s.dir == "" {
		return
	}
	names, err := s.segmentNamesLocked()
	if err != nil {
		return
	}
	// A segment covers one UTC day; it is safe to unlink once its last possible instant is expired.
	for _, n := range names {
		day, ok := segmentDay(n)
		if !ok {
			continue
		}
		if day.Add(24 * time.Hour).Before(cutoff) {
			_ = os.Remove(filepath.Join(s.dir, n))
		}
	}
}

// Prune is the exported hook used by tests and by the engine on a slow timer.
func (s *Store) Prune(now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pruneLocked(now.UTC())
}
