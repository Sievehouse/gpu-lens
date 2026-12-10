// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package live

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Sievehouse/gpu-lens/internal/config"
)

// brokenAMDSMIOnPath puts an amd-smi that always fails first on PATH, so that it is auto-discovered.
func brokenAMDSMIOnPath(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "amd-smi"), []byte("#!/bin/sh\necho 'driver not initialized' >&2\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func TestStrayAMDSMIIsNotABlindSpotOnNvidiaMachine(t *testing.T) {
	nvidia := fakeSMIPath(t)
	brokenAMDSMIOnPath(t)
	e := newTestEngine(t, func(c *config.LiveConfig) {
		c.NvidiaSMIEnabled = true
		c.NvidiaSMIPath = nvidia
		c.AMDSMIEnabled = true
	})
	e.testStart()
	e.cycle()
	e.cycle()
	st := e.state()
	for _, inc := range st.Overview.ActiveIncidents {
		for _, r := range inc.AffectedResources {
			if r == "source/"+SourceAMDSMI {
				t.Fatalf("a stray amd-smi must not raise an incident: %s", inc.Title)
			}
		}
	}
	for _, g := range st.Preflight.Groups {
		if g.ID != "amd" {
			continue
		}
		for _, c := range g.Checks {
			if c.Status == CheckFail {
				t.Fatalf("a stray amd-smi must not fail a check: %+v", c)
			}
		}
	}
}

func TestBrokenAMDSMIIsStillReportedWithoutNvidia(t *testing.T) {
	fakeSMIPath(t) // skips on Windows
	brokenAMDSMIOnPath(t)
	e := newTestEngine(t, func(c *config.LiveConfig) { c.AMDSMIEnabled = true })
	e.testStart()
	e.cycle()
	for _, inc := range e.state().Overview.ActiveIncidents {
		for _, r := range inc.AffectedResources {
			if r == "source/"+SourceAMDSMI {
				return
			}
		}
	}
	t.Fatal("a broken amd-smi on a machine without NVIDIA must still raise a blind-spot incident")
}
