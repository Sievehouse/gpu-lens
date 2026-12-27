// Polling store for the live console. Lives outside the component tree so that polling survives re-renders;
// components read `live` and call `requestRender` through the helpers below.
import { requestRender } from '../jsx-runtime';
import { ActivityEntry, BurnReport, CrashTimeline, FleetView, HistoryPoint, LicenseStatus, LiveState, TimelineList } from './types';
import * as api from './api';

export interface LiveStore {
  active: boolean;
  state: LiveState | null;
  history: HistoryPoint[];
  historyEpoch: number;
  activity: ActivityEntry[];
  error: string;
  notice: string;
  busy: string; // name of the action currently running ('' when none)
  lastFetchAt: number;
  fetchCount: number;
  paused: boolean; // the user stopped collection from the console
  fleet: FleetView | null;
  fleetAt: number;
  fleetFocus: boolean; // the Fleet tab is open: refresh it more often
}

export const live: LiveStore = {
  active: false,
  state: null,
  history: [],
  historyEpoch: -1,
  activity: [],
  error: '',
  notice: '',
  busy: '',
  lastFetchAt: 0,
  fetchCount: 0,
  paused: false,
  fleet: null,
  fleetAt: 0,
  fleetFocus: false,
};

const MAX_ACTIVITY = 500;
let timer: number | undefined;
let inFlight = false;
let consecutiveErrors = 0;

function absorb(next: LiveState, replace: boolean) {
  const h = next.history;
  if (replace || h.epoch !== live.historyEpoch) {
    live.history = h.points.slice();
    live.historyEpoch = h.epoch;
  } else if (h.points.length) {
    const lastKnown = live.history.length ? live.history[live.history.length - 1].seq : 0;
    for (const p of h.points) if (p.seq > lastKnown) live.history.push(p);
  }
  const cap = Math.max(60, h.capacity || 900);
  if (live.history.length > cap) live.history.splice(0, live.history.length - cap);

  if (replace) live.activity = next.activity.slice();
  else {
    const lastKnown = live.activity.length ? live.activity[live.activity.length - 1].seq : 0;
    for (const a of next.activity) if (a.seq > lastKnown) live.activity.push(a);
  }
  if (live.activity.length > MAX_ACTIVITY) live.activity.splice(0, live.activity.length - MAX_ACTIVITY);
  live.state = next;
}

function lastSeq(): number {
  return live.history.length ? live.history[live.history.length - 1].seq : 0;
}
function lastActivitySeq(): number {
  return live.activity.length ? live.activity[live.activity.length - 1].seq : 0;
}

export async function refresh(): Promise<void> {
  if (inFlight) return;
  inFlight = true;
  try {
    let next = await api.fetchLiveState(lastSeq(), lastActivitySeq());
    if (next.history.epoch !== live.historyEpoch && live.historyEpoch !== -1) {
      // The server rebuilt the series (new session or config change): reload everything from the start.
      next = await api.fetchLiveState(0, 0);
      absorb(next, true);
    } else {
      absorb(next, live.historyEpoch === -1);
    }
    live.error = '';
    live.lastFetchAt = Date.now();
    live.fetchCount++;
    consecutiveErrors = 0;
    if (Date.now() - live.fleetAt > (live.fleetFocus ? 3000 : 15000)) {
      live.fleetAt = Date.now();
      try {
        live.fleet = await api.fetchFleet();
      } catch {
        /* the fleet view is optional */
      }
    }
  } catch (err: any) {
    consecutiveErrors++;
    live.error = err?.message || 'Could not reach the GPU Lens backend.';
  } finally {
    inFlight = false;
    requestRender();
  }
}

function nextDelayMs(): number {
  const s = live.state?.status.interval_seconds || 2;
  let ms = Math.min(10, Math.max(1, s)) * 1000;
  if (typeof document !== 'undefined' && document.hidden) ms = Math.max(ms, 5000);
  if (consecutiveErrors > 0) ms = Math.min(15000, ms * (1 + consecutiveErrors));
  return ms;
}

function loop() {
  if (!live.active) return;
  timer = window.setTimeout(async () => {
    await refresh();
    loop();
  }, nextDelayMs());
}

async function act(name: string, fn: () => Promise<LiveState>, reset = false): Promise<boolean> {
  live.busy = name;
  live.notice = '';
  requestRender();
  try {
    const next = await fn();
    absorb(next, reset || next.history.epoch !== live.historyEpoch);
    live.error = '';
    return true;
  } catch (err: any) {
    live.notice = '';
    live.error = err?.message || 'Request failed.';
    return false;
  } finally {
    live.busy = '';
    requestRender();
  }
}

/** Enter the console: start collection on the server (unless the user paused it) and begin polling. */
export async function enter(): Promise<void> {
  if (live.active) return;
  live.active = true;
  live.paused = false;
  live.error = '';
  requestRender();
  await act('start', () => api.startLive(), true);
  loop();
}

export function leave(): void {
  live.active = false;
  if (timer !== undefined) window.clearTimeout(timer);
  timer = undefined;
  requestRender();
}

export async function start(): Promise<void> {
  live.paused = false;
  await act('start', () => api.startLive());
}
export async function stop(): Promise<void> {
  live.paused = true;
  await act('stop', () => api.stopLive());
}
export async function recheck(): Promise<void> {
  if (await act('recheck', () => api.recheckLive())) live.notice = 'Re-checked every source just now.';
  requestRender();
}
export async function saveConfig(patch: Record<string, unknown>): Promise<boolean> {
  const ok = await act('config', () => api.saveLiveConfig(patch), true);
  if (ok) live.notice = 'Connection settings saved — the session restarted and every source was checked again.';
  requestRender();
  return ok;
}
export async function saveThresholds(overrides: Record<string, number> | null, reset: boolean): Promise<boolean> {
  const ok = await act('thresholds', () => api.saveThresholds(overrides, reset));
  if (ok) live.notice = reset ? 'Thresholds are back to their defaults.' : 'Thresholds updated — rules re-evaluated on the next cycle.';
  requestRender();
  return ok;
}
export function setInterval_(seconds: number): Promise<boolean> {
  return saveConfig({ interval_seconds: seconds });
}

export function clearMessages() {
  live.error = '';
  live.notice = '';
  requestRender();
}

// Export everything the console currently knows as one JSON document.
export function exportSnapshot(): string {
  const s = live.state;
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      note: 'GPU Lens live snapshot. Read-only telemetry; secrets are never included.',
      state: s ? { ...s, history: { ...s.history, points: live.history }, activity: live.activity } : null,
    },
    null,
    2
  );
}

export async function testAlerts(): Promise<void> {
  live.busy = 'alerts';
  live.notice = '';
  requestRender();
  try {
    const res = await api.testAlerts();
    const ok = res.results.filter((r) => r.ok).length;
    const failed = res.results.filter((r) => !r.ok).map((r) => `${r.kind}: ${r.error}`);
    if (live.state) live.state = { ...live.state, alerts: res.status };
    if (failed.length) live.error = `Test alert: ${ok} of ${res.results.length} destination(s) accepted it. ${failed.join('; ')}`;
    else live.notice = `Test alert delivered to ${ok} destination(s).`;
  } catch (err: any) {
    live.error = err?.message || 'Test alert failed.';
  } finally {
    live.busy = '';
    requestRender();
  }
}

// ---------------------------------------------------------------------------------------------
// Crash timeline, licence and burn.
//
// Kept out of the main /api/v1/live/state poll on purpose: that payload already carries overview,
// preflight, every GPU, every pod, every event, history and activity, and it is fetched every couple of
// seconds. Crash timelines change rarely, so they get their own slower cadence, refreshed faster only
// while the tab is actually open — the same pattern the Fleet tab already uses.
// ---------------------------------------------------------------------------------------------

export interface TimelineStore {
  list: TimelineList | null;
  selectedID: string;
  detail: CrashTimeline | null;
  license: LicenseStatus | null;
  burn: BurnReport | null;
  error: string;
  notice: string;
  loading: boolean;
  lastFetchAt: number;
  focus: boolean; // the Crash Timelines tab is open
  filters: TimelineFilters;
}

export interface TimelineFilters {
  q: string;
  rootCause: string;
  namespace: string;
  node: string;
  windowHours: number;
}

export const timeline: TimelineStore = {
  list: null,
  selectedID: '',
  detail: null,
  license: null,
  burn: null,
  error: '',
  notice: '',
  loading: false,
  lastFetchAt: 0,
  focus: false,
  filters: { q: '', rootCause: 'all', namespace: 'all', node: 'all', windowHours: 24 },
};

let timelineInFlight = false;

/** Refreshes the crash feed, the licence and the burn report. */
export async function refreshTimelines(force = false): Promise<void> {
  if (timelineInFlight) return;
  const age = Date.now() - timeline.lastFetchAt;
  const every = timeline.focus ? 10000 : 60000;
  if (!force && timeline.lastFetchAt > 0 && age < every) return;

  timelineInFlight = true;
  timeline.loading = timeline.list === null;
  try {
    const f = timeline.filters;
    const [list, lic, burn] = await Promise.all([
      api.fetchTimelines({
        namespace: f.namespace === 'all' ? '' : f.namespace,
        node: f.node === 'all' ? '' : f.node,
        root_cause: f.rootCause === 'all' ? '' : f.rootCause,
        since: `${Math.max(1, Math.round(f.windowHours))}h`,
        limit: 300,
      }),
      api.fetchLicense().catch(() => timeline.license),
      api.fetchBurn().catch(() => timeline.burn),
    ]);
    timeline.list = list;
    if (lic) timeline.license = lic;
    if (burn) timeline.burn = burn;
    timeline.error = '';
    timeline.lastFetchAt = Date.now();

    // Keep the selection valid: if the selected crash aged out of the window, fall back to the newest.
    const rows = list.timelines || [];
    if (timeline.selectedID && !rows.some((r) => r.id === timeline.selectedID)) {
      timeline.selectedID = '';
      timeline.detail = null;
    }
    if (!timeline.selectedID && rows.length > 0) {
      await selectTimeline(rows[0].id);
    } else if (timeline.selectedID) {
      // Refresh the open detail so its event list keeps up with collection.
      await loadDetail(timeline.selectedID);
    }
  } catch (err: any) {
    timeline.error = err?.message || 'Could not load crash timelines.';
  } finally {
    timeline.loading = false;
    timelineInFlight = false;
    requestRender();
  }
}

async function loadDetail(id: string): Promise<void> {
  try {
    timeline.detail = await api.fetchTimeline(id);
  } catch (err: any) {
    // A timeline that aged out between the list and the detail call is not an error worth shouting about.
    if (err?.status !== 404) timeline.error = err?.message || 'Could not load that crash timeline.';
    timeline.detail = null;
  }
}

/** Selects a crash and loads its full timeline. */
export async function selectTimeline(id: string): Promise<void> {
  timeline.selectedID = id;
  timeline.detail = null;
  timeline.error = '';
  requestRender();
  await loadDetail(id);
  requestRender();
}

/** Applies a filter change and reloads. */
export function setTimelineFilter(patch: Partial<TimelineFilters>): void {
  timeline.filters = { ...timeline.filters, ...patch };
  requestRender();
  void refreshTimelines(true);
}

/** Downloads a postmortem, surfacing an entitlement refusal as a readable notice. */
export async function exportPostmortem(id: string, format: 'markdown' | 'json'): Promise<void> {
  timeline.error = '';
  timeline.notice = '';
  requestRender();
  const err = await api.exportPostmortem(id, format);
  if (err) timeline.error = err;
  else timeline.notice = `Postmortem downloaded as ${format === 'json' ? 'JSON' : 'Markdown'}.`;
  requestRender();
}

/** True when the licence allows a named feature. */
export function licensed(feature: string): boolean {
  return !!(timeline.license && timeline.license.features && timeline.license.features[feature]);
}
