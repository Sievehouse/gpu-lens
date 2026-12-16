// Crash Timeline in the offline simulation.
//
// Same correlator, same renderer, same honest-precision rules as the live view — only the endpoint
// differs. If a fixture scenario carries no crash-timeline events, the view says so instead of pretending
// the cluster was clean.
import { h, Fragment, useEffect, useState } from '../jsx-runtime';
import { CrashTimeline, TimelineList, TimelineSummary } from './types';
import { Badge, clock, duration, Empty } from './ui';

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

function money(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : '$' + v.toFixed(2);
}

function offsetOf(occurredAt: string, crashISO: string, precision: string, uncertainty: number): string {
  const d = (new Date(occurredAt).getTime() - new Date(crashISO).getTime()) / 1000;
  const mag = Math.abs(d);
  if (mag < 1) return '0s CRASH';
  let body: string;
  if (mag < 90) body = `${d > 0 ? '+' : '−'}${Math.round(mag)}s`;
  else if (mag < 3600) body = `${d > 0 ? '+' : '−'}${(mag / 60).toFixed(1)}m`;
  else body = `${d > 0 ? '+' : '−'}${(mag / 3600).toFixed(1)}h`;
  if (precision === 'poll_bounded' && uncertainty >= 1) return `≈${body} (±${Math.round(uncertainty)}s)`;
  return body;
}

async function getJSON<T>(path: string): Promise<T> {
  const resp = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()) as T;
}

function SimEventRow(props: { ev: any; crashISO: string }) {
  const [open, setOpen] = useState(false);
  const ev = props.ev;
  const details = ev.details || {};
  const keys = Object.keys(details).sort();
  const isCrash = Math.abs(new Date(ev.occurred_at).getTime() - new Date(props.crashISO).getTime()) < 1000 && ev.source === 'container';
  return (
    <li className={'tl-row' + (isCrash ? ' tl-row-crash' : '')}>
      <div className="tl-marker" aria-hidden="true" />
      <div className="tl-offset">{offsetOf(ev.occurred_at, props.crashISO, ev.precision, ev.uncertainty_seconds)}</div>
      <div className="tl-body">
        <div className="tl-head">
          <span className={'tl-src tl-src-' + ev.source}>{ev.source}</span>
          <code className={'tl-code sev-' + ev.severity}>{ev.code}</code>
          <span className="tl-time">{clock(ev.occurred_at)}</span>
          {keys.length > 0 ? (
            <button className="tl-toggle" onClick={() => setOpen(!open)}>{open ? 'Hide detail' : 'Detail'}</button>
          ) : null}
        </div>
        <div className="tl-summary">{ev.summary}</div>
        {ev.precision === 'poll_bounded' && ev.uncertainty_seconds >= 1 ? (
          <div className="tl-precision">Found by a scrape: the exact moment is known only to within {Math.round(ev.uncertainty_seconds)}s.</div>
        ) : null}
        {open ? (
          <div className="tl-details">
            <table className="tl-detail-table">
              <tbody>{keys.map((k) => (<tr key={k}><th>{k}</th><td>{details[k]}</td></tr>))}</tbody>
            </table>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function renderSimTimelines(scenarioID: string) {
  const [list, setList] = useState<TimelineList | null>(null);
  const [detail, setDetail] = useState<CrashTimeline | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [err, setErr] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    setList(null);
    setDetail(null);
    setSelected('');
    getJSON<TimelineList>('/api/v1/timelines')
      .then((l) => {
        if (cancelled) return;
        setList(l);
        const rows = l.timelines || [];
        if (rows.length > 0) {
          setSelected(rows[0].id);
          getJSON<CrashTimeline>('/api/v1/timelines/' + encodeURIComponent(rows[0].id))
            .then((d) => { if (!cancelled) setDetail(d); })
            .catch(() => undefined);
        }
      })
      .catch((e) => { if (!cancelled) setErr(e?.message || 'Could not load crash timelines.'); });
    return () => { cancelled = true; };
  }, [scenarioID]);

  function open(id: string) {
    setSelected(id);
    setDetail(null);
    getJSON<CrashTimeline>('/api/v1/timelines/' + encodeURIComponent(id))
      .then(setDetail)
      .catch(() => setErr('Could not load that crash timeline.'));
  }

  if (err) return <div className="panel"><div className="panel-title">Crash timelines</div><p className="muted">{err}</p></div>;
  if (!list) return <div className="panel"><div className="panel-title">Loading crash timelines…</div></div>;

  const rows: TimelineSummary[] = list.timelines || [];
  if (rows.length === 0) {
    return (
      <Empty title="No GPU crashes in this scenario">
        <p>This simulation scenario carries no crash-timeline events.</p>
        <p className="muted">Pick <strong>Workload failure correlation</strong> or <strong>GPU crash timeline</strong> in the scenario banner above to see a full correlated crash.</p>
      </Empty>
    );
  }

  return (
    <div className="tl-split">
      <aside className="tl-rail">
        <div className="tl-rail-head">{rows.length} crash{rows.length === 1 ? '' : 'es'} in this scenario</div>
        <div className="tl-rail-list">
          {rows.map((t) => (
            <button key={t.id} className={'crash-card' + (t.id === selected ? ' is-selected' : '')} onClick={() => open(t.id)}>
              <div className="crash-card-top"><span className="crash-pod">{t.pod}</span></div>
              <div className="crash-ns">{t.namespace}</div>
              <div className="crash-chips">
                <Badge kind={rootCauseKind(t.likely_root_cause)}>{t.root_cause_label}</Badge>
                {t.exit_code !== null && t.exit_code !== undefined ? <span className="chip chip-exit">exit {t.exit_code}</span> : null}
              </div>
              <div className="crash-card-foot">
                <span>{t.gpu_count > 0 ? `${t.gpu_count}× ${t.gpu_model || 'GPU'}` : 'GPU not attributed'}</span>
                <span className="crash-cost">{money(t.estimated_wasted_cost_usd)}</span>
              </div>
            </button>
          ))}
        </div>
      </aside>
      <section className="tl-pane">
        {detail ? (
          <div className="tl-detail-pane">
            <div className="tl-summary-header">
              <div>
                <div className="tl-title">{detail.namespace}/<strong>{detail.pod}</strong></div>
                <div className="tl-sub">
                  {detail.owner_kind ? `${detail.owner_kind}/${detail.owner_name} · ` : ''}node {detail.node || '—'}
                </div>
              </div>
              <div className="tl-actions">
                <a className="btn" href={`/api/v1/timelines/${encodeURIComponent(detail.id)}/export?format=markdown`} target="_blank" rel="noopener">Export Markdown</a>
                <a className="btn" href={`/api/v1/timelines/${encodeURIComponent(detail.id)}/export?format=json`} target="_blank" rel="noopener">JSON</a>
              </div>
            </div>
            <div className="tl-verdict">
              <Badge kind={rootCauseKind(detail.likely_root_cause)}>{detail.root_cause_label}</Badge>
              <span className="tl-strength">evidence: {detail.root_cause_confidence}</span>
              {detail.root_cause_rule_ref ? <code className="tl-rule">{detail.root_cause_rule_ref}</code> : null}
            </div>
            <p className="tl-basis">{detail.root_cause_basis}</p>
            <div className="tl-facts">
              <div><span>Started</span><strong>{clock(detail.started_at)}</strong></div>
              <div><span>Crashed</span><strong>{clock(detail.crash_time)}</strong></div>
              <div><span>Ran for</span><strong>{duration(detail.run_seconds)}</strong></div>
              <div><span>Exit</span><strong>{detail.exit_code ?? '—'}{detail.termination_reason ? ` (${detail.termination_reason})` : ''}</strong></div>
              <div><span>GPUs</span><strong>{detail.gpu_count > 0 ? `${detail.gpu_count}× ${detail.gpu_model || 'GPU'}` : 'not attributed'}</strong></div>
              <div><span>Est. cost of lost run</span><strong title={detail.cost_basis || ''}>{detail.estimated_wasted_cost_usd !== null && detail.estimated_wasted_cost_usd !== undefined ? `${money(detail.estimated_wasted_cost_usd)} (estimate)` : 'unknown'}</strong></div>
            </div>
            {detail.gpu_uuids && detail.gpu_uuids.length > 0 ? (
              <div className="tl-uuids">{detail.gpu_uuids.map((u) => <code key={u}>{u}</code>)}</div>
            ) : null}
            {detail.coverage_gaps && detail.coverage_gaps.length > 0 ? (
              <div className="tl-gaps">
                <strong>This timeline may be incomplete</strong>
                <ul>{detail.coverage_gaps.map((g, i) => <li key={'g' + i}>{g}</li>)}</ul>
              </div>
            ) : null}
            <h4 className="tl-section">Correlated timeline</h4>
            <ol className="tl-list">
              {(detail.events || []).map((ev) => <SimEventRow key={ev.id} ev={ev} crashISO={detail.crash_time} />)}
            </ol>
          </div>
        ) : (
          <div className="panel"><p className="muted">Loading…</p></div>
        )}
      </section>
    </div>
  );
}
