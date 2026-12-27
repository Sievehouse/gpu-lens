// "Go Live" console. The simulated demo (App.tsx) draws the same shell (shell.tsx); nothing here changes its data.
import { h, Fragment, useState, useEffect } from '../jsx-runtime';
import * as store from './store';
import { live } from './store';
import { Incident } from '../types';
import { renderCapacityTab, renderIncidentDetailTab, renderIncidentsTab, renderRulesTab } from '../App';
import { download, num } from './ui';
import { GPUFilters, renderCommandCenter, renderGPUs, renderHost, renderPreflight, verdictClass } from './views_a';
import {
  ConnDraft, buildConfigPatch, draftFromConfig, renderActivity, renderConnections, renderSources, renderThresholds, renderWorkloads,
} from './views_b';
import { renderAlerting, renderFleet, renderPersistence, viewerBanner } from './views_c';
import { renderTimelines } from './TimelineView';
import { BurnStrip, PlanBadge, renderLicensePanel } from './finops';
import { BrandMark, MenuItem, NavGroup, PageHead, SeverityChip, Shell, SubNav } from '../shell';
import { themeMenuItem } from '../theme';

// Every view the console can show. The sidebar groups some of them under one entry: Sources holds the source
// status, the checks, host vitals and connections; Rules & thresholds holds both. Old ?live_tab= links keep working.
const VIEWS = ['command', 'timelines', 'fleet', 'preflight', 'gpus', 'incidents', 'capacity', 'workloads', 'sources', 'host', 'connections', 'thresholds', 'activity', 'rules', 'license'];

const SOURCES_VIEWS: [string, string][] = [
  ['sources', 'Status'],
  ['preflight', 'Checks'],
  ['host', 'Host vitals'],
  ['connections', 'Connections'],
];

const RULES_VIEWS: [string, string][] = [
  ['thresholds', 'Thresholds'],
  ['rules', 'Rules'],
];

function initialTab(): string {
  try {
    const t = new URLSearchParams(window.location.search).get('live_tab') || '';
    return VIEWS.indexOf(t) >= 0 ? t : 'command';
  } catch {
    return 'command';
  }
}

export function LiveConsole(props: { onExit: () => void }) {
  const [tab, setTabRaw] = useState<string>(initialTab());
  const [gpuFilters, setGpuFilters] = useState<GPUFilters>({ q: '', node: 'all', sort: 'index', status: 'all' });
  const [openGpu, setOpenGpu] = useState<string>('');
  const [sev, setSev] = useState('all');
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Incident | null>(null);
  const [incView, setIncView] = useState<string>('queue');
  const [conn, setConn] = useState<ConnDraft | null>(null);
  const [thDraft, setThDraft] = useState<Record<string, string>>({});
  const [actFilter, setActFilter] = useState('all');

  function setTab(t: string) {
    setTabRaw(t);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('live_tab', t);
      window.history.replaceState(null, '', u.toString());
    } catch {
      /* non-critical */
    }
  }

  useEffect(() => {
    store.enter();
    return () => store.leave();
  }, []);

  // The crash feed is fetched separately from the 2-second state poll: it changes rarely and the state
  // payload is already large. Same pattern the Fleet tab uses.
  store.timeline.focus = tab === 'timelines';
  useEffect(() => {
    void store.refreshTimelines(tab === 'timelines' || tab === 'license');
  }, [tab]);
  useEffect(() => {
    const id = window.setInterval(() => void store.refreshTimelines(false), 10000);
    return () => window.clearInterval(id);
  }, []);

  const s = live.state;
  live.fleetFocus = tab === 'fleet';

  // Seed the connection form once the first state arrives (and again whenever the server config changes underneath us).
  const cfgKey = s ? JSON.stringify(s.config) : '';
  useEffect(() => {
    if (s) setConn(draftFromConfig(s.config));
  }, [cfgKey]);

  if (!s) {
    return (
      <div className="boot">
        <div className="card empty-card">
          <BrandMark />
          <h1 className="card-title">{live.error ? 'Cannot reach the GPU Lens backend' : 'Going live…'}</h1>
          <p className="muted">
            {live.error || 'Starting collection and checking every telemetry source (host, NVIDIA driver, DCGM, Prometheus, Kubernetes).'}
          </p>
          <div className="row-gap">
            <button className="btn" onClick={() => store.refresh()}>Retry</button>
            <button className="btn" onClick={props.onExit}>Open demo scenarios</button>
          </div>
        </div>
      </div>
    );
  }

  if (!s.status.supported) {
    return (
      <div className="boot">
        <div className="card empty-card">
          <BrandMark />
          <h1 className="card-title">Go Live is switched off</h1>
          <p className="muted">{s.status.unsupported_reason || 'The live console is disabled in this build.'}</p>
          <div className="row-gap"><button className="btn" onClick={props.onExit}>Open demo scenarios</button></div>
        </div>
      </div>
    );
  }

  const ov = s.overview;
  const canOperate = s.status.can_operate !== false;
  const fleetOn = !!(live.fleet && live.fleet.enabled);
  const hasWorkloads = (s.pods && s.pods.length > 0) || (store.timeline.list ? store.timeline.list.total > 0 : false);
  // A standalone GPU host (README path C/D) has no pods, so a crash feed can never populate there. Promoting an
  // always-empty Crashes entry would be worse than not showing it (see the nav below).
  const incidents: Incident[] = (ov && ov.active_incidents) || [];
  const running = s.status.state === 'running';
  const stale = running && live.lastFetchAt > 0 && Date.now() - live.lastFetchAt > Math.max(8000, s.status.interval_seconds * 4000);
  const filteredIncidents = incidents.filter((inc) => {
    if (sev !== 'all' && inc.severity !== sev) return false;
    if (cat !== 'all' && inc.category !== cat) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      const hay = `${inc.title} ${inc.summary} ${inc.rule_id} ${(inc.affected_resources || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const openIncident = (inc: Incident) => {
    setSelected(inc);
    setIncView('detail');
    setTab('incidents');
  };
  const selectedNow = selected ? incidents.find((i) => i.fingerprint === selected.fingerprint) || selected : incidents[0] || null;

  async function saveConn() {
    if (!conn || !s) return;
    const patch = buildConfigPatch(conn, s.config);
    if (await store.saveConfig(patch)) setConn(null);
  }
  async function applyThresholds() {
    const o: Record<string, number> = {};
    for (const k of Object.keys(thDraft)) {
      const v = thDraft[k];
      if (v !== '' && !Number.isNaN(Number(v)) && Number(v) !== s!.thresholds[k]) o[k] = Number(v);
    }
    if (Object.keys(o).length && (await store.saveThresholds(o, false))) setThDraft({});
  }
  async function resetThresholds() {
    if (await store.saveThresholds(null, true)) setThDraft({});
  }

  const pf = s.preflight;
  const counts = (ov && ov.active_incident_counts) || { critical: 0, warning: 0, inconclusive: 0 };
  const connected = s.sources.filter((x) => x.state === 'connected' || x.state === 'degraded').length;
  const enabled = s.sources.filter((x) => x.enabled).length;
  const crashTotal = store.timeline.list ? store.timeline.list.total : 0;
  const noGpuYet = s.gpus.length === 0 && s.status.tick > 0;
  const cluster = (ov && ov.cluster_name) || s.status.hostname;

  const nav: NavGroup[] = [
    {
      label: 'Monitor',
      items: [
        { key: 'command', label: 'Overview' },
        ...(hasWorkloads || tab === 'timelines'
          ? [{ key: 'timelines', label: 'Crashes', count: crashTotal || null, tone: (crashTotal > 0 ? 'critical' : '') as any }]
          : []),
        { key: 'incidents', label: 'Incidents', count: incidents.length || null, tone: (counts.critical ? 'critical' : counts.warning ? 'warning' : '') as any },
        { key: 'gpus', label: 'GPUs', count: s.gpus.length || null },
        ...(fleetOn || tab === 'fleet' ? [{ key: 'fleet', label: 'Fleet', count: live.fleet ? live.fleet.totals.members : null }] : []),
      ],
    },
    {
      label: 'Plan',
      items: [
        { key: 'capacity', label: 'Capacity' },
        { key: 'workloads', label: 'Workloads', count: s.pods && s.pods.length ? s.pods.length : null },
      ],
    },
    {
      label: 'Setup',
      items: [
        { key: 'sources', label: 'Sources', count: `${connected} of ${enabled}`, tone: (connected < enabled ? 'warning' : '') as any, also: SOURCES_VIEWS.map((x) => x[0]) },
        { key: 'thresholds', label: 'Rules & thresholds', also: RULES_VIEWS.map((x) => x[0]) },
        { key: 'activity', label: 'Activity log' },
        { key: 'license', label: 'Licence' },
      ],
    },
  ];

  let title = '';
  let sub: any = null;
  let body: any = null;
  switch (tab) {
    case 'command':
      title = 'Overview';
      sub = `${cluster} · ${s.gpus.length} GPU${s.gpus.length === 1 ? '' : 's'} · read-only`;
      body = (
        <div className="stack">
          {crashTotal > 0 ? (
            <div className="attention">
              <p>
                <strong>{crashTotal} GPU workload{crashTotal === 1 ? '' : 's'} crashed in the last {store.timeline.filters.windowHours >= 48 ? `${Math.round(store.timeline.filters.windowHours / 24)} days` : `${store.timeline.filters.windowHours} hours`}.</strong>{' '}
                Each one has its GPU, container and Kubernetes events lined up on one timeline.
              </p>
              <button className="btn btn-primary" onClick={() => setTab('timelines')}>Review crashes</button>
            </div>
          ) : null}
          {!noGpuYet ? (
            <div className={`health-banner ${verdictClass(pf.verdict)}`}>
              <div>
                <div className="health-line">
                  <span className={`badge ${verdictClass(pf.verdict)}`}>{pf.verdict}</span>
                  <strong>{pf.verdict_text}</strong>
                </div>
                {ov && s.gpus.length > 0 ? <div className="lv-note">{ov.fleet_health_headline}</div> : null}
              </div>
            </div>
          ) : null}
          {renderCommandCenter(live, s, setTab, props.onExit)}
          {!noGpuYet ? <BurnStrip burn={store.timeline.burn} /> : null}
        </div>
      );
      break;
    case 'timelines':
      title = 'Crashes';
      sub = 'GPU workloads that exited, with their GPU, container and Kubernetes events on one timeline';
      body = renderTimelines({ onOpenSimulation: props.onExit });
      break;
    case 'license':
      title = 'Licence';
      body = renderLicensePanel();
      break;
    case 'fleet':
      title = 'Fleet';
      sub = 'Every GPU Lens instance this one can see';
      body = renderFleet(live);
      break;
    case 'gpus':
      title = 'GPUs';
      body = renderGPUs(live, s, gpuFilters, setGpuFilters, openGpu, setOpenGpu);
      break;
    case 'incidents':
      title = 'Incidents';
      sub = 'What the six deterministic rules found this cycle';
      body = (
        <div>
          <SubNav items={[['queue', `Queue (${incidents.length})`], ['detail', 'Detail']]} active={incView} onChange={setIncView} />
          {incView === 'queue'
            ? renderIncidentsTab(filteredIncidents, sev, setSev, cat, setCat, query, setQuery, openIncident)
            : renderIncidentDetailTab(selectedNow, incidents, setSelected)}
          {incidents.length === 0 && s.gpus.length === 0 && (
            <div className="blindspot-box"><strong>No telemetry, no verdict.</strong> The incident list is empty because no GPU is reporting — not because the fleet is healthy.</div>
          )}
        </div>
      );
      break;
    case 'capacity':
      title = 'Capacity';
      body = ov && ov.capacity_summary && s.gpus.length ? (
        <div className="stack">
          <BurnStrip burn={store.timeline.burn} />
          {renderCapacityTab(ov.capacity_summary)}
        </div>
      ) : (
        <div className="card empty-card"><h2 className="card-title">Capacity needs GPU telemetry</h2><p className="muted">Capacity math runs as soon as a source reports GPUs.</p></div>
      );
      break;
    case 'workloads':
      title = 'Workloads';
      body = renderWorkloads(s);
      break;
    case 'sources':
    case 'preflight':
    case 'host':
    case 'connections': {
      title = 'Sources';
      sub = 'Where GPU Lens reads telemetry from. Every request it makes is read-only.';
      let inner: any = null;
      if (tab === 'sources') inner = renderSources(s, () => store.recheck(), live.busy);
      else if (tab === 'preflight') inner = renderPreflight(live, s, () => store.recheck());
      else if (tab === 'host') inner = renderHost(live, s);
      else inner = conn
        ? (
          <div>
            {renderConnections(s, conn, setConn, saveConn, () => setConn(draftFromConfig(s.config)), live.busy)}
            {renderAlerting(s, canOperate, live.busy, () => store.testAlerts())}
            {renderPersistence(s)}
          </div>
        )
        : <div className="card card-pad"><p className="muted">Loading…</p></div>;
      body = (
        <div>
          <SubNav items={SOURCES_VIEWS} active={tab} onChange={setTab} />
          {inner}
        </div>
      );
      break;
    }
    case 'thresholds':
    case 'rules':
      title = 'Rules & thresholds';
      sub = 'Six deterministic rules. Change a threshold here; the rules themselves are fixed.';
      body = (
        <div>
          <SubNav items={RULES_VIEWS} active={tab} onChange={setTab} />
          {tab === 'thresholds'
            ? renderThresholds(s, thDraft, setThDraft, applyThresholds, resetThresholds, live.busy, canOperate)
            : renderRulesTab(s.rules || [])}
        </div>
      );
      break;
    case 'activity':
      title = 'Activity log';
      body = renderActivity(live, s, actFilter, setActFilter);
      break;
    default:
      body = null;
  }

  const runtimeLine = `${s.status.runtime} v${s.status.version} · ${s.status.hostname} · cycle ${s.status.tick} · every ${s.status.interval_seconds}s` +
    (s.status.last_tick_duration_ms ? ` · last cycle ${num(s.status.last_tick_duration_ms, 0)} ms` : '');
  const statusKind = !running ? 'is-paused' : stale ? 'is-stalled' : noGpuYet ? 'is-nodata' : 'is-live';
  const statusText = !running ? 'Paused' : stale ? 'Stalled' : noGpuYet ? 'Live · no GPU data' : `Live · every ${s.status.interval_seconds}s`;

  const menu: MenuItem[] = [
    running
      ? { label: 'Pause collection', onClick: () => store.stop(), disabled: live.busy !== '' || !canOperate, title: canOperate ? '' : 'Viewer role: read-only' }
      : { label: 'Resume collection', onClick: () => store.start(), disabled: live.busy !== '' },
    { label: 'Export snapshot (JSON)', onClick: () => download(`gpu-lens-live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, store.exportSnapshot()) },
    themeMenuItem(),
    { label: 'Open demo scenarios', onClick: props.onExit },
  ];

  return (
    <Shell
      context={
        fleetOn && live.fleet && live.fleet.members.length > 1 ? (
          <select
            className="input app-select"
            aria-label="GPU Lens instance"
            title="Jump to another GPU Lens instance in this fleet"
            onChange={(e: any) => {
              const m = (live.fleet ? live.fleet.members : []).find((x) => x.name === e.target.value);
              if (m && m.kind === 'peer' && m.url && m.url.indexOf('http') === 0) window.open(m.url, '_blank', 'noopener');
            }}
          >
            {(live.fleet ? live.fleet.members : []).map((m) => (
              <option key={m.name} value={m.name} selected={m.kind === 'local'}>
                {m.name}{m.kind === 'local' ? ' (this instance)' : ''}{m.license_limited ? ' · Pro' : ''}
              </option>
            ))}
          </select>
        ) : (
          <span className="app-cluster" title="Cluster or host this console reads from">{cluster}</span>
        )
      }
      status={
        <Fragment>
          <span className={'status-pill ' + statusKind} title={runtimeLine}><span className="status-dot" />{statusText}</span>
          {s.status.emulated ? <span className="tag tag-lab" title="The connected endpoints are the GPU Lens Live Lab emulator, not real hardware">Synthetic test lab</span> : null}
        </Fragment>
      }
      actions={
        <Fragment>
          <SeverityChip critical={counts.critical} warning={counts.warning} inconclusive={counts.inconclusive} onClick={() => setTab('incidents')} />
          <PlanBadge lic={store.timeline.license} onOpen={() => setTab('license')} />
          {s.status.auth_enabled ? (
            <span className="app-user" title="Signed in with HTTP basic authentication">{s.status.user} ({s.status.role})</span>
          ) : null}
          <button className="btn" disabled={live.busy !== '' || !canOperate} title={canOperate ? 'Check every source again now' : 'Viewer role: read-only'} onClick={() => store.recheck()}>
            {live.busy === 'recheck' ? 'Checking…' : 'Re-check'}
          </button>
        </Fragment>
      }
      menu={menu}
      nav={nav}
      active={tab}
      onNav={setTab}
      navFooter={<button className="nav-demo" onClick={props.onExit}>Try a demo scenario →</button>}
      notices={
        <Fragment>
          {viewerBanner(s)}
          {s.status.emulated && (
            <div className="lv-emulated">
              <b>Synthetic data.</b> The connected DCGM and Kubernetes endpoints are the GPU Lens <span className="mono">Live Lab</span> emulator, not real
              hardware. Everything is computed live, but these GPUs do not exist.
            </div>
          )}
          {live.error && (
            <div className="lv-alert error">
              <span><b>Connection problem:</b> {live.error}</span>
              <button className="btn" onClick={() => store.clearMessages()}>Dismiss</button>
            </div>
          )}
          {live.notice && (
            <div className="lv-alert ok">
              <span>{live.notice}</span>
              <button className="btn" onClick={() => store.clearMessages()}>Dismiss</button>
            </div>
          )}
          {!running && (
            <div className="lv-alert warn">
              <span><b>Collection is not running.</b> {s.status.state_reason || 'Press Resume to start collecting again.'}</span>
              <button className="btn btn-primary" onClick={() => store.start()}>Resume</button>
            </div>
          )}
        </Fragment>
      }
      footer={
        <Fragment>
          Read-only by construction: every request GPU Lens makes to your infrastructure is a GET/HEAD or an allow-listed nvidia-smi / amd-smi query.
          {s.alerts && s.alerts.enabled ? ' Alerts are POSTed only to the destinations configured at startup.' : ''}
          <span className="app-footer-meta">{runtimeLine}{ov ? ` · ${ov.data_mode}` : ''}</span>
        </Fragment>
      }
    >
      <PageHead title={title} sub={sub} />
      {body}
    </Shell>
  );
}
