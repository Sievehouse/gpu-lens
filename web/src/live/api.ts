import { AlertStatus, BurnReport, CrashTimeline, FleetView, LicenseStatus, LiveState, TimelineList } from './types';

async function request(method: string, path: string, body?: unknown): Promise<LiveState> {
  const init: RequestInit = { method, headers: { Accept: 'application/json' }, cache: 'no-store' };
  if (method === 'POST') {
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body || {});
  }
  const resp = await fetch(path, init);
  const text = await resp.text();
  if (!resp.ok) {
    let msg = text;
    try {
      msg = JSON.parse(text).error || text;
    } catch {
      /* keep raw text */
    }
    throw new Error(msg || `HTTP ${resp.status}`);
  }
  return JSON.parse(text) as LiveState;
}

export function fetchLiveState(since: number, activitySince: number): Promise<LiveState> {
  return request('GET', `/api/v1/live/state?since=${since}&activity_since=${activitySince}`);
}
export const startLive = (intervalSeconds?: number) => request('POST', '/api/v1/live/start', intervalSeconds ? { interval_seconds: intervalSeconds } : {});
export const stopLive = () => request('POST', '/api/v1/live/stop');
export const recheckLive = () => request('POST', '/api/v1/live/recheck');
export const saveLiveConfig = (patch: Record<string, unknown>) => request('POST', '/api/v1/live/config', patch);
export const saveThresholds = (overrides: Record<string, number> | null, reset: boolean) =>
  request('POST', '/api/v1/live/thresholds', reset ? { reset: true } : { overrides: overrides || {} });

export interface AlertTestResult {
  results: { kind: string; target: string; ok: boolean; error: string }[];
  status: AlertStatus;
}
export const testAlerts = () => request('POST', '/api/v1/live/alerts/test') as unknown as Promise<AlertTestResult>;

export async function fetchFleet(): Promise<FleetView | null> {
  const resp = await fetch('/api/v1/fleet', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!resp.ok) return null;
  return (await resp.json()) as FleetView;
}

// ---------------------------------------------------------------------------------------------
// Crash timeline, licence and burn.
//
// These are fetched separately from /api/v1/live/state on purpose: the console polls that payload every
// couple of seconds, and these change rarely. The crash feed is loaded when the tab is opened and
// refreshed on a slower cadence (see store.ts).
// ---------------------------------------------------------------------------------------------

async function getJSON<T>(path: string): Promise<T> {
  const resp = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  const text = await resp.text();
  if (!resp.ok) {
    let msg = text;
    try {
      msg = JSON.parse(text).error || text;
    } catch {
      /* keep raw text */
    }
    const err = new Error(msg || `HTTP ${resp.status}`) as Error & { status?: number };
    err.status = resp.status;
    throw err;
  }
  return JSON.parse(text) as T;
}

export function fetchTimelines(params: {
  namespace?: string;
  node?: string;
  root_cause?: string;
  since?: string;
  limit?: number;
}): Promise<TimelineList> {
  const q = new URLSearchParams();
  if (params.namespace) q.set('namespace', params.namespace);
  if (params.node) q.set('node', params.node);
  if (params.root_cause) q.set('root_cause', params.root_cause);
  if (params.since) q.set('since', params.since);
  if (params.limit) q.set('limit', String(params.limit));
  const qs = q.toString();
  return getJSON<TimelineList>('/api/v1/live/timelines' + (qs ? '?' + qs : ''));
}

export const fetchTimeline = (id: string) => getJSON<CrashTimeline>(`/api/v1/live/timelines/${encodeURIComponent(id)}`);
export const fetchLicense = () => getJSON<LicenseStatus>('/api/v1/live/license');
export const fetchBurn = () => getJSON<BurnReport>('/api/v1/live/burn');

/** Downloads a postmortem. Returns an error message, or '' on success. */
export async function exportPostmortem(id: string, format: 'markdown' | 'json'): Promise<string> {
  const path = `/api/v1/live/timelines/${encodeURIComponent(id)}/export?format=${format}`;
  const resp = await fetch(path, { cache: 'no-store' });
  const text = await resp.text();
  if (!resp.ok) {
    try {
      return JSON.parse(text).error || `HTTP ${resp.status}`;
    } catch {
      return text || `HTTP ${resp.status}`;
    }
  }
  const name = `gpulens-postmortem-${id}.${format === 'json' ? 'json' : 'md'}`;
  const mime = format === 'json' ? 'application/json' : 'text/markdown';
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return '';
}
