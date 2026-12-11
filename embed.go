// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

// Package gpulens holds the files compiled into the binary, so that an installed gpulens runs from any folder.
package gpulens

import (
	"embed"
	"io/fs"
)

//go:embed web/dist fixtures
var assets embed.FS

// WebUI returns the compiled web console that was built into the binary.
func WebUI() (fs.FS, error) { return fs.Sub(assets, "web/dist") }

// Fixtures returns the simulation scenarios that were built into the binary.
func Fixtures() (fs.FS, error) { return fs.Sub(assets, "fixtures") }
