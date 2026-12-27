// Crash timeline building blocks shared by the live console (TimelineView) and the simulation (SimTimelineView).
//
// Two conventions are load-bearing here:
//
//  1. Every list row and every expandable event carries a stable `key`. The JSX runtime keys component hook
//     state by position in the tree unless a key is present (see childPathSegment in jsx-runtime), so without
//     one an expanded detail row would jump to a different event the moment a filter changes.
//
//  2. Times are drawn with the precision the pipeline really has (ADR-007). An event found by a scrape is marked
//     "≈" in the table, gets a shaded error bar on the swimlane, and the footnote under the chart states the
//     bound per source ("GPU ±5 s, Kubernetes ±15 s"). The bound is said once per crash, not on every row, but
//     it is never dropped: each "≈" cell also carries it in its tooltip.
import { h, Fragment, useState } from '../jsx-runtime';
import { CrashTimeline, TimelineEvent, TimelineSummary } from './types';
import { Badge, clock, duration } from './ui';

/** Maps a root cause to one of the existing status tokens, so both themes keep working. */
export function rootCauseKind(rc: string): string {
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

export function money(v: number | null | undefined, currency = 'USD'): string {
  if (v === null || v === undefined) return '—';
  return (currency === 'USD' ? '$' : '') + v.toFixed(2);
}

const SOURCE_LABEL: Record<string, string> = { gpu: 'GPU', container: 'Container', kubernetes: 'Kubernetes' };

function bounded(ev: TimelineEvent): boolean {
  return ev.precision === 'poll_bounded' && ev.uncertainty_seconds >= 1;
}

function offsetSeconds(ev: TimelineEvent, crashISO: string): number {
  return (Date.parse(ev.occurred_at) - Date.parse(crashISO)) / 1000;
}

/** "−4m 12s", "+11s", "−1h 05m". */
function fmtOffset(sec: number): string {
  const mag = Math.abs(sec);
  const sign = sec > 0 ? '+' : '−';
  if (mag < 1) return '0';
  if (mag < 60) return `${sign}${Math.round(mag)}s`;
  if (mag < 3600) {
    const m = Math.floor(mag / 60);
    const s = Math.round(mag - m * 60);
    return s ? `${sign}${m}m ${s}s` : `${sign}${m}m`;
  }
  const hh = Math.floor(mag / 3600);
  const mm = Math.round((mag - hh * 3600) / 60);
  return `${sign}${hh}h ${String(mm).padStart(2, '0')}m`;
}

export function isCrashEvent(ev: TimelineEvent, crashISO: string): boolean {
  return ev.source === 'container' && Math.abs(offsetSeconds(ev, crashISO)) < 1;
}

function offsetLabel(ev: TimelineEvent, crashISO: string): string {
  if (isCrashEvent(ev, crashISO)) return '0 · crash';
  const body = fmtOffset(offsetSeconds(ev, crashISO));
  return bounded(ev) ? '≈ ' + body : body;
}

// ---------------------------------------------------------------------------------------------
// Crash list
// ---------------------------------------------------------------------------------------------

export function CrashCard(props: { row: TimelineSummary; selected: boolean; currency: string; onSelect: () => void }) {
  const t = props.row;
  return (
    <button
      className={'crash-item' + (props.selected ? ' is-selected' : '')}
      onClick={props.onSelect}
      aria-pressed={props.selected ? 'true' : 'false'}
      title={`${t.namespace}/${t.pod} — ${t.root_cause_label}`}
    >
      <span className="crash-item-top">
        <Badge kind={rootCauseKind(t.likely_root_cause)}>{t.root_cause_label}</Badge>
        <span className="crash-item-time">{clock(t.crash_time)}</span>
      </span>
      <span className="crash-item-pod">{t.pod}</span>
      <span className="crash-item-foot">
        <span>{t.namespace}{t.node ? ' · ' + t.node : ''}</span>
        <span className="crash-item-cost" title={t.estimated_wasted_cost_usd === null || t.estimated_wasted_cost_usd === undefined ? 'No hourly rate is configured for this GPU model' : 'Estimated cost of the lost run'}>
          {t.estimated_wasted_cost_usd === null || t.estimated_wasted_cost_usd === undefined ? '—' : '≈ ' + money(t.estimated_wasted_cost_usd, props.currency)}
        </span>
      </span>
      {t.exit_code !== null && t.exit_code !== undefined || t.anchor === 'stall' || t.has_coverage_gaps ? (
        <span className="crash-item-chips">
          {t.exit_code !== null && t.exit_code !== undefined ? <span className="chip chip-exit">exit {t.exit_code}</span> : null}
          {t.anchor === 'stall' ? <span className="chip">stall</span> : null}
          {t.has_coverage_gaps ? <span className="chip chip-gap" title="Part of this window was not observed">partial</span> : null}
        </span>
      ) : null}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Swimlane: one lane per layer, one shared time axis, a line at the crash
// ---------------------------------------------------------------------------------------------

const LANES: [string, string][] = [
  ['gpu', 'GPU'],
  ['container', 'Container'],
  ['kubernetes', 'Kubernetes'],
];

const STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];

function niceStep(range: number): number {
  for (const s of STEPS) if (range / s <= 7) return s;
  return STEPS[STEPS.length - 1];
}

function fmtTick(sec: number): string {
  if (Math.abs(sec) < 0.5) return 'crash';
  const sign = sec > 0 ? '+' : '−';
  const mag = Math.abs(sec);
  if (mag < 60) return `${sign}${mag}s`;
  if (mag < 3600) return `${sign}${+(mag / 60).toFixed(1)}m`;
  return `${sign}${+(mag / 3600).toFixed(1)}h`;
}

function fmtSpan(sec: number): string {
  const mag = Math.abs(sec);
  if (mag < 60) return `${Math.round(mag)} s`;
  if (mag < 3600) return `${+(mag / 60).toFixed(1)} min`;
  return `${+(mag / 3600).toFixed(1)} h`;
}

interface Mark {
  ev: TimelineEvent;
  off: number;
  pct: number;
  crash: boolean;
}

interface LabelGroup {
  codes: string[];
  firstPct: number;
  lastPct: number;
  sev: string;
}

const SEV_RANK: Record<string, number> = { critical: 2, warning: 1, info: 0 };

/** Labels past this point of the track are drawn to the left of their marker so they stay inside it. */
const RIGHT_ANCHOR_PCT = 72;
/** Estimated label width per character, in % of the track, plus a little air. Generous on purpose. */
const CHAR_PCT = 1.0;
const LABEL_PAD = 1.5;

function labelSpan(text: string, firstPct: number, lastPct: number): [number, number] {
  const w = text.length * CHAR_PCT;
  return firstPct > RIGHT_ANCHOR_PCT ? [lastPct - w, lastPct] : [firstPct, firstPct + w];
}

/** Merges labels whose estimated spans would overlap, whichever side of their marker they are drawn on. */
function groupLabels(marks: Mark[]): LabelGroup[] {
  const out: LabelGroup[] = [];
  for (const m of marks) {
    const g = out.length ? out[out.length - 1] : null;
    if (g) {
      const prev = labelSpan(labelText(g), g.firstPct, g.lastPct);
      const mine = labelSpan(m.ev.code, m.pct, m.pct);
      if (mine[0] < prev[1] + LABEL_PAD && mine[1] > prev[0] - LABEL_PAD) {
        if (g.codes.indexOf(m.ev.code) < 0) g.codes.push(m.ev.code);
        g.lastPct = m.pct;
        if ((SEV_RANK[m.ev.severity] || 0) > (SEV_RANK[g.sev] || 0)) g.sev = m.ev.severity;
        continue;
      }
    }
    out.push({ codes: [m.ev.code], firstPct: m.pct, lastPct: m.pct, sev: m.ev.severity });
  }
  return out;
}

function labelText(g: LabelGroup): string {
  return g.codes.length > 3 ? `${g.codes.slice(0, 2).join(' · ')} +${g.codes.length - 2}` : g.codes.join(' · ');
}

export function Swimlane(props: { t: CrashTimeline }) {
  const t = props.t;
  const evs = t.events || [];
  if (evs.length === 0) return null;
  const crashISO = t.crash_time;

  let lo = -60;
  let hi = 30;
  for (const ev of evs) {
    const o = offsetSeconds(ev, crashISO);
    const u = bounded(ev) ? ev.uncertainty_seconds : 0;
    lo = Math.min(lo, o - u);
    hi = Math.max(hi, o + u);
  }
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  if (hi <= 0) hi = step;
  const span = hi - lo;
  const pct = (s: number) => ((s - lo) / span) * 100;

  const ticks: number[] = [];
  for (let s = lo; s <= hi + 1e-6; s += step) ticks.push(s);
  if (ticks.indexOf(0) < 0) ticks.push(0);

  return (
    <div className="swimlane" role="img" aria-label={`Crash timeline chart: ${evs.length} events across GPU, container and Kubernetes, from ${fmtSpan(lo)} before to ${fmtSpan(hi)} after the crash`}>
      <div className="sl-labels" aria-hidden="true">
        {LANES.map(([k, label]) => <div className="sl-lane-label" key={k}>{label}</div>)}
        <div className="sl-axis-spacer" />
      </div>
      <div className="sl-track">
        {LANES.map(([k]) => {
          const marks: Mark[] = evs
            .filter((ev) => ev.source === k)
            .map((ev) => {
              const off = offsetSeconds(ev, crashISO);
              return { ev, off, pct: pct(off), crash: isCrashEvent(ev, crashISO) };
            })
            .sort((a, b) => a.pct - b.pct);
          const groups = groupLabels(marks);
          return (
            <div className="sl-lane" key={k}>
              {marks.map((m) => {
                const u = bounded(m.ev) ? m.ev.uncertainty_seconds : 0;
                return (
                  <Fragment key={m.ev.id}>
                    {u > 0 ? (
                      <span
                        className={'sl-err sev-' + m.ev.severity}
                        style={{ left: pct(m.off - u) + '%', width: Math.max(0.6, pct(m.off + u) - pct(m.off - u)) + '%' }}
                      />
                    ) : null}
                    <span
                      className={'sl-dot sev-' + m.ev.severity + (m.crash ? ' sl-dot-crash' : '')}
                      style={{ left: m.pct + '%' }}
                      title={`${m.ev.code} · ${clock(m.ev.occurred_at)}${u > 0 ? ` (±${Math.round(u)} s)` : ''} · ${m.ev.summary}`}
                    />
                  </Fragment>
                );
              })}
              {groups.map((g, i) => {
                const right = g.firstPct > RIGHT_ANCHOR_PCT;
                const style = right ? { right: Math.max(0, 100 - g.lastPct) + '%' } : { left: g.firstPct + '%' };
                return (
                  <span key={'lbl' + i} className={'sl-label sev-' + g.sev + (right ? ' sl-label-right' : '')} style={style}>
                    {labelText(g)}
                  </span>
                );
              })}
            </div>
          );
        })}
        <div className="sl-axis">
          {ticks.map((s, i) => {
            const first = i === 0;
            const last = s === hi;
            const cls = 'sl-tick' + (s === 0 ? ' sl-tick-crash' : '') + (first ? ' sl-tick-first' : last ? ' sl-tick-last' : '');
            return <span key={'t' + s} className={cls} style={first ? { left: '0%' } : last ? { right: '0%' } : { left: pct(s) + '%' }}>{fmtTick(s)}</span>;
          })}
        </div>
        <span className="sl-crashline" style={{ left: pct(0) + '%' }} aria-hidden="true" />
      </div>
    </div>
  );
}

/** "Times marked ≈ were found by polling: GPU ±5 s, Kubernetes ±15 s." */
function precisionNote(evs: TimelineEvent[]): string {
  const worst: Record<string, number> = {};
  for (const ev of evs) {
    if (!bounded(ev)) continue;
    worst[ev.source] = Math.max(worst[ev.source] || 0, ev.uncertainty_seconds);
  }
  const parts = LANES.filter(([k]) => worst[k]).map(([k, label]) => `${label} ±${Math.round(worst[k])} s`);
  if (parts.length === 0) return 'Every time here came straight from its source, so none is approximate.';
  return `Times marked ≈ were found by polling, so they are known only to within ${parts.join(', ')}. The shaded bars on the chart show that range.`;
}

// ---------------------------------------------------------------------------------------------
// Event table
// ---------------------------------------------------------------------------------------------

function EventRow(props: { ev: TimelineEvent; crashISO: string }) {
  const [open, setOpen] = useState(false);
  const ev = props.ev;
  const crash = isCrashEvent(ev, props.crashISO);
  const details = ev.details || {};
  const keys = Object.keys(details).sort();
  const u = bounded(ev) ? Math.round(ev.uncertainty_seconds) : 0;
  return (
    <Fragment>
      <tr className={'ev-row' + (crash ? ' ev-crash' : '')}>
        <td className="ev-when" title={u ? `Found by a scrape: known only to within ±${u} s` : 'Exact time reported by the source'}>
          {offsetLabel(ev, props.crashISO)}
        </td>
        <td className="ev-clock" title={`occurred ${ev.occurred_at} · observed ${ev.observed_at}`}>{clock(ev.occurred_at)}</td>
        <td><span className={'src-chip src-' + ev.source + (ev.severity === 'critical' ? ' is-critical' : '')}>{SOURCE_LABEL[ev.source] || ev.source}</span></td>
        <td className="ev-what">
          <code className={'ev-code sev-' + ev.severity}>{ev.code}</code>
          <span>{ev.summary}</span>
        </td>
        <td className="ev-more">
          {keys.length > 0 ? (
            <button className="link-btn" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)}>
              {open ? 'Hide' : 'Details'}
            </button>
          ) : null}
        </td>
      </tr>
      {open ? (
        <tr className="ev-detail">
          <td colSpan={5}>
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
                  <td>{ev.precision}{u ? ` (±${u} s)` : ''}</td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

// ---------------------------------------------------------------------------------------------
// Detail pane
// ---------------------------------------------------------------------------------------------

export function CrashDetail(props: { t: CrashTimeline; currency: string; actions?: any }) {
  const t = props.t;
  const evs = t.events || [];
  const kind = rootCauseKind(t.likely_root_cause);
  const gpus = t.gpu_count > 0 ? `${t.gpu_count}× ${t.gpu_model || 'GPU'}` : 'GPU not attributed';
  return (
    <section className="crash-detail">
      <div className="crash-head">
        <div className="crash-head-text">
          <h2 className="crash-title">
            <span className="muted">{t.namespace}/</span>{t.pod}
            {t.container ? <span className="muted"> · {t.container}</span> : null}
          </h2>
          <p className="crash-sub">
            {t.owner_kind ? `${t.owner_kind} ${t.owner_name} · ` : ''}{t.node || 'node unknown'} · {gpus}
            {t.gpu_uuids && t.gpu_uuids.length ? ` (${t.gpu_uuids.join(', ')})` : ''}
            {t.restart_count > 0 ? ` · ${t.restart_count} restart${t.restart_count === 1 ? '' : 's'}` : ''}
          </p>
        </div>
        {props.actions ? <div className="crash-actions">{props.actions}</div> : null}
      </div>

      <div className={'verdict verdict-' + kind}>
        <div className="verdict-line">
          <span className="verdict-label">{t.root_cause_label}</span>
          <span className="verdict-strength" title="Evidence strength, not a probability (see ADR-002)">Evidence: {t.root_cause_confidence}</span>
          {t.root_cause_rule_ref ? <code className="verdict-rule">{t.root_cause_rule_ref}</code> : null}
        </div>
        <p className="verdict-basis">{t.root_cause_basis}</p>
      </div>

      <div className="facts">
        <div><span>Started</span><strong>{clock(t.started_at)}</strong></div>
        <div><span>Crashed</span><strong>{clock(t.crash_time)}</strong></div>
        <div><span>Ran for</span><strong>{duration(t.run_seconds)}</strong></div>
        <div><span>Exit</span><strong>{t.exit_code === null || t.exit_code === undefined ? '—' : t.exit_code}{t.termination_reason ? ` (${t.termination_reason})` : ''}</strong></div>
        <div>
          <span>Lost run, est.</span>
          <strong title={t.cost_basis || 'No hourly rate is configured for this GPU model'}>
            {t.estimated_wasted_cost_usd === null || t.estimated_wasted_cost_usd === undefined ? 'unknown' : '≈ ' + money(t.estimated_wasted_cost_usd, props.currency)}
          </strong>
        </div>
      </div>

      {t.coverage_gaps && t.coverage_gaps.length > 0 ? (
        <details className="note note-gap">
          <summary>This timeline may be incomplete: {t.coverage_gaps.length} gap{t.coverage_gaps.length === 1 ? '' : 's'} in the telemetry</summary>
          <ul>{t.coverage_gaps.map((g, i) => <li key={'gap' + i}>{g}</li>)}</ul>
        </details>
      ) : null}

      {evs.length > 0 ? (
        <Fragment>
          <div className="crash-section">
            <h3>Timeline</h3>
            <Swimlane t={t} />
            <p className="crash-footnote">{precisionNote(evs)}</p>
          </div>
          <div className="table-scroll">
            <table className="ev-table">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '15%' }}>When</th>
                  <th scope="col" style={{ width: '12%' }}>Clock</th>
                  <th scope="col" style={{ width: '14%' }}>Source</th>
                  <th scope="col">What happened</th>
                  <th scope="col" style={{ width: '9%' }}><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                {evs.map((ev) => <EventRow key={ev.id} ev={ev} crashISO={t.crash_time} />)}
              </tbody>
            </table>
          </div>
        </Fragment>
      ) : (
        <p className="muted crash-section">No correlated events were recorded in this window.</p>
      )}
    </section>
  );
}
