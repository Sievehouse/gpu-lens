// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

// Package license verifies GPU Lens Pro licence keys entirely offline.
//
// Design constraints, in order of importance:
//
//  1. No phone-home. Verification is an Ed25519 signature check against a public key compiled into the
//     binary. GPU Lens never contacts a licence server, and there is nothing to contact.
//  2. Never fatal. A missing, malformed, tampered or expired key leaves the instance running in Free
//     mode with a plain-language reason. A licence problem must never take an operator's console down in
//     the middle of an incident — that would be the worst possible moment.
//  3. Honest about what this is. GPU Lens is Apache-2.0; the verification code ships in the source tree
//     the customer compiles. This is a licence, not a copy-protection scheme: it records what an
//     organization has paid for so the product can respect it. It is not, and cannot be, tamper-proof.
//
// Key format: "gpulens-<base64url(payload JSON)>.<base64url(ed25519 signature)>".
// The payload is signed verbatim, so re-encoding it cannot change what was signed.
package license

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
)

// Tier is the entitlement level.
type Tier string

const (
	TierFree       Tier = "free"
	TierPro        Tier = "pro"
	TierEnterprise Tier = "enterprise"
)

// Feature names an individually gated capability.
type Feature string

const (
	// FeatureExtendedRetention raises crash-timeline retention above the Free 24 hours.
	FeatureExtendedRetention Feature = "extended_retention"
	// FeatureMultiCluster allows more than one fleet peer.
	FeatureMultiCluster Feature = "multi_cluster"
	// FeaturePostmortemExport enables the redacted Markdown/JSON incident export.
	FeaturePostmortemExport Feature = "postmortem_export"
	// FeatureWeeklyDigest enables the weekly waste and crash digest.
	FeatureWeeklyDigest Feature = "weekly_digest"
	// FeatureSSO enables the OIDC/SSO configuration hooks.
	FeatureSSO Feature = "sso"
)

// AllFeatures lists every gated feature, in display order.
var AllFeatures = []Feature{
	FeatureExtendedRetention, FeatureMultiCluster, FeaturePostmortemExport, FeatureWeeklyDigest, FeatureSSO,
}

// FeatureLabel is the operator-facing name of a feature.
func FeatureLabel(f Feature) string {
	switch f {
	case FeatureExtendedRetention:
		return "Extended crash-timeline retention"
	case FeatureMultiCluster:
		return "Multi-cluster fleet"
	case FeaturePostmortemExport:
		return "Postmortem export"
	case FeatureWeeklyDigest:
		return "Weekly waste & crash digest"
	case FeatureSSO:
		return "OIDC / SSO"
	default:
		return string(f)
	}
}

const keyPrefix = "gpulens-"

// Payload is the signed content of a licence key.
type Payload struct {
	Tier          Tier      `json:"tier"`
	Org           string    `json:"org"`
	MaxNodes      int       `json:"max_nodes"`
	MaxClusters   int       `json:"max_clusters"`
	RetentionDays int       `json:"retention_days"`
	IssuedAt      time.Time `json:"issued_at"`
	ExpiresAt     time.Time `json:"expires_at"`
	// LicenseID is an opaque identifier for support conversations. Not a tracking token: it never leaves
	// the instance.
	LicenseID string `json:"license_id,omitempty"`
}

// Status is the resolved entitlement of this instance, safe to serve over the API.
type Status struct {
	Tier      Tier   `json:"tier"`
	Org       string `json:"org,omitempty"`
	LicenseID string `json:"license_id,omitempty"`
	Valid     bool   `json:"valid"`
	Reason    string `json:"reason"`
	Source    string `json:"source"` // "none", "env", "config", "file"
	// IssuedAt and ExpiresAt are pointers so that "no expiry" serializes as null rather than as Go's
	// zero time, which a console would otherwise render as a real date in the year 1.
	IssuedAt      *time.Time `json:"issued_at,omitempty"`
	ExpiresAt     *time.Time `json:"expires_at,omitempty"`
	DaysRemaining *int       `json:"days_remaining,omitempty"`
	Expired       bool       `json:"expired"`

	MaxNodes      int `json:"max_nodes"`
	MaxClusters   int `json:"max_clusters"`
	RetentionDays int `json:"retention_days"`

	// Features maps each gated feature to whether this instance may use it.
	Features map[Feature]bool `json:"features"`
	// FeatureLabels gives the console display names without hardcoding them in the UI.
	FeatureLabels map[Feature]string `json:"feature_labels"`

	// NodesObserved is how many GPU nodes this instance currently sees; OverLimit is set when that
	// exceeds MaxNodes. Over-limit is reported, never enforced by degrading monitoring: taking away an
	// operator's visibility because of a billing question would be indefensible.
	NodesObserved int  `json:"nodes_observed"`
	OverNodeLimit bool `json:"over_node_limit"`

	// UpgradeHint tells the operator exactly how to apply a key. No popups, no links to click.
	UpgradeHint string `json:"upgrade_hint"`
}

// Has reports whether a feature is enabled.
func (s Status) Has(f Feature) bool { return s.Features[f] }

// freeStatus is the baseline every instance falls back to.
func freeStatus(source, reason string) Status {
	s := Status{
		Tier: TierFree, Valid: false, Reason: reason, Source: source,
		MaxNodes: 0, MaxClusters: 1, RetentionDays: 1,
		Features:      map[Feature]bool{},
		FeatureLabels: map[Feature]string{},
		UpgradeHint: "Set GPULENS_LICENSE_KEY (environment variable) or license.key in the config file, " +
			"then restart GPU Lens. The key is verified offline; GPU Lens never contacts a licence server.",
	}
	for _, f := range AllFeatures {
		s.Features[f] = false
		s.FeatureLabels[f] = FeatureLabel(f)
	}
	return s
}

// Free returns the unlicensed entitlement.
func Free() Status { return freeStatus("none", "No licence key is set: running in Free mode.") }

// Verifier checks keys against a public key.
type Verifier struct {
	pub ed25519.PublicKey
}

// NewVerifier builds a verifier from a base64url-encoded Ed25519 public key.
func NewVerifier(encodedPub string) (*Verifier, error) {
	raw, err := decode(strings.TrimSpace(encodedPub))
	if err != nil {
		return nil, fmt.Errorf("license: public key is not valid base64url: %w", err)
	}
	if len(raw) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("license: public key must be %d bytes, got %d", ed25519.PublicKeySize, len(raw))
	}
	return &Verifier{pub: ed25519.PublicKey(raw)}, nil
}

// ErrNoKey is returned when there is nothing to verify.
var ErrNoKey = errors.New("license: no key supplied")

// Verify checks a key and returns its payload. The caller turns that into a Status with Resolve.
func (v *Verifier) Verify(key string) (Payload, error) {
	key = strings.TrimSpace(key)
	if key == "" {
		return Payload{}, ErrNoKey
	}
	if !strings.HasPrefix(key, keyPrefix) {
		return Payload{}, errors.New("license: key does not start with " + keyPrefix)
	}
	body := strings.TrimPrefix(key, keyPrefix)
	parts := strings.Split(body, ".")
	if len(parts) != 2 {
		return Payload{}, errors.New("license: key must have exactly one '.' separating payload and signature")
	}
	payloadRaw, err := decode(parts[0])
	if err != nil {
		return Payload{}, errors.New("license: payload is not valid base64url")
	}
	sig, err := decode(parts[1])
	if err != nil {
		return Payload{}, errors.New("license: signature is not valid base64url")
	}
	if len(sig) != ed25519.SignatureSize {
		return Payload{}, errors.New("license: signature has the wrong length")
	}
	if v == nil || len(v.pub) != ed25519.PublicKeySize {
		return Payload{}, errors.New("license: this build has no licence public key compiled in")
	}
	if !ed25519.Verify(v.pub, payloadRaw, sig) {
		return Payload{}, errors.New("license: signature does not match this build's licence public key")
	}
	var p Payload
	if err := json.Unmarshal(payloadRaw, &p); err != nil {
		return Payload{}, errors.New("license: payload is not valid JSON")
	}
	if p.Tier != TierPro && p.Tier != TierEnterprise && p.Tier != TierFree {
		return Payload{}, fmt.Errorf("license: unknown tier %q", p.Tier)
	}
	return p, nil
}

// Resolve turns a verified payload into the entitlement this instance will act on.
func Resolve(p Payload, source string, now time.Time) Status {
	s := freeStatus(source, "")
	s.Tier = p.Tier
	s.Org = p.Org
	s.LicenseID = p.LicenseID
	s.IssuedAt = timePtr(p.IssuedAt)
	s.ExpiresAt = timePtr(p.ExpiresAt)
	s.MaxNodes = p.MaxNodes
	s.MaxClusters = p.MaxClusters
	if s.MaxClusters < 1 {
		s.MaxClusters = 1
	}
	s.RetentionDays = p.RetentionDays
	if s.RetentionDays < 1 {
		s.RetentionDays = 1
	}

	if !p.ExpiresAt.IsZero() && now.After(p.ExpiresAt) {
		// Expired: drop to Free entitlements but keep the organization name visible, so the console can
		// say "your licence expired on <date>" instead of pretending no licence was ever installed.
		exp := freeStatus(source, fmt.Sprintf(
			"The licence for %s expired on %s. GPU Lens is running in Free mode; collection and all six rules are unaffected.",
			orgOrUnknown(p.Org), p.ExpiresAt.UTC().Format("2 January 2006")))
		exp.Org, exp.LicenseID = p.Org, p.LicenseID
		exp.IssuedAt, exp.ExpiresAt = timePtr(p.IssuedAt), timePtr(p.ExpiresAt)
		exp.Expired = true
		return exp
	}
	if !p.ExpiresAt.IsZero() {
		d := int(p.ExpiresAt.Sub(now).Hours() / 24)
		s.DaysRemaining = &d
	}

	s.Valid = p.Tier == TierPro || p.Tier == TierEnterprise
	if !s.Valid {
		s.Reason = "The licence key is valid and signed, but it grants the Free tier."
		return s
	}
	for _, f := range AllFeatures {
		s.Features[f] = true
	}
	// SSO is Enterprise-only: it is a real authentication subsystem, not a Pro checkbox.
	if p.Tier == TierPro {
		s.Features[FeatureSSO] = false
	}
	s.Reason = fmt.Sprintf("Licensed to %s (%s tier).", orgOrUnknown(p.Org), p.Tier)
	s.UpgradeHint = ""
	return s
}

// Load resolves the entitlement from the first key it finds: the environment, then the configured value,
// then a file. It never returns an error: a problem becomes a Free status with a readable reason.
func Load(v *Verifier, configKey, keyFile string, getenv func(string) string, now time.Time) Status {
	if getenv == nil {
		getenv = os.Getenv
	}
	candidates := []struct{ source, key string }{
		{"env", strings.TrimSpace(getenv("GPULENS_LICENSE_KEY"))},
		{"config", strings.TrimSpace(configKey)},
	}
	if f := strings.TrimSpace(keyFile); f != "" {
		if b, err := os.ReadFile(f); err == nil {
			candidates = append(candidates, struct{ source, key string }{"file", strings.TrimSpace(string(b))})
		} else {
			return freeStatus("file", fmt.Sprintf(
				"The licence key file %s could not be read (%s). GPU Lens is running in Free mode.", f, err))
		}
	}
	for _, c := range candidates {
		if c.key == "" {
			continue
		}
		p, err := v.Verify(c.key)
		if err != nil {
			return freeStatus(c.source, fmt.Sprintf(
				"The licence key from %s was rejected: %s. GPU Lens is running in Free mode; "+
					"collection and all six rules are unaffected.", c.source, strings.TrimPrefix(err.Error(), "license: ")))
		}
		return Resolve(p, c.source, now)
	}
	return Free()
}

// RetentionCap returns the crash-timeline retention this entitlement allows.
func (s Status) RetentionCap() time.Duration {
	if !s.Has(FeatureExtendedRetention) {
		return 24 * time.Hour
	}
	d := time.Duration(s.RetentionDays) * 24 * time.Hour
	if d < 24*time.Hour {
		return 24 * time.Hour
	}
	if max := 90 * 24 * time.Hour; d > max {
		return max
	}
	return d
}

// ClusterCap returns how many fleet members (including the local instance) are allowed.
func (s Status) ClusterCap() int {
	if !s.Has(FeatureMultiCluster) {
		return 1
	}
	if s.MaxClusters < 1 {
		return 1
	}
	return s.MaxClusters
}

// timePtr returns nil for Go's zero time, so an absent timestamp is absent in JSON rather than 0001-01-01.
func timePtr(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	u := t.UTC()
	return &u
}

func orgOrUnknown(s string) string {
	if strings.TrimSpace(s) == "" {
		return "an unnamed organization"
	}
	return s
}

func decode(s string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(strings.TrimRight(s, "="))
}

// Encode renders a payload and signature as a licence key. Used by cmd/licensegen and by tests.
func Encode(payload []byte, sig []byte) string {
	return keyPrefix + base64.RawURLEncoding.EncodeToString(payload) + "." +
		base64.RawURLEncoding.EncodeToString(sig)
}

// Sign produces a licence key for a payload with a private key. Only the key-minting tool uses this.
func Sign(priv ed25519.PrivateKey, p Payload) (string, error) {
	raw, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	return Encode(raw, ed25519.Sign(priv, raw)), nil
}
