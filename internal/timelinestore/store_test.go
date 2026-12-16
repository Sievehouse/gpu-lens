// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package timelinestore

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/domain"
)

func ev(at time.Time, code, pod string) domain.TimelineEvent {
	return domain.TimelineEvent{
		Source: domain.TimelineSourceGPU, Severity: domain.SeverityCritical,
		OccurredAt: at, ObservedAt: at, Precision: domain.PrecisionExact,
		Namespace: "ml", Pod: pod, GPUUUID: "GPU-1", Node: "n1", Code: code,
		Summary: code + " on " + pod,
	}
}

// TestDedupSuppressesScrapeLoopFlooding is the core reason the dedup window exists: a standing condition
// is re-reported by every scrape, and without suppression one stuck XID would fill the store.
func TestDedupSuppressesScrapeLoopFlooding(t *testing.T) {
	s := New(Options{DedupWindow: time.Minute})
	base := time.Now().UTC().Add(-10 * time.Minute)

	// The same fact reported by 12 consecutive five-second scrapes.
	for i := 0; i < 12; i++ {
		s.Append(ev(base.Add(time.Duration(i)*5*time.Second), "XID:79", "trainer-0"))
	}
	if got := s.Len(); got != 1 {
		t.Fatalf("12 scrapes of one standing fact should store 1 event, stored %d", got)
	}

	// Past the window it is a new occurrence and must be recorded.
	s.Append(ev(base.Add(90*time.Second), "XID:79", "trainer-0"))
	if got := s.Len(); got != 2 {
		t.Fatalf("a repeat past the dedup window should be stored, have %d", got)
	}
	// A different fact in the same instant is not a duplicate.
	s.Append(ev(base.Add(90*time.Second), "XID:48", "trainer-0"))
	s.Append(ev(base.Add(90*time.Second), "XID:79", "trainer-1"))
	if got := s.Len(); got != 4 {
		t.Fatalf("distinct facts must not be deduplicated, have %d", got)
	}
}

func TestAppendAssignsIDsAndKeepsOrder(t *testing.T) {
	s := New(Options{})
	now := time.Now().UTC()
	s.Append(ev(now.Add(-time.Minute), "XID:13", "a"))
	s.Append(ev(now.Add(-5*time.Minute), "XID:31", "b"))
	got := s.Query(time.Time{}, time.Time{})
	if len(got) != 2 {
		t.Fatalf("want 2 events, got %d", len(got))
	}
	if !got[0].OccurredAt.Before(got[1].OccurredAt) {
		t.Fatal("Query must return events in chronological order")
	}
	for _, e := range got {
		if e.ID == "" {
			t.Fatal("every stored event must get an id")
		}
	}
}

func TestRetentionDropsOldEventsOnAppendAndQuery(t *testing.T) {
	s := New(Options{Retention: time.Hour})
	now := time.Now().UTC()
	s.Append(ev(now.Add(-2*time.Hour), "XID:79", "old"))
	if s.Len() != 0 {
		t.Fatal("an event older than the retention window must not be stored")
	}
	s.Append(ev(now.Add(-30*time.Minute), "XID:79", "recent"))
	if s.Len() != 1 {
		t.Fatalf("a recent event must be stored, have %d", s.Len())
	}
}

// TestSegmentsSurviveRestartAndPruneByWholeFile covers the durability design: events are written to
// per-day segment files, reloaded on restart, and expired by unlinking whole files.
func TestSegmentsSurviveRestartAndPruneByWholeFile(t *testing.T) {
	dir := t.TempDir()
	now := time.Now().UTC()

	s := New(Options{Dir: dir, Retention: 72 * time.Hour})
	s.Append(ev(now.Add(-time.Hour), "XID:79", "a"))
	s.Append(ev(now.Add(-26*time.Hour), "XID:48", "b"))
	if s.Len() != 2 {
		t.Fatalf("want 2 events before restart, got %d", s.Len())
	}

	// A fresh store over the same directory must see both, which is the whole point of the segments.
	reopened := New(Options{Dir: dir, Retention: 72 * time.Hour})
	if got := reopened.Len(); got != 2 {
		t.Fatalf("events must survive a restart, got %d", got)
	}

	// Narrowing retention expires the older one and removes its segment file.
	reopened.SetRetention(2 * time.Hour)
	if got := reopened.Len(); got != 1 {
		t.Fatalf("narrowing retention must expire the older event, have %d", got)
	}
	reopened.Prune(now.Add(72 * time.Hour)) // far future: everything is expired
	names, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if filepath.Ext(n.Name()) == ".jsonl" {
			t.Fatalf("fully expired segments must be unlinked, found %s", n.Name())
		}
	}
}

func TestCorruptSegmentLineIsSkippedNotFatal(t *testing.T) {
	dir := t.TempDir()
	now := time.Now().UTC()
	s := New(Options{Dir: dir, Retention: 48 * time.Hour})
	s.Append(ev(now.Add(-time.Minute), "XID:79", "a"))

	// Simulate a half-written append after a hard kill.
	seg := filepath.Join(dir, segmentPrefix+now.Format(segmentLayout)+segmentSuffix)
	f, err := os.OpenFile(seg, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	f.WriteString("{\"id\":\"truncated\",\"occ\n")
	f.Close()

	reopened := New(Options{Dir: dir, Retention: 48 * time.Hour})
	if got := reopened.Len(); got != 1 {
		t.Fatalf("a corrupt line must be skipped, leaving the good event: got %d", got)
	}
	if st := reopened.Stats(); st.LastError != "" {
		t.Fatalf("a corrupt line must not be reported as a store error: %q", st.LastError)
	}
}

func TestGapsMergeAndReportOverlap(t *testing.T) {
	s := New(Options{})
	base := time.Now().UTC().Add(-time.Hour)
	s.RecordGap(Gap{From: base, To: base.Add(5 * time.Minute), Source: "kubernetes", Reason: "unreachable"})
	s.RecordGap(Gap{From: base.Add(5 * time.Minute), To: base.Add(9 * time.Minute), Source: "kubernetes", Reason: "unreachable"})
	s.RecordGap(Gap{From: base.Add(time.Hour), To: base.Add(time.Hour + time.Minute), Source: "dcgm_exporter", Reason: "scrape failed"})

	all := s.GapsOverlapping(base.Add(-time.Hour), base.Add(2*time.Hour))
	if len(all) != 2 {
		t.Fatalf("adjacent gaps from one source should merge into one: got %d", len(all))
	}
	none := s.GapsOverlapping(base.Add(20*time.Minute), base.Add(30*time.Minute))
	if len(none) != 0 {
		t.Fatalf("a window clear of every gap should report none, got %d", len(none))
	}
	if d := all[0].Describe(); d == "" {
		t.Fatal("a gap must describe itself for the console")
	}
}
