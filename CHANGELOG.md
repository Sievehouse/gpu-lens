# Changelog

All notable changes to GPU Lens are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

The **GPU Crash Timeline** release: GPU Lens shifts from a general monitoring console to answering one
question well — *a GPU workload just died; what happened, in one timeline?*

### Changed

#### Console layout
- **One app shell for Go Live and the demo** (`web/src/shell.tsx`): a slim top bar (cluster or scenario,
  live status, one open-incident button, plan badge, Re-check, and a ⋯ menu for pause/resume, JSON export,
  theme and demo) and a sidebar grouped into *Monitor*, *Plan* and *Setup*. It replaces the centred
  masthead, the 14-tab strip that wrapped onto two rows, and the floating **Go Live** and theme buttons
  that covered page content.
- **Fewer top-level pages.** Check Everything, Sources, Host Vitals and Connections are now tabs of
  **Sources**; Thresholds and Rules are tabs of **Rules & thresholds**. Old `?live_tab=` links still open
  the right tab. Zero counts are hidden in the sidebar.
- **Calmer pages.** Cards instead of ruled sections, one sans-serif family (monospace only for IDs and
  times), sentence-case labels, and the verdict banner shown on Overview only instead of on every page.
  The demo's scenario description moved from every page to Overview; its "simulated" label is in the top bar.
- **Crash view redesigned.** A swimlane (GPU, Container, Kubernetes on one time axis, a line at the crash,
  shaded bars for timing uncertainty) above a compact event table. The precision bound is stated once per
  crash instead of on every row, and is still in each `≈` cell's tooltip (ADR-007 unchanged). Live and
  demo now share one renderer (`web/src/live/crashview.tsx`).
- **No-GPU state is one card**: what each source returned and three next steps, instead of a warning,
  eight empty tiles and four empty charts.
- Overview shows four or five figures instead of eight; the demo overview's six tiles fit one row.
- About 350 lines of CSS for removed elements deleted.

### Added

#### Crash timeline
- **Crash Timelines** view: for every GPU workload that crashed, the container exit, the Kubernetes
  warning events and the DCGM fault counters around it, on one chronological timeline with a
  deterministic root-cause verdict. Split-pane crash feed and detail, search, filter chips,
  namespace/node filters, a per-event raw-detail drawer and a time-window selector.
- **Deterministic root-cause ladder**, in strict order: GPU hardware fault → container OOMKilled →
  Kubernetes eviction / node failure → application or CUDA error. The last bucket is reported as a
  *residual* ("nothing else explained it"), because `pods/log` and `dmesg` are outside read-only RBAC and
  an application fault therefore cannot be positively confirmed.
- **Honest timestamps.** Every timeline event carries `occurred_at`, `observed_at`, a `precision`
  (`exact` or `poll_bounded`) and `uncertainty_seconds`. Faults discovered between two scrapes are marked
  `≈` with their bound (±5 s for DCGM), and when a fault's uncertainty window is wider than its lead on the crash the verdict's
  evidence strength is downgraded, with the reason stated. See ADR-007.
- **Coverage gaps are surfaced, not hidden.** Periods where GPU Lens was down or a source was unreachable
  are recorded and shown on any timeline drawn across them, together with a note that Kubernetes deletes
  warning events about an hour after they fire.
- **`internal/timelinestore`**: append-only event buffer, one JSON-lines segment per UTC day, short-window
  deduplication against scrape-loop flooding, and expiry by unlinking whole segments. Still zero external
  Go dependencies. See ADR-006.
- `GET /api/v1/live/timelines`, `/timelines/{id}`, `/timelines/{id}/export`, and the same under
  `/api/v1/timelines` for the offline simulation.

#### Collection
- **`amd.com/gpu` is now recognised.** Pods and nodes requesting AMD GPUs were previously dropped by
  `normalizePod`, so AMD workloads never reached capacity, incidents or crash timelines.
- **Per-container terminations.** Both `state.terminated` and `lastState.terminated` are captured for
  every container, not just the pod's single most recent termination.
- **DCGM fault transitions** with counter-reset detection: `DCGM_EXP_XID_ERRORS_TOTAL` and
  `DCGM_EXP_CLOCK_EVENTS_TOTAL` are new mapping entries, ECC double-bit, PCIe replay, NVLink CRC and
  remapped rows are tracked as deltas, and an exporter restart (counters dropping to zero) is treated as
  a reset rather than reported as a burst of new faults. The first scrape of a session only seeds
  baselines.
- Known XID codes carry their meaning, for RMA tickets.

#### FinOps
- **GPU rate card** (`pricing.gpu_hourly_rates`) with H200/H100/A100/L40S/A10/L4/T4/V100/MI300X/MI250X/MI210
  defaults, matched case-insensitively by substring. Available on every tier.
- **Burn & waste KPI strip** on Overview and Capacity: idle GPU burn ($/hr and projected $/mo),
  crashed-run waste, top namespace by crash cost, and the rate card behind them.
- An unpriced GPU model yields an **unknown** cost, never zero; those GPUs are counted and named so a low
  figure is never mistaken for low spend. Stale telemetry is a blind spot, not idle. The
  reserved-capacity caveat travels with the figure rather than sitting in a tooltip.
- **Redacted postmortem export** (Markdown / JSON): summary, verdict and basis, chronological event table
  with error bars, GPU/node details, hardware-evidence block for RMA tickets, coverage gaps, and a
  "how to read this report" section. Credential-shaped substrings are stripped from every free-text field.
- **Weekly waste & crash digest** for Slack and webhooks (`-weekly-digest-hours`), with the period clamped
  to actual retention rather than claiming a week it did not observe.

#### Licensing
- **Offline Ed25519 licence verification** (`GPULENS_LICENSE_KEY`, `-license-key-file`, `license_key`).
  No phone-home, no telemetry, no activation. A missing, malformed, tampered or expired key runs in Free
  mode with a plain-language reason and never stops startup.
- `GET /api/v1/live/license`, a Licence tab and a top-bar plan badge.
- `cmd/licensegen` plus `make license-keygen` / `make license-key` for development keypairs and keys.
- An instance over its licensed node count is **reported, never degraded**.

#### Docs, fixtures and tests
- `docs/CRASH_TIMELINE.md`, `docs/LICENSING.md`, and `docs/FAKE_GPU_DEMO.md` (end-to-end on a CPU-only
  laptop with `kind` + `run-ai/fake-gpu-operator`).
- `fixtures/scenario_7_crash_timeline.json`: a full multi-source crash (thermal throttle → PCIe replay
  spike → XID 79 → health FAIL → exit 1 → BackOff → NodeNotReady) alongside a contrasting OOMKill on
  healthy GPUs, so the whole feature is demoable with no GPUs.
- ADR-006 to ADR-009 in `ARCHITECTURE.md`.
- New test suites for the event store, licence verification, the correlator, cost attribution, the
  postmortem exporter, AMD pod parsing, container-termination capture and DCGM fault transitions.

### Changed
- **Breaking for existing users: the multi-cluster fleet now needs a licence.** Configured peers beyond
  the licensed cluster count are no longer polled. They remain visible and are labelled as
  licence-limited with the reason, rather than disappearing. Single-instance use is unaffected.
- The **Crash Timelines** tab is only shown once GPU Lens can see GPU workloads: a standalone GPU host
  with no Kubernetes has no pods, so the feed could never populate there.
- `tests/live_blackbox.py` parity between the Go and Python runtimes is now scoped to the routes that
  existed before this release; the Python runtime does not implement the crash timeline, burn or
  licensing (ADR-005 amendment).

### Notes
- The crash timeline is kept in memory unless `-timeline-dir` is set, and the console says so rather than
  letting you assume it survives a restart.
- Collection is still poll-based. Kubernetes watch streams would materially improve timeline fidelity and
  need no RBAC change — `watch` is already granted in both manifests — and are the next step.

## [0.2.0]

### Added
- One-line install: `install.sh` (Linux, macOS) and `install.ps1` (Windows), with checksum verification.
- The web console and simulation scenarios are built into the binary, so `gpulens` runs from any folder.
  `-static-dir` and `-fixtures-dir` still serve from a folder when given.
- Hydra Maintainer configuration for optional contributor onboarding, issue management,
  PR health scoring, contributor progression, and reviewer assignment.

### Fixed
- Windows: `amd-smi` is no longer run automatically, because the driver's copy can raise repeated administrator
  (UAC) prompts. `-amd-smi-path` still enables it.
- A broken, auto-discovered `amd-smi` no longer raises a critical blind-spot incident on a working NVIDIA machine.

## [0.1.0] - 2026-11-24

The first public release of GPU Lens: a self-hosted, strictly read-only console that tells you what your GPUs are
doing right now and why something is wrong, with deterministic, evidence-backed incidents.

### Go Live — real telemetry
- Opens first and checks every source in parallel: a **Check Everything** preflight grades GPU Lens itself, the host,
  the local NVIDIA and AMD drivers, DCGM exporter, Prometheus, Kubernetes and cross-source correlation, each with a
  plain-language reason and a hint on how to fix it.
- Per-GPU merge across `nvidia-smi`, DCGM exporter, Prometheus and Kubernetes; GPU cards with utilization, VRAM,
  temperature, power, fan, throttle reasons, PCIe link, sparklines and the processes or pods using each GPU.
- **AMD GPUs (experimental)** through `amd-smi`.
- Live incidents with a resolved log, trends, heat map, capacity, workloads, nodes and events, live threshold
  overrides, connections, and JSON export.
- **Alerting**: Slack and a signed JSON webhook when an incident opens, changes severity or resolves.
- **Access control**: optional basic auth with an admin and a read-only viewer role, and an **audit log** of every
  change, including refused attempts.
- **Fleet view**: one GPU Lens shows every other instance — each cluster or GPU host — side by side.
- **Durable state**: thresholds, resolved incidents and alert history survive restarts.
- **`/metrics`**: GPU Lens's own health in the Prometheus format.
- The **Live Lab**: a clearly labelled synthetic DCGM exporter and Kubernetes API for trying Go Live without GPUs.

### Simulation — no GPU needed
- Six deterministic cluster scenarios: healthy, pending GPU workloads, hardware and thermal faults, persistently low
  utilization, workload failure correlation, and stale telemetry.
- Six deterministic diagnostic rules with supporting **and** contradicting evidence; missing data is never treated as
  healthy.
- Capacity and low-utilization audit with transparent GPU-hour math.

### Run it anywhere
- Single Go binary with no third-party dependencies, plus a Python runtime (standard library only) for machines
  without Go; both serve the same API.
- Release binaries for Linux, macOS and Windows (amd64, arm64), a multi-arch container image on GHCR, Docker Compose,
  and a Helm chart with read-only RBAC.
- OpenAPI 3.1 spec for every endpoint.

### Safety and quality
- Read-only by construction: GET-only transport for every source, read-only Kubernetes RBAC, fixed allow-lists for
  `nvidia-smi` and `amd-smi`, no AI/LLM calls. The only outbound write is alert delivery to destinations you set at
  startup.
- Security headers, CodeQL, govulncheck, npm audit, Trivy image scan, OpenSSF Scorecard and Dependabot.
- White theme by default with a dark-mode toggle.

### Known limits
- Real-hardware coverage is still small (see the README's *Current limits*); AMD support is experimental.

[Unreleased]: https://github.com/Sievehouse/gpu-lens/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Sievehouse/gpu-lens/releases/tag/v0.1.0
