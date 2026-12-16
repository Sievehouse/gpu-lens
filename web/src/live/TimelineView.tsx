// Crash Timeline workspace — the hero view.
//
// Split-pane master/detail: the crash feed on the left, the correlated timeline on the right.
//
// Two conventions matter here and are load-bearing:
//
//  1. Every list row and every expandable event carries a stable `key`. The JSX runtime keys component
//     hook state by position in the tree unless a key is present (see childPathSegment in jsx-runtime),
//     so without one an expanded JSON drawer would jump to a different row the moment a filter changes.
//
//  2. Relative offsets are rendered from the backend's honest precision fields. An event discovered by a
//     scrape shows "≈-40s (±15s)", not "-40s". GPU Lens polls Kubernetes at a 15-second floor and DCGM at
//     5 seconds, so a bare offset would be a precision the pipeline cannot deliver.
import { h, Fragment, useState } from '../jsx-runtime';
import * as store from './store';
import { timeline } from './store';
import { CrashTimeline, LicenseStatus, TimelineEvent, TimelineSummary } from './types';
import { Badge, clock, duration, Empty } from './ui';

const ROOT_CAUSE_CHIPS: [string, string][] = [
  ['all', 'All'],
  ['gpu_hardware_fault', 'GPU fault'],
  ['container_oom_killed', 'OOMKilled'],
  ['kubernetes_eviction_or_node_failure', 'Evicted'],
  ['application_or_cuda_error', 'App error'],
];

const WINDOWS: [number, string][] = [
  [24, '24h'],
  [24 * 7, '7d'],
  [24 * 30, '30d'],
  [24 * 90, '90d'],
];

/** Maps a root cause to one of the existing status tokens, so both themes keep working. */
function rootCauseKind(rc: string): string {
  switch (rc) {
    case 'gpu_hardware_fault':
      return 'critical';
    case 'container_oom_killed':
      return 'warning';
    case 'kubernetes_eviction_or_node_failure':
      return 'blindspot';
    default:
      return 'info';
  }
}

/** Source badge colour: GPU warm, Kubernetes cool, container neutral. */
function sourceClass(src: string): string {
  return `tl-src tl-src-${src}`;
}

function money(v: number | null | undefined, currency = 'USD'): string {
  if (v === null || v === undefined) return '—';
  const sym = currency === 'USD' ? '$' : '';
  return `${sym}${v.toFixed(2)}`;
}

/** Relative offset against the crash, carrying the error bar when the source was a poll. */
function offsetOf(ev: TimelineEvent, crashISO: string): string {
  const d = (new Date(ev.occurred_at).getTime() - new Date(crashISO).getTime()) / 1000;
  const mag = Math.abs(d);
  if (mag < 1) return '0s CRASH';
  let body: string;
  if (mag < 90) body = `${d > 0 ? '+' : '−'}${Math.round(mag)}s`;
  else if (mag < 3600) body = `${d > 0 ? '+' : '−'}${(mag / 60).toFixed(1)}m`;
  else body = `${d > 0 ? '+' : '−'}${(mag / 3600).toFixed(1)}h`;
  if (ev.precision === 'poll_bounded' && ev.uncertainty_seconds >= 1) {
    return `≈${body} (±${Math.round(ev.uncertainty_seconds)}s)`;
  }
  return body;
}

function matchesQuery(t: TimelineSummary, q: string): boolean {
  if (!q.trim()) return true;
  const hay = `${t.pod} ${t.namespace} ${t.node} ${t.root_cause_label} ${t.termination_reason || ''} ${t.exit_code ?? ''}`.toLowerCase();
  return hay.includes(q.trim().toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Left rail
// ---------------------------------------------------------------------------------------------

function CrashCard(props: { row: TimelineSummary; selected: boolean; currency: string; nowMs: number }) {
  const t = props.row;
  const mins = Math.max(0, (props.nowMs - new Date(t.crash_time).getTime()) / 60000);
  const rel = mins < 1 ? 'just now' : mins < 60 ? `${Math.round(mins)}m ago` : mins < 1440 ? `${(mins / 60).toFixed(1)}h ago` : `${(mins / 1440).toFixed(1)}d ago`;
  return (
    <button
      className={'crash-card' + (props.selected ? ' is-selected' : '')}
      onClick={() => store.selectTimeline(t.id)}
      title={`${t.namespace}/${t.pod} — ${t.root_cause_label}`}
    >
      <div className="crash-card-top">
        <span className="crash-pod">{t.pod}</span>
        <span className="crash-ago">{rel}</span>
      </div>
      <div className="crash-ns">{t.namespace}</div>
      <div className="crash-chips">
        <Badge kind={rootCauseKind(t.likely_root_cause)}>{t.root_cause_label}</Badge>
        {t.exit_code !== null && t.exit_code !== undefined ? <span className="chip chip-exit">exit {t.exit_code}</span> : null}
        {t.anchor === 'stall' ? <span className="chip">stall</span> : null}
        {t.has_coverage_gaps ? <span className="chip chip-gap" title="Part of this window was not observed">partial</span> : null}
      </div>
      <div className="crash-card-foot">
        <span>{t.gpu_count > 0 ? `${t.gpu_count}× ${t.gpu_model || 'GPU'}` : 'GPU not attributed'}</span>
        <span className="crash-cost">
          {t.estimated_wasted_cost_usd !== null && t.estimated_wasted_cost_usd !== undefined
            ? money(t.estimated_wasted_cost_usd, props.currency)
            : <span className="muted" title="No hourly rate is configured for this GPU model">—</span>}
        </span>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Right pane
// ---------------------------------------------------------------------------------------------

function EventRow(props: { ev: TimelineEvent; crashISO: string }) {
  const [open, setOpen] = useState(false);
  const ev = props.ev;
  const isCrash = Math.abs(new Date(ev.occurred_at).getTime() - new Date(props.crashISO).getTime()) < 1000 && ev.source === 'container';
  const details = ev.details || {};
  const keys = Object.keys(details).sort();
  return (
    <li className={'tl-row' + (isCrash ? ' tl-row-crash' : '')}>
      <div className="tl-marker" aria-hidden="true" />
      <div className="tl-offset">{offsetOf(ev, props.crashISO)}</div>
      <div className="tl-body">
        <div className="tl-head">
          <span className={sourceClass(ev.source)}>{ev.source}</span>
          <code className={'tl-code sev-' + ev.severity}>{ev.code}</code>
          <span className="tl-time" title={`observed ${ev.observed_at}`}>{clock(ev.occurred_at)}</span>
          {keys.length > 0 ? (
            <button className="tl-toggle" onClick={() => setOpen(!open)} aria-expanded={open ? 'true' : 'false'}>
              {open ? 'Hide detail' : 'Detail'}
            </button>
          ) : null}
        </div>
        <div className="tl-summary">{ev.summary}</div>
        {ev.precision === 'poll_bounded' && ev.uncertainty_seconds >= 1 ? (
          <div className="tl-precision">
            Found by a scrape: the exact moment is known only to within {Math.round(ev.uncertainty_seconds)}s.
          </div>
        ) : null}
        {open ? (
          <div className="tl-details">
            <table className="tl-detail-table">
              <tbody>
                {keys.map((k) => (
                  <tr key={k}>
                    <th>{k}</th>
                    <td>{details[k]}</td>
                  </tr>
                ))}
                <tr key="__observed">
                  <th>observed_at</th>
                  <td>{ev.observed_at}</td>
                </tr>
                <tr key="__precision">
                  <th>precision</th>
                  <td>{ev.precision}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function Detail(props: { t: CrashTimeline; lic: LicenseStatus | null; currency: string }) {
  const t = props.t;
  const canExport = store.licensed('postmortem_export');
  return (
    <div className="tl-detail-pane">
      <div className="tl-summary-header">
        <div>
          <div className="tl-title">
            {t.namespace}/<strong>{t.pod}</strong>
            {t.container ? <span className="muted"> · {t.container}</span> : null}
          </div>
          <div className="tl-sub">
            {t.owner_kind ? `${t.owner_kind}/${t.owner_name} · ` : ''}node {t.node || '—'}
            {t.restart_count > 0 ? ` · ${t.restart_count} restart(s)` : ''}
          </div>
        </div>
        <div className="tl-actions">
          <button className="btn" disabled={!canExport} onClick={() => store.exportPostmortem(t.id, 'markdown')}
            title={canExport ? 'Download a paste-ready Markdown postmortem' : 'Postmortem export needs a GPU Lens Pro licence'}>
            Export Markdown
          </button>
          <button className="btn" disabled={!canExport} onClick={() => store.exportPostmortem(t.id, 'json')}
            title={canExport ? 'Download the postmortem as JSON' : 'Postmortem export needs a GPU Lens Pro licence'}>
            JSON
          </button>
        </div>
      </div>

      <div className="tl-verdict">
        <Badge kind={rootCauseKind(t.likely_root_cause)}>{t.root_cause_label}</Badge>
        <span className="tl-strength" title="Evidence strength, not a probability (see ADR-002)">
          evidence: {t.root_cause_confidence}
        </span>
        {t.root_cause_rule_ref ? <code className="tl-rule">{t.root_cause_rule_ref}</code> : null}
      </div>
      <p className="tl-basis">{t.root_cause_basis}</p>

      <div className="tl-facts">
        <div><span>Started</span><strong>{clock(t.started_at)}</strong></div>
        <div><span>Crashed</span><strong>{clock(t.crash_time)}</strong></div>
        <div><span>Ran for</span><strong>{duration(t.run_seconds)}</strong></div>
        <div><span>Exit</span><strong>{t.exit_code === null || t.exit_code === undefined ? '—' : t.exit_code}{t.termination_reason ? ` (${t.termination_reason})` : ''}</strong></div>
        <div><span>GPUs</span><strong>{t.gpu_count > 0 ? `${t.gpu_count}× ${t.gpu_model || 'GPU'}` : 'not attributed'}</strong></div>
        <div>
          <span>Est. cost of lost run</span>
          <strong title={t.cost_basis || ''}>
            {t.estimated_wasted_cost_usd !== null && t.estimated_wasted_cost_usd !== undefined
              ? `${money(t.estimated_wasted_cost_usd, props.currency)} (estimate)`
              : 'unknown'}
          </strong>
        </div>
      </div>

      {t.gpu_uuids && t.gpu_uuids.length > 0 ? (
        <div className="tl-uuids">
          {t.gpu_uuids.map((u) => <code key={u}>{u}</code>)}
        </div>
      ) : null}

      {t.coverage_gaps && t.coverage_gaps.length > 0 ? (
        <div className="tl-gaps">
          <strong>This timeline may be incomplete</strong>
          <ul>{t.coverage_gaps.map((g, i) => <li key={'gap' + i}>{g}</li>)}</ul>
        </div>
      ) : null}

      <h4 className="tl-section">Correlated timeline</h4>
      {t.events && t.events.length > 0 ? (
        <ol className="tl-list">
          {t.events.map((ev) => <EventRow key={ev.id} ev={ev} crashISO={t.crash_time} />)}
        </ol>
      ) : (
        <p className="muted">No correlated events were recorded in this window.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------------------------

export function renderTimelines(props: { onOpenSimulation: () => void }) {
  const list = timeline.list;
  const lic = timeline.license;
  const f = timeline.filters;
  const currency = (timeline.burn && timeline.burn.currency) || 'USD';
  const canExtend = store.licensed('extended_retention');
  const nowMs = Date.now();

  if (!list && timeline.loading) {
    return <div className="panel"><div className="panel-title">Loading crash timelines…</div></div>;
  }
  if (!list) {
    return (
      <div className="panel">
        <div className="panel-title">Crash timelines are not available</div>
        <p className="muted" style={{ marginTop: '8px' }}>{timeline.error || 'The crash timeline has not been collected yet.'}</p>
        <button className="btn" style={{ marginTop: '12px' }} onClick={() => store.refreshTimelines(true)}>Retry</button>
      </div>
    );
  }

  const rows = (list.timelines || []).filter((t) => matchesQuery(t, f.q));

  return (
    <Fragment>
      {timeline.error ? <div className="banner banner-error">{timeline.error}</div> : null}
      {timeline.notice ? <div className="banner banner-ok">{timeline.notice}</div> : null}

      <div className="tl-toolbar">
        <input
          className="input tl-search"
          type="search"
          placeholder="Search pod, namespace, node, exit code…"
          value={f.q}
          onInput={(e: any) => store.setTimelineFilter({ q: e.target.value })}
        />
        <div className="tl-chips">
          {ROOT_CAUSE_CHIPS.map(([key, label]) => (
            <button
              key={key}
              className={'chip chip-btn' + (f.rootCause === key ? ' is-on' : '')}
              onClick={() => store.setTimelineFilter({ rootCause: key })}
            >
              {label}
            </button>
          ))}
        </div>
        <select className="input tl-select" value={f.namespace} onChange={(e: any) => store.setTimelineFilter({ namespace: e.target.value })}>
          <option value="all">All namespaces</option>
          {(list.namespaces || []).map((n) => <option key={n} value={n} selected={f.namespace === n}>{n}</option>)}
        </select>
        <select className="input tl-select" value={f.node} onChange={(e: any) => store.setTimelineFilter({ node: e.target.value })}>
          <option value="all">All nodes</option>
          {(list.nodes || []).map((n) => <option key={n} value={n} selected={f.node === n}>{n}</option>)}
        </select>
        <div className="tl-windows">
          {WINDOWS.map(([hours, label]) => {
            const locked = hours > 24 && !canExtend;
            return (
              <button
                key={label}
                className={'chip chip-btn' + (f.windowHours === hours ? ' is-on' : '') + (locked ? ' is-locked' : '')}
                disabled={locked}
                title={locked
                  ? 'Crash-timeline retention beyond 24 hours needs a GPU Lens Pro licence. Collection, all six rules and the live console are unaffected.'
                  : `Show crashes from the last ${label}`}
                onClick={() => store.setTimelineFilter({ windowHours: hours })}
              >
                {label}{locked ? ' · Pro' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {list.coverage_gaps && list.coverage_gaps.length > 0 ? (
        <div className="banner banner-warn">
          <strong>Some telemetry was missing in this window.</strong> Crash timelines drawn across it may be incomplete.
          <ul style={{ margin: '6px 0 0 18px' }}>{list.coverage_gaps.map((g, i) => <li key={'cg' + i}>{g}</li>)}</ul>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <Empty title={`All GPU workloads clean in the last ${f.windowHours >= 24 ? Math.round(f.windowHours / 24) + 'd' : f.windowHours + 'h'}`}>
          <p>
            No GPU workload crashed in this window. GPU Lens is holding {list.stored_events} timeline event(s)
            and keeps {Math.round(list.retention_hours)} hour(s) of history.
          </p>
          <p className="muted">
            Want to see what a crash looks like? The built-in simulation has a correlated XID 79 → exit 137 scenario
            that needs no GPUs.
          </p>
          <button className="btn" onClick={props.onOpenSimulation}>Open the simulation crash scenario →</button>
        </Empty>
      ) : (
        <div className="tl-split">
          <aside className="tl-rail">
            <div className="tl-rail-head">
              {rows.length} crash{rows.length === 1 ? '' : 'es'}
              {list.total > rows.length ? <span className="muted"> of {list.total}</span> : null}
            </div>
            <div className="tl-rail-list">
              {rows.map((t) => (
                <CrashCard key={t.id} row={t} selected={t.id === timeline.selectedID} currency={currency} nowMs={nowMs} />
              ))}
            </div>
          </aside>
          <section className="tl-pane">
            {timeline.detail
              ? <Detail t={timeline.detail} lic={lic} currency={currency} />
              : <div className="panel"><p className="muted">Select a crash to see its correlated timeline.</p></div>}
          </section>
        </div>
      )}
    </Fragment>
  );
}
