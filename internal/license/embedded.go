// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package license

import "os"

// PublicKeyBase64 is the Ed25519 public key licence keys are verified against, base64url-encoded.
//
// Release builds set it at link time:
//
//	go build -ldflags "-X github.com/Sievehouse/gpu-lens/internal/license.PublicKeyBase64=<key>"
//
// It is empty in a plain `go build` from a clone, which is deliberate: an unofficial build verifies
// nothing and runs Free. That is the honest outcome — a build nobody signed should not be able to mint
// its own entitlements by accident.
//
// GPULENS_LICENSE_PUBLIC_KEY overrides it, so an organization running its own internal distribution can
// issue keys against its own keypair without patching the source.
var PublicKeyBase64 = ""

// DefaultVerifier builds the verifier for this binary. It returns a verifier that fails every key (rather
// than nil) when no public key is configured, so callers never need a nil check.
func DefaultVerifier() *Verifier {
	key := PublicKeyBase64
	if env := os.Getenv("GPULENS_LICENSE_PUBLIC_KEY"); env != "" {
		key = env
	}
	if v, err := NewVerifier(key); err == nil {
		return v
	}
	return &Verifier{}
}
