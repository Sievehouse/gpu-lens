<!-- SPDX-License-Identifier: Apache-2.0 -->
# End-to-end Crash Timeline demo on a CPU-only laptop

This walks through the GPU Crash Timeline against a real Kubernetes cluster with no real GPUs, using
[`kind`](https://kind.sigs.k8s.io/) and [`run-ai/fake-gpu-operator`](https://github.com/run-ai/fake-gpu-operator).
Everything here runs on a laptop with no NVIDIA hardware and no driver installed.

If you only want to *look* at a crash timeline, you do not need any of this: run
`gpulens -mode fixture -scenario scenario-7-crash-timeline` and open the **Crash Timelines** tab. This
document is for checking that the collection path works against a real API server.

---

## What this demonstrates

| | |
| :-- | :-- |
| Real Kubernetes API | GPU Lens reads nodes, pods and events through its read-only adapter |
| Fake GPU inventory | `fake-gpu-operator` advertises `nvidia.com/gpu` on the node and runs a DCGM-exporter stand-in |
| Real container terminations | A pod you crash on purpose produces genuine `lastState.terminated` data |
| The correlator | GPU Lens puts the exit code, the Kubernetes events and the GPU metrics on one timeline |

**What it cannot demonstrate honestly:** `fake-gpu-operator` emits utilization and topology metrics; the
XID, ECC and health-status counters that drive the *GPU hardware fault* verdict are not part of its fault
model by default. So the crashes you create here will be classified as **OOMKilled** or
**Application / CUDA error**, which is correct — there is no hardware fault to find. Step 6 shows how to
inject a synthetic XID if you want to exercise the hardware branch, and the Live Lab
(`python scripts/live_lab.py`) does the same with no cluster at all.

---

## 1. Prerequisites

```bash
kind version      # >= 0.20
kubectl version --client
helm version      # >= 3.10
go version        # >= 1.22, only if you are building GPU Lens from source
```

## 2. Create the cluster

```bash
kind create cluster --name gpulens-demo
kubectl cluster-info --context kind-gpulens-demo
```

## 3. Install fake-gpu-operator

Label the node first — the operator only fakes GPUs on nodes that ask for it:

```bash
kubectl label node gpulens-demo-control-plane \
  run.ai/simulated-gpu-node-pool=default --overwrite
```

```bash
helm upgrade -i gpu-operator \
  oci://ghcr.io/run-ai/fake-gpu-operator/fake-gpu-operator \
  --namespace gpu-operator --create-namespace
```

Wait for the node to advertise GPUs:

```bash
kubectl get nodes -o custom-columns=NAME:.metadata.name,GPU:.status.capacity.'nvidia\.com/gpu'
# NAME                          GPU
# gpulens-demo-control-plane    8
```

> If the GPU column stays `<none>`, the node label did not take. Check
> `kubectl get node -o jsonpath='{.items[*].metadata.labels}' | tr ',' '\n' | grep run.ai`.

## 4. Apply the read-only RBAC and start GPU Lens

GPU Lens needs exactly `get`, `list` and `watch` on nodes, pods and events — nothing else, and no
mutating verb anywhere:

```bash
kubectl apply -f deploy/kubernetes/rbac-readonly.yaml
kubectl -n gpu-lens create token gpulens-reader --duration=24h > /tmp/gpulens.token
```

Run GPU Lens outside the cluster against a `kubectl proxy`, which is the quickest path on a laptop:

```bash
# terminal 1
kubectl proxy --port=8001

# terminal 2
go build -o bin/gpulens ./cmd/gpulens
./bin/gpulens \
  -mode live \
  -listen 127.0.0.1:8080 \
  -kubernetes-url http://127.0.0.1:8001 \
  -dcgm-url http://127.0.0.1:9400/metrics \
  -timeline-dir ./gpulens-timeline
```

`-timeline-dir` is what makes the crash timeline survive a restart. Without it GPU Lens keeps the
timeline in memory only and says so in the console.

To reach the fake DCGM exporter, port-forward it in a third terminal:

```bash
kubectl -n gpu-operator port-forward svc/nvidia-dcgm-exporter 9400:9400
```

Open <http://localhost:8080>, then **Sources → Checks** — Kubernetes and DCGM should both read `pass`.

## 5. Crash a GPU pod on purpose

### 5a. An OOMKill (exit 137)

```yaml
# oom-crash.yaml
apiVersion: v1
kind: Pod
metadata:
  name: oom-crash
  namespace: default
spec:
  restartPolicy: Always
  containers:
    - name: hog
      image: busybox:1.36
      command: ["sh", "-c", "head -c 200m /dev/zero | tail; sleep 3600"]
      resources:
        limits:
          nvidia.com/gpu: 1
          memory: 32Mi
```

```bash
kubectl apply -f oom-crash.yaml
kubectl get pod oom-crash -w     # wait for CrashLoopBackOff
```

### 5b. A plain application error (exit 1)

```yaml
# app-crash.yaml
apiVersion: v1
kind: Pod
metadata:
  name: app-crash
  namespace: default
spec:
  restartPolicy: Always
  containers:
    - name: trainer
      image: busybox:1.36
      command: ["sh", "-c", "sleep 25; echo 'RuntimeError: CUDA error: unknown error' >&2; exit 1"]
      resources:
        limits:
          nvidia.com/gpu: 2
```

```bash
kubectl apply -f app-crash.yaml
```

Within a collection cycle or two, both appear in **Crash Timelines**:

| Pod | Verdict | Why |
| :-- | :-- | :-- |
| `default/oom-crash` | Container OOMKilled | the kubelet reported `OOMKilled`, and an `OOMKilling` event landed alongside it |
| `default/app-crash` | Application or CUDA runtime error | nothing else explained it — see the note below |

Open `app-crash` and read the verdict text. It says the application bucket was reached **by elimination**,
because GPU Lens cannot read container logs: `pods/log` is deliberately not in the RBAC. The termination
message the kubelet captured (`RuntimeError: CUDA error…`) is on the timeline, because that is the one
log-like signal available read-only.

Also check the API directly:

```bash
curl -s localhost:8080/api/v1/live/timelines | jq '.timelines[] | {pod, root_cause_label, root_cause_confidence, estimated_wasted_cost_usd}'
```

The cost is `null` unless you add a rate for the fake GPU model under `pricing.gpu_hourly_rates` —
unknown is reported as unknown, never as zero.

## 6. Optional: exercise the hardware-fault branch

The *GPU hardware fault* verdict needs an XID, an ECC double-bit error or a DCGM health FAIL. To produce
one without hardware, point GPU Lens at the bundled Live Lab instead of the fake exporter — it emits a
full DCGM exposition including `DCGM_EXP_XID_ERRORS_TOTAL` and `DCGM_EXP_GPU_HEALTH_STATUS`:

```bash
# terminal 3, in place of the port-forward
python scripts/live_lab.py
```

Or scrape a static exposition of your own and serve it on `:9400`. The two metrics that matter are:

```
DCGM_EXP_XID_ERRORS_TOTAL{UUID="GPU-...",xid="79"} 1
DCGM_EXP_GPU_HEALTH_STATUS{UUID="GPU-..."} 20
```

Increment the XID total between two scrapes and crash a pod on that GPU within the correlation window
(default 15 minutes before, 5 after). The verdict flips to **GPU hardware fault**.

Note what the timeline then shows next to that event: `≈ −1m 30s` with a ±5 s bound (a shaded bar on the swimlane, the footnote under it and the cell's tooltip), not a bare `-90s`. GPU Lens discovered the
fault on a scrape, so it reports the uncertainty rather than a precision the pipeline cannot deliver.

## 7. Export a postmortem

```bash
ID=$(curl -s localhost:8080/api/v1/live/timelines | jq -r '.timelines[0].id')
curl -s "localhost:8080/api/v1/live/timelines/$ID/export?format=markdown"
```

Without a licence this returns **402** with an explanation: the export is a Pro feature, while the
timeline itself is not. The simulation export is always available:

```bash
./bin/gpulens -mode fixture -scenario scenario-7-crash-timeline -listen 127.0.0.1:8081 &
curl -s localhost:8081/api/v1/timelines | jq -r '.timelines[0].id' \
  | xargs -I{} curl -s "localhost:8081/api/v1/timelines/{}/export?format=markdown"
```

To try the licensed path locally, mint your own keypair:

```bash
go run ./cmd/licensegen -keygen
# then, with the printed private key:
KEY=$(go run ./cmd/licensegen -private <private> -org "Local test" -tier pro -nodes 16 -retention 90)
GPULENS_LICENSE_PUBLIC_KEY=<public> GPULENS_LICENSE_KEY="$KEY" ./bin/gpulens -mode live ...
```

## 8. Tear down

```bash
kubectl delete -f oom-crash.yaml -f app-crash.yaml --ignore-not-found
kind delete cluster --name gpulens-demo
rm -rf ./gpulens-timeline
```

---

## Troubleshooting

**No GPUs in the console.** Sources → Checks will say which layer failed. The usual causes are the node
label missing (step 3) or `kubectl proxy` not running.

**Crashes is missing from the sidebar.** It only appears once GPU Lens can see GPU workloads: a standalone
GPU host with no Kubernetes has no pods, so a crash feed could never populate there.

**A timeline says "may be incomplete".** That is the point of the banner. Kubernetes deletes Warning
events roughly an hour after they fire, so a crash correlated after that cannot recover them, and GPU
Lens says so rather than showing a clean timeline it cannot vouch for.

**Everything is classified as an application error.** Expected with `fake-gpu-operator` alone — see
step 6.
