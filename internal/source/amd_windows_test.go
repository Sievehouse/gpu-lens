// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package source

import (
	"errors"
	"os"
	"testing"
)

func TestAMDSMIIsNotAutoDiscoveredOnWindows(t *testing.T) {
	old := hostOS
	hostOS = "windows"
	defer func() { hostOS = old }()

	if _, err := NewAMDSMISource("", 0, nil).ResolvePath(); !errors.Is(err, ErrAMDSMINotFound) {
		t.Fatalf("auto-discovery on Windows: got %v, want ErrAMDSMINotFound", err)
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if p, err := NewAMDSMISource(self, 0, nil).ResolvePath(); err != nil || p != self {
		t.Fatalf("an explicit path must still work on Windows: %q, %v", p, err)
	}
}
