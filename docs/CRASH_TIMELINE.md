<!-- SPDX-License-Identifier: Apache-2.0 -->
# GPU Crash Timeline

When a GPU workload dies, the evidence is scattered across three places: the container's exit code in the
Kubernetes API, warning events from the kubelet and the node controller, and GPU fault counters in DCGM.
Piecing them together by hand, under time pressure, is the job this view removes.

## What it does

For every GPU workload that crashed, GPU Lens gathers the container, Kubernetes and GPU events around the
termination, sorts them chronologically, and gives a deterministic verdict.

The console draws each crash twice: a **swimlane** with one lane per layer (GPU, Container, Kubernetes) on a
shared time axis with a line at the crash, and an **event table** underneath:

```
When         Clock     Source       What happened
≈ −4m 12s    17:19:48  GPU          Throttle:thermal    GPU GPU-h100-n07… throttled (thermal)
≈ −2m 30s    17:21:30  GPU          PCIe_REPLAY:+95     95 new PCIe replays (total 137)
≈ −1m 30s    17:22:30  GPU          XID:79              GPU raised XID 79
≈ −1m 28s    17:22:32  GPU          Health:FAIL         GPU moved to health FAIL
0 · crash    17:24:00  Container    ExitCode:1          Container trainer terminated: exit code 1 (Error)
+11s         17:24:11  Kubernetes   BackOff             Back-off restarting failed container trainer
+42s         17:24:42  Kubernetes   NodeNotReady        Node gpu-node-07 status is now NotReady

Times marked ≈ were found by polling, so they are known only to within GPU ±5 s.
```

## The root-cause ladder

Strictly ordered, never a guess:

1. **GPU hardware fault** — an XID, ECC double-bit error, remapped row, NVLink CRC error or DCGM
   health FAIL on this pod's GPUs, before the crash.
2. **Container OOMKilled** — the kubelet reported `OOMKilled`, or exit 137 with an `OOMKilling` event
   alongside it. This is host RAM, not GPU VRAM.
3. **Kubernetes eviction / node failure** — `Evicted`, `Preempted` or `NodeNotReady` in the window.
4. **Application or CUDA runtime error** — a **residual**. Nothing above fired.

Bucket 4 is honest about what it is. GPU Lens is strictly read-only: `pods/log` is deliberately not in
its RBAC and `dmesg` needs host privileges, so an application fault can be reached by elimination but
never confirmed. The one log-like signal available is `state.terminated.message`, the tail the kubelet
captures, and it is shown when present.

## Why offsets have error bars

GPU Lens collects by polling. Kubernetes is floored at 15 seconds, DCGM at 5, and dcgm-exporter has its
own collection interval on top of that. A fault *discovered* by a scrape happened at some point since the
previous scrape — not at the instant it was read.

So every event carries two timestamps and a precision:

| field | meaning |
| :-- | :-- |
| `occurred_at` | when it happened, as well as GPU Lens can know |
| `observed_at` | when GPU Lens learned about it |
| `precision` | `exact` (the source reported the instant) or `poll_bounded` (inferred between scrapes) |
| `uncertainty_seconds` | the width of the window `occurred_at` could fall in |

Container terminations and Kubernetes events are `exact`: the kubelet and the API server report the
instant itself. GPU faults are `poll_bounded`, and the console renders them as `≈ −1m 30s` with its ±5 s bound (in the cell's tooltip, as a shaded bar on the swimlane and in the footnote under the chart).

This matters for more than display. When a fault's uncertainty window is wider than its lead on the
crash, GPU Lens **cannot prove** the fault came first, so it downgrades the verdict's evidence strength
and says so in the basis text.

## Evidence strength, not a confidence percentage

A verdict is graded `strong`, `moderate`, `contextual` or `inconclusive` — the same
[`EvidenceStrength`](../ARCHITECTURE.md) rubric the six diagnostic rules use, for the reason ADR-002
gives: a percentage implies a calibrated probability that nothing in this pipeline can supply.

| grade | when |
| :-- | :-- |
| `strong` | the fault is on this pod's own GPUs and provably precedes the crash |
| `moderate` | a fault is present but the GPU attribution is node-level rather than pod-level |
| `contextual` | the ordering cannot be proven from the timestamps available |
| `inconclusive` | no GPU telemetry covered this pod during the window, so nothing can be ruled out |

## Coverage gaps

A timeline that looks clean because GPU Lens was not watching is worse than no timeline. Three things are
tracked and reported on the timeline itself:

- **GPU Lens was down or a source was unreachable.** The gap window is recorded and shown.
- **Kubernetes event TTL.** Events are deleted about an hour after they fire. A crash correlated after
  that point cannot recover them.
- **Nothing but the crash itself.** When the window holds only the termination, the view says so rather
  than implying the surroundings were quiet.

## Retention

| | Free | Licensed |
| :-- | :-- | :-- |
| Crash timeline | 24 hours | up to 90 days |
| Postmortem export | — | Markdown and JSON |

Events are stored as append-only JSON-lines segments, one file per UTC day, under `-timeline-dir`.
Appends touch only the current segment and expiry unlinks whole files, so a 90-day window costs one
`unlink` a day rather than a rewrite. Without `-timeline-dir` the timeline is memory-only and is lost on
restart; the console states this plainly rather than letting you assume otherwise.

## A crash is not the only failure

A multi-node NCCL hang produces no crash at all: the pods do not exit, they sit at ~0% SM with VRAM
resident until someone kills the job. A `finishedAt`-anchored correlator cannot see that, and the
`anchor` field on a timeline exists to distinguish the two cases (`crash` vs `stall`). Today the closest
signal is rule `GPU-UTIL-003`, which reports low utilization *with high VRAM residency as contradicting
evidence* — see [RULES.md](../RULES.md).

## API

| | |
| :-- | :-- |
| `GET /api/v1/live/timelines` | crash feed, filters: `namespace`, `node`, `root_cause`, `since`, `limit` |
| `GET /api/v1/live/timelines/{id}` | one full timeline |
| `GET /api/v1/live/timelines/{id}/export?format=markdown\|json` | redacted postmortem (licensed) |
| `GET /api/v1/live/burn` | idle burn and crashed-run waste |
| `GET /api/v1/live/license` | resolved entitlement |
| `GET /api/v1/timelines` | the same, for the offline simulation |

Full schemas: [`docs/openapi.yaml`](openapi.yaml). Local end-to-end walkthrough with no GPUs:
[`docs/FAKE_GPU_DEMO.md`](FAKE_GPU_DEMO.md).
