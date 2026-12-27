// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

// Command licensegen mints GPU Lens licence keypairs and keys for local development and for whoever
// issues real keys.
//
//	# make a keypair; the public half is compiled into the binary, the private half never leaves you
//	go run ./cmd/licensegen -keygen
//
//	# mint a key
//	go run ./cmd/licensegen -private <base64url-private-key> \
//	    -org "Acme ML Infra" -tier pro -nodes 16 -clusters 4 -retention 90 -days 365
//
//	# run a binary that trusts your keypair
//	GPULENS_LICENSE_PUBLIC_KEY=<pub> GPULENS_LICENSE_KEY=<key> ./bin/gpulens
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/license"
)

func main() {
	var (
		keygen    = flag.Bool("keygen", false, "Generate a new Ed25519 keypair and exit")
		privB64   = flag.String("private", "", "Base64url Ed25519 private key used to sign (or $GPULENS_LICENSE_PRIVATE_KEY)")
		org       = flag.String("org", "", "Organization the licence is issued to")
		tier      = flag.String("tier", "pro", "Tier: free, pro or enterprise")
		nodes     = flag.Int("nodes", 16, "Maximum GPU nodes (0 means unlimited)")
		clusters  = flag.Int("clusters", 4, "Maximum clusters in the fleet view")
		retention = flag.Int("retention", 90, "Crash-timeline retention in days (max 90)")
		days      = flag.Int("days", 365, "Days until the licence expires (0 means never)")
		licenseID = flag.String("id", "", "Opaque licence id for support (optional)")
		verify    = flag.String("verify", "", "Verify an existing key instead of minting one")
		pubB64    = flag.String("public", "", "Base64url public key to verify against (with -verify)")
	)
	flag.Parse()

	switch {
	case *keygen:
		doKeygen()
	case *verify != "":
		doVerify(*verify, *pubB64)
	default:
		doSign(*privB64, *org, *tier, *nodes, *clusters, *retention, *days, *licenseID)
	}
}

func doKeygen() {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		fail("could not generate a keypair: %v", err)
	}
	enc := base64.RawURLEncoding.EncodeToString
	fmt.Println("Ed25519 licence keypair")
	fmt.Println()
	fmt.Printf("  public  : %s\n", enc(pub))
	fmt.Printf("  private : %s\n", enc(priv))
	fmt.Println()
	fmt.Println("Compile the public key into release builds:")
	fmt.Printf("  go build -ldflags \"-X github.com/Sievehouse/gpu-lens/internal/license.PublicKeyBase64=%s\" ./cmd/gpulens\n", enc(pub))
	fmt.Println()
	fmt.Println("Keep the private key offline. Anyone holding it can mint keys for this build.")
}

func doSign(privB64, org, tier string, nodes, clusters, retention, days int, id string) {
	if privB64 == "" {
		privB64 = os.Getenv("GPULENS_LICENSE_PRIVATE_KEY")
	}
	if strings.TrimSpace(privB64) == "" {
		fail("no private key: pass -private or set GPULENS_LICENSE_PRIVATE_KEY (run -keygen first)")
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(strings.TrimSpace(privB64), "="))
	if err != nil {
		fail("the private key is not valid base64url: %v", err)
	}
	if len(raw) != ed25519.PrivateKeySize {
		fail("the private key must be %d bytes, got %d", ed25519.PrivateKeySize, len(raw))
	}
	if retention > 90 {
		fail("retention must not exceed 90 days")
	}
	now := time.Now().UTC().Truncate(time.Second)
	p := license.Payload{
		Tier: license.Tier(tier), Org: org, MaxNodes: nodes, MaxClusters: clusters,
		RetentionDays: retention, IssuedAt: now, LicenseID: id,
	}
	if days > 0 {
		p.ExpiresAt = now.AddDate(0, 0, days)
	}
	key, err := license.Sign(ed25519.PrivateKey(raw), p)
	if err != nil {
		fail("could not sign: %v", err)
	}
	fmt.Println(key)
}

func doVerify(key, pubB64 string) {
	if pubB64 == "" {
		pubB64 = os.Getenv("GPULENS_LICENSE_PUBLIC_KEY")
	}
	v, err := license.NewVerifier(pubB64)
	if err != nil {
		fail("%v", err)
	}
	p, err := v.Verify(key)
	if err != nil {
		fail("%v", err)
	}
	st := license.Resolve(p, "cli", time.Now().UTC())
	fmt.Printf("valid      : %t\n", st.Valid)
	fmt.Printf("tier       : %s\n", st.Tier)
	fmt.Printf("org        : %s\n", st.Org)
	fmt.Printf("max nodes  : %d\n", st.MaxNodes)
	fmt.Printf("max cluster: %d\n", st.MaxClusters)
	fmt.Printf("retention  : %d days\n", st.RetentionDays)
	if st.ExpiresAt != nil {
		fmt.Printf("expires    : %s\n", st.ExpiresAt.Format(time.RFC3339))
	}
	fmt.Printf("reason     : %s\n", st.Reason)
}

func fail(format string, args ...interface{}) {
	fmt.Fprintf(os.Stderr, "licensegen: "+format+"\n", args...)
	os.Exit(1)
}
