// Crash Timeline workspace — the hero view of the live console.
//
// Master/detail: the crash list on the left, the selected crash on the right (verdict, facts, a swimlane of
// GPU / container / Kubernetes events on one time axis, and the event table). The pieces are shared with the
// simulation in crashview.tsx, so both draw the same thing from the same rules.
import { h, Fragment } from '../jsx-runtime';
import * as store from './store';
import { timeline } from './store';
import { TimelineSummary } from './types';
import { CrashCard, CrashDetail } from './crashview';

const ROOT_CAUSE_CHIPS: [string, string][] = [
  ['all', 'All'],
  ['gpu_hardware_fault', 'GPU fault'],
  ['container_oom_killed', 'Out of memory'],
  ['kubernetes_eviction_or_node_failure', 'Evicted'],
  ['application_or_cuda_error', 'App error'],
];

const WINDOWS: [number, string][] = [
  [24, 'Last 24 hours'],
  [24 * 7, 'Last 7 days'],
  [24 * 30, 'Last 30 days'],
  [24 * 90, 'Last 90 days'],
];

function matchesQuery(t: TimelineSummary, q: string): boolean {
  if (!q.trim()) return true;
  const hay = `${t.pod} ${t.namespace} ${t.node} ${t.root_cause_label} ${t.termination_reason || ''} ${t.exit_code ?? ''}`.toLowerCase();
  return hay.includes(q.trim().toLowerCase());
}

function windowLabel(hours: number): string {
  return hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} hours`;
}

export function renderTimelines(props: { onOpenSimulation: () => void }) {
  const list = timeline.list;
  const f = timeline.filters;
  const currency = (timeline.burn && timeline.burn.currency) || 'USD';
  const canExtend = store.licensed('extended_retention');
  const canExport = store.licensed('postmortem_export');

  if (!list && timeline.loading) {
    return <div className="card card-pad"><p className="muted">Loading crash timelines…</p></div>;
  }
  if (!list) {
    return (
      <div className="card card-pad">
        <h2 className="card-title">Crash timelines are not available</h2>
        <p className="muted">{timeline.error || 'The crash timeline has not been collected yet.'}</p>
        <button className="btn" onClick={() => store.refreshTimelines(true)}>Retry</button>
      </div>
    );
  }

  const rows = (list.timelines || []).filter((t) => matchesQuery(t, f.q));
  const namespaces = list.namespaces || [];
  const nodes = list.nodes || [];

  return (
    <Fragment>
      {timeline.error ? <div className="note note-error">{timeline.error}</div> : null}
      {timeline.notice ? <div className="note note-ok">{timeline.notice}</div> : null}

      <div className="toolbar">
        <label className="sr-only" for="crash-search">Search crashes</label>
        <input
          id="crash-search"
          className="input toolbar-search"
          type="search"
          placeholder="Search pod, namespace, node or exit code"
          value={f.q}
          onInput={(e: any) => store.setTimelineFilter({ q: e.target.value })}
        />
        <div className="segmented" role="group" aria-label="Root cause">
          {ROOT_CAUSE_CHIPS.map(([key, label]) => (
            <button
              key={key}
              className={'segmented-item' + (f.rootCause === key ? ' active' : '')}
              aria-pressed={f.rootCause === key ? 'true' : 'false'}
              onClick={() => store.setTimelineFilter({ rootCause: key })}
            >
              {label}
            </button>
          ))}
        </div>
        {namespaces.length > 1 ? (
          <select className="input" aria-label="Namespace" value={f.namespace} onChange={(e: any) => store.setTimelineFilter({ namespace: e.target.value })}>
            <option value="all">All namespaces</option>
            {namespaces.map((n) => <option key={n} value={n} selected={f.namespace === n}>{n}</option>)}
          </select>
        ) : null}
        {nodes.length > 1 ? (
          <select className="input" aria-label="Node" value={f.node} onChange={(e: any) => store.setTimelineFilter({ node: e.target.value })}>
            <option value="all">All nodes</option>
            {nodes.map((n) => <option key={n} value={n} selected={f.node === n}>{n}</option>)}
          </select>
        ) : null}
        <select
          className="input"
          aria-label="Time window"
          title={canExtend ? 'How far back to look' : 'History beyond 24 hours needs a GPU Lens Pro licence. Collection, all six rules and the live console are unaffected.'}
          onChange={(e: any) => store.setTimelineFilter({ windowHours: Number(e.target.value) })}
        >
          {WINDOWS.map(([hours, label]) => {
            const locked = hours > 24 && !canExtend;
            return (
              <option key={label} value={String(hours)} selected={f.windowHours === hours} disabled={locked}>
                {label}{locked ? ' (Pro)' : ''}
              </option>
            );
          })}
        </select>
      </div>

      {list.coverage_gaps && list.coverage_gaps.length > 0 ? (
        <details className="note note-gap">
          <summary>
            Some telemetry was missing in this window ({list.coverage_gaps.length} gap{list.coverage_gaps.length === 1 ? '' : 's'}), so a crash
            drawn across it may be incomplete.
          </summary>
          <ul>{list.coverage_gaps.map((g, i) => <li key={'cg' + i}>{g}</li>)}</ul>
        </details>
      ) : null}

      {rows.length === 0 ? (
        <div className="card empty-card">
          <h2 className="card-title">No GPU workload crashed in the last {windowLabel(f.windowHours)}</h2>
          <p className="muted">
            GPU Lens is holding {list.stored_events} timeline event{list.stored_events === 1 ? '' : 's'} and keeps {Math.round(list.retention_hours)} hours of history.
            {(list.total || 0) > 0 && f.q ? ' Clear the search to see every crash.' : ''}
          </p>
          <div className="option-row">
            <div>
              <strong>See what a crash looks like</strong>
              <span>The demo has a GPU fault (XID 79) and an out-of-memory crash side by side. No GPU needed.</span>
            </div>
            <button className="btn" onClick={props.onOpenSimulation}>Open the demo</button>
          </div>
        </div>
      ) : (
        <div className="crash-split">
          <div className="crash-list" aria-label="Crashes">
            <div className="crash-list-head">
              {rows.length} crash{rows.length === 1 ? '' : 'es'}
              {list.total > rows.length ? <span className="muted"> of {list.total}</span> : null}
            </div>
            {rows.map((t) => (
              <CrashCard key={t.id} row={t} selected={t.id === timeline.selectedID} currency={currency} onSelect={() => store.selectTimeline(t.id)} />
            ))}
          </div>
          {timeline.detail ? (
            <CrashDetail
              t={timeline.detail}
              currency={currency}
              actions={
                <Fragment>
                  <button
                    className="btn btn-primary"
                    disabled={!canExport}
                    onClick={() => store.exportPostmortem(timeline.detail!.id, 'markdown')}
                    title={canExport ? 'Download a paste-ready Markdown postmortem' : 'Postmortem export needs a GPU Lens Pro licence'}
                  >
                    Export postmortem{canExport ? null : <span className="pro-tag">Pro</span>}
                  </button>
                  <button
                    className="btn"
                    disabled={!canExport}
                    onClick={() => store.exportPostmortem(timeline.detail!.id, 'json')}
                    title={canExport ? 'Download the postmortem as JSON' : 'Postmortem export needs a GPU Lens Pro licence'}
                  >
                    JSON
                  </button>
                </Fragment>
              }
            />
          ) : (
            <div className="card card-pad"><p className="muted">Select a crash to see its timeline.</p></div>
          )}
        </div>
      )}
    </Fragment>
  );
}
