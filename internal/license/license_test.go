// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

package license

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func newPair(t *testing.T) (*Verifier, ed25519.PrivateKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	v, err := NewVerifier(base64.RawURLEncoding.EncodeToString(pub))
	if err != nil {
		t.Fatal(err)
	}
	return v, priv
}

func proPayload(now time.Time) Payload {
	return Payload{
		Tier: TierPro, Org: "Acme ML Infra", MaxNodes: 16, MaxClusters: 4,
		RetentionDays: 90, IssuedAt: now, ExpiresAt: now.AddDate(0, 0, 365), LicenseID: "lic-1",
	}
}

// A licence with no expiry must serialize as null, not as Go's zero time: a console rendering
// "0001-01-01" as an expiry date would be worse than showing nothing.
func TestPerpetualLicenceHasNoExpiryTimestamp(t *testing.T) {
	now := time.Now().UTC()
	p := proPayload(now)
	p.ExpiresAt = time.Time{}
	st := Resolve(p, "env", now)
	if st.ExpiresAt != nil {
		t.Errorf("a perpetual licence must have no expiry timestamp, got %v", st.ExpiresAt)
	}
	if st.DaysRemaining != nil {
		t.Error("a perpetual licence has no day countdown")
	}
	if !st.Valid {
		t.Error("a perpetual licence is still valid")
	}
}

func TestFreeStatusHasNoTimestamps(t *testing.T) {
	st := Free()
	if st.ExpiresAt != nil || st.IssuedAt != nil {
		t.Errorf("an unlicensed instance must report no licence dates at all: %+v", st)
	}
}

func TestValidProKeyGrantsFeatures(t *testing.T) {
	v, priv := newPair(t)
	now := time.Now().UTC()
	key, err := Sign(priv, proPayload(now))
	if err != nil {
		t.Fatal(err)
	}
	p, err := v.Verify(key)
	if err != nil {
		t.Fatalf("a freshly signed key must verify: %v", err)
	}
	st := Resolve(p, "env", now)
	if !st.Valid || st.Tier != TierPro || st.Org != "Acme ML Infra" {
		t.Fatalf("unexpected status: %+v", st)
	}
	for _, f := range []Feature{FeatureExtendedRetention, FeatureMultiCluster, FeaturePostmortemExport, FeatureWeeklyDigest} {
		if !st.Has(f) {
			t.Errorf("Pro must grant %s", f)
		}
	}
	// SSO is Enterprise-only: it is a real authentication subsystem, not a Pro checkbox.
	if st.Has(FeatureSSO) {
		t.Error("Pro must not grant SSO")
	}
	if got := st.RetentionCap(); got != 90*24*time.Hour {
		t.Errorf("retention cap = %v, want 90 days", got)
	}
	if got := st.ClusterCap(); got != 4 {
		t.Errorf("cluster cap = %d, want 4", got)
	}
}

func TestEnterpriseGrantsSSO(t *testing.T) {
	v, priv := newPair(t)
	now := time.Now().UTC()
	p := proPayload(now)
	p.Tier = TierEnterprise
	key, _ := Sign(priv, p)
	got, err := v.Verify(key)
	if err != nil {
		t.Fatal(err)
	}
	if !Resolve(got, "env", now).Has(FeatureSSO) {
		t.Error("Enterprise must grant SSO")
	}
}

// TestExpiredKeyFallsBackToFreeWithoutLosingContext: an expired licence must degrade to Free and still
// name the organization and the expiry date, so the console can say what happened instead of pretending
// no licence was ever installed.
func TestExpiredKeyFallsBackToFree(t *testing.T) {
	now := time.Now().UTC()
	p := proPayload(now.AddDate(0, 0, -400))
	p.ExpiresAt = now.AddDate(0, 0, -35)
	st := Resolve(p, "env", now)

	if st.Valid || st.Tier != TierFree || !st.Expired {
		t.Fatalf("an expired key must resolve to an expired Free status: %+v", st)
	}
	if st.Org != "Acme ML Infra" {
		t.Error("the organization must survive expiry so the console can explain itself")
	}
	if st.Has(FeatureExtendedRetention) || st.Has(FeaturePostmortemExport) {
		t.Error("an expired licence must grant nothing")
	}
	if st.RetentionCap() != 24*time.Hour || st.ClusterCap() != 1 {
		t.Error("an expired licence must fall back to the Free limits")
	}
	if st.ExpiresAt == nil {
		t.Error("an expired licence must still report when it expired")
	}
	if !strings.Contains(st.Reason, "expired") {
		t.Errorf("the reason must say the licence expired, got %q", st.Reason)
	}
}

// TestTamperedPayloadIsRejected is the whole point of signing: editing the entitlement must invalidate it.
func TestTamperedPayloadIsRejected(t *testing.T) {
	v, priv := newPair(t)
	now := time.Now().UTC()
	key, _ := Sign(priv, proPayload(now))

	body := strings.TrimPrefix(key, "gpulens-")
	parts := strings.Split(body, ".")
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		t.Fatal(err)
	}
	var p Payload
	if err := json.Unmarshal(raw, &p); err != nil {
		t.Fatal(err)
	}
	p.MaxNodes = 100000 // "upgrade" ourselves
	edited, _ := json.Marshal(p)
	tampered := "gpulens-" + base64.RawURLEncoding.EncodeToString(edited) + "." + parts[1]

	if _, err := v.Verify(tampered); err == nil {
		t.Fatal("an edited payload must fail signature verification")
	}
}

func TestWrongKeyIsRejected(t *testing.T) {
	_, priv := newPair(t)
	other, _ := newPair(t)
	key, _ := Sign(priv, proPayload(time.Now().UTC()))
	if _, err := other.Verify(key); err == nil {
		t.Fatal("a key signed by a different issuer must be rejected")
	}
}

func TestMalformedKeysNeverPanicAndAlwaysExplain(t *testing.T) {
	v, _ := newPair(t)
	for _, bad := range []string{
		"", "nonsense", "gpulens-", "gpulens-notbase64.notbase64",
		"gpulens-" + base64.RawURLEncoding.EncodeToString([]byte("{}")),
		"gpulens-" + base64.RawURLEncoding.EncodeToString([]byte("not json")) + ".AAAA",
		strings.Repeat("gpulens-x.y", 50),
	} {
		if _, err := v.Verify(bad); err == nil {
			t.Errorf("key %q should have been rejected", bad)
		}
	}
}

// TestLoadNeverFailsHard: a licence problem must never stop GPU Lens. Losing the console over a billing
// question in the middle of an incident would be indefensible.
func TestLoadNeverFailsHard(t *testing.T) {
	v, priv := newPair(t)
	now := time.Now().UTC()

	none := Load(v, "", "", func(string) string { return "" }, now)
	if none.Valid || none.Tier != TierFree || none.UpgradeHint == "" {
		t.Fatalf("with no key at all: %+v", none)
	}

	junk := Load(v, "gpulens-garbage.garbage", "", func(string) string { return "" }, now)
	if junk.Valid || junk.Tier != TierFree {
		t.Fatalf("a junk key must resolve to Free, got %+v", junk)
	}
	if !strings.Contains(junk.Reason, "Free mode") {
		t.Errorf("the reason must tell the operator what happened, got %q", junk.Reason)
	}

	// The environment wins over the config value.
	good, _ := Sign(priv, proPayload(now))
	st := Load(v, "gpulens-garbage.garbage", "", func(k string) string {
		if k == "GPULENS_LICENSE_KEY" {
			return good
		}
		return ""
	}, now)
	if !st.Valid || st.Source != "env" {
		t.Fatalf("the environment key must win: %+v", st)
	}

	missingFile := Load(v, "", "/nonexistent/gpulens.key", func(string) string { return "" }, now)
	if missingFile.Valid || !strings.Contains(missingFile.Reason, "could not be read") {
		t.Fatalf("an unreadable key file must degrade to Free with a reason: %+v", missingFile)
	}
}

// TestBuildWithoutPublicKeyVerifiesNothing: an unofficial build must not be able to mint entitlements.
func TestBuildWithoutPublicKeyVerifiesNothing(t *testing.T) {
	_, priv := newPair(t)
	key, _ := Sign(priv, proPayload(time.Now().UTC()))
	empty := &Verifier{}
	if _, err := empty.Verify(key); err == nil {
		t.Fatal("a build with no compiled-in public key must verify nothing")
	}
}

func TestRetentionCapClampsToNinetyDays(t *testing.T) {
	now := time.Now().UTC()
	p := proPayload(now)
	p.RetentionDays = 3650
	st := Resolve(p, "env", now)
	if got := st.RetentionCap(); got != 90*24*time.Hour {
		t.Errorf("retention must clamp at 90 days, got %v", got)
	}
}
