<!-- SPDX-License-Identifier: Apache-2.0 -->
# Licensing

GPU Lens is Apache-2.0. Everything that reads your infrastructure, every one of the six diagnostic
rules, the capacity calculator, the live console, alerting and the 24-hour crash timeline are free and
always will be.

A licence key unlocks a small set of features that cost real engineering and real disk to run.

## What it is, and what it is not

Verification is an **offline Ed25519 signature check** against a public key compiled into the binary.
GPU Lens never contacts a licence server. There is nothing to contact, no telemetry, no activation, no
usage reporting, and no network call of any kind in the licence path.

It is also not copy protection, and this project will not pretend otherwise. The verification code ships
in the source tree you compile. If you want to run the licensed features without paying, you can delete
ten lines and rebuild. The licence exists so that organizations that *do* pay get a record of what they
bought and a product that respects it.

**A licence problem never stops GPU Lens.** A missing, malformed, tampered or expired key leaves the
instance running in Free mode with a plain-language reason in the console and the startup log. Losing
your console over a billing question in the middle of an incident would be indefensible.

## What is gated

| Feature | Free | Pro | Enterprise |
| :-- | :--: | :--: | :--: |
| All six deterministic rules, capacity, live console | ✓ | ✓ | ✓ |
| Crash timeline | 24h | up to 90d | up to 90d |
| Alerts (Slack, signed webhook) | ✓ | ✓ | ✓ |
| Postmortem export (Markdown / JSON) | — | ✓ | ✓ |
| Multi-cluster fleet (more than one cluster) | — | ✓ | ✓ |
| Weekly waste & crash digest | — | ✓ | ✓ |
| OIDC / SSO configuration hooks | — | — | ✓ |

Two things are deliberately **not** gated:

- **The GPU rate card.** Cost estimates are useless until an operator configures real rates, so gating
  the rate card would guarantee nobody ever sees the feature work.
- **The node count.** An instance over its licensed node count is *reported*, never degraded. Taking
  away monitoring because of a billing question is not something this project will do.

## Applying a key

```bash
# environment variable (wins over everything else)
GPULENS_LICENSE_KEY=gpulens-… ./gpulens

# a file, for a Kubernetes Secret mount
./gpulens -license-key-file /etc/gpulens/license.key

# or license_key / license_key_file in the config file
```

Check what the instance resolved:

```bash
curl -s localhost:8080/api/v1/live/license | jq
```

The key itself is never returned by the API and is redacted from any config dump.

## Issuing your own keys

Useful for development, and for an organization running an internal distribution against its own keypair.

```bash
# 1. make a keypair
go run ./cmd/licensegen -keygen

# 2. compile the public half into your builds
go build -ldflags "-X github.com/Sievehouse/gpu-lens/internal/license.PublicKeyBase64=<public>" ./cmd/gpulens

# 3. mint a key
go run ./cmd/licensegen -private <private> \
  -org "Acme ML Infra" -tier pro -nodes 16 -clusters 4 -retention 90 -days 365

# 4. inspect one
go run ./cmd/licensegen -verify <key> -public <public>
```

`GPULENS_LICENSE_PUBLIC_KEY` overrides the compiled-in key at runtime, so you can test without rebuilding.

A build with **no** public key compiled in verifies nothing and always runs Free. That is deliberate: an
unofficial build should not be able to mint its own entitlements by accident.

## Payload

```json
{
  "tier": "pro",
  "org": "Acme ML Infra",
  "max_nodes": 16,
  "max_clusters": 4,
  "retention_days": 90,
  "issued_at": "2026-12-16T00:00:00Z",
  "expires_at": "2027-12-16T00:00:00Z",
  "license_id": "lic-0001"
}
```

The key is `gpulens-<base64url(payload)>.<base64url(signature)>`. The payload bytes are signed verbatim,
so re-encoding cannot change what was signed. `retention_days` is clamped to 90.

## On expiry

The instance drops to Free entitlements but keeps showing the organization name and the expiry date, so
the console can say *"your licence expired on 14 March"* rather than pretending no licence was ever
installed. Collection, the rules, the live console and the 24-hour timeline carry on untouched. Events
already on disk beyond 24 hours are pruned at the next cycle.
