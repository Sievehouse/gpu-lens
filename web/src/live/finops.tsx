// FinOps money layer: the burn KPI strip and the licence drawer.
//
// Honesty rules the existing capacity calculator already follows, kept here:
//   - "estimate" stays on the tile, not buried in a tooltip.
//   - A GPU with no configured rate is counted and named, never costed as zero.
//   - Reserved or owned hardware has no marginal cost when idle; the strip says so.
import { h, Fragment, useState } from '../jsx-runtime';
import * as store from './store';
import { timeline } from './store';
import { BurnReport, LicenseStatus } from './types';

function money(v: number | null | undefined, currency = 'USD'): string {
  if (v === null || v === undefined) return '—';
  return (currency === 'USD' ? '$' : '') + v.toFixed(2);
}

/** The GPU burn & waste KPI strip, shown on Command Center and Capacity. */
export function BurnStrip(props: { burn: BurnReport | null }) {
  const [openCard, setOpenCard] = useState(false);
  const b = props.burn;
  if (!b || !b.enabled) return null;

  const cur = b.currency || 'USD';
  const models = b.rate_card ? Object.keys(b.rate_card).sort() : [];

  return (
    <div className="burn-strip">
      <div className="burn-tile">
        <span className="burn-label">Idle GPU burn <em>(estimate)</em></span>
        <strong className="burn-value">{money(b.idle_burn_per_hour, cur)}<small>/hr</small></strong>
        <span className="burn-sub">{money(b.idle_burn_per_month, cur)}/mo projected · {b.idle_gpus} of {b.allocated_gpus} allocated GPU(s)</span>
      </div>
      <div className="burn-tile">
        <span className="burn-label">Crashed run waste <em>(estimate)</em></span>
        <strong className="burn-value">{money(b.crashed_run_waste_usd, cur)}</strong>
        <span className="burn-sub">
          {b.crashed_runs_counted} crash(es) in {Math.round(b.crash_window_hours)}h
          {b.crashed_runs_unpriced > 0 ? ` · ${b.crashed_runs_unpriced} not costed` : ''}
        </span>
      </div>
      <div className="burn-tile">
        <span className="burn-label">Top namespace by crash cost</span>
        <strong className="burn-value burn-value-sm">{b.top_wasting_namespace || '—'}</strong>
        <span className="burn-sub">{b.top_wasting_namespace ? money(b.top_wasting_namespace_usd, cur) : 'no costed crashes in this window'}</span>
      </div>
      <div className="burn-tile burn-tile-note">
        <button className="btn btn-quiet" onClick={() => setOpenCard(!openCard)} aria-expanded={openCard ? 'true' : 'false'}>
          {openCard ? 'Hide rate card' : 'Rate card'}
        </button>
        {b.unpriced_gpus > 0 ? (
          <span className="burn-warn" title={(b.unpriced_models || []).join(', ')}>
            {b.unpriced_gpus} GPU(s) have no rate and are excluded
          </span>
        ) : null}
      </div>
      {openCard ? (
        <div className="burn-card">
          <table className="tl-detail-table">
            <tbody>
              {models.map((m) => (
                <tr key={m}>
                  <th>{m}</th>
                  <td>{money(b.rate_card ? b.rate_card[m] : null, cur)}/GPU-hr</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="burn-caveats">
            {(b.caveats || []).map((c, i) => <li key={'cav' + i}>{c}</li>)}
          </ul>
          <p className="muted">Change these under <code>pricing.gpu_hourly_rates</code> in the config file.</p>
        </div>
      ) : null}
    </div>
  );
}

/** Compact plan badge for the top bar. */
export function PlanBadge(props: { lic: LicenseStatus | null; onOpen: () => void }) {
  const l = props.lic;
  const tier = l ? l.tier : 'free';
  const label = tier === 'free' ? 'Free' : tier === 'pro' ? 'Pro' : 'Enterprise';
  const warn = !!l && (l.expired || l.over_node_limit);
  return (
    <button
      className={'plan-badge plan-' + tier + (warn ? ' plan-warn' : '')}
      onClick={props.onOpen}
      title={l ? l.reason : 'Licence status'}
    >
      {label}
      {warn ? ' !' : ''}
    </button>
  );
}

/** The licence panel: status, limits and how to apply a key. No popups, no dead buttons. */
export function renderLicensePanel() {
  const l: LicenseStatus | null = timeline.license;
  if (!l) {
    return (
      <div className="panel">
        <div className="panel-title">Licence</div>
        <p className="muted" style={{ marginTop: '8px' }}>Licence status has not been read yet.</p>
        <button className="btn" style={{ marginTop: '12px' }} onClick={() => store.refreshTimelines(true)}>Check now</button>
      </div>
    );
  }
  const features = Object.keys(l.features || {}).sort();
  return (
    <div className="panel">
      <div className="panel-title">
        Licence — {l.tier === 'free' ? 'Free' : l.tier === 'pro' ? 'Pro' : 'Enterprise'}
      </div>
      <p style={{ marginTop: '8px' }}>{l.reason}</p>

      {l.expired ? (
        <div className="banner banner-warn" style={{ marginTop: '10px' }}>
          This licence has expired. Collection, all six rules, the live console and the 24-hour crash timeline
          are unaffected — only the licensed features are switched off.
        </div>
      ) : null}
      {l.over_node_limit ? (
        <div className="banner banner-warn" style={{ marginTop: '10px' }}>
          This instance sees {l.nodes_observed} GPU node(s), above the {l.max_nodes} this licence covers.
          Nothing has been switched off: GPU Lens reports the overage and leaves monitoring alone.
        </div>
      ) : null}

      <table className="kv" style={{ marginTop: '12px' }}>
        <tbody>
          {l.org ? <tr key="org"><th>Organization</th><td>{l.org}</td></tr> : null}
          {l.license_id ? <tr key="id"><th>Licence id</th><td><code>{l.license_id}</code></td></tr> : null}
          <tr key="src"><th>Key source</th><td>{l.source === 'none' ? 'none set' : l.source}</td></tr>
          {l.expires_at ? (
            <tr key="exp">
              <th>Expires</th>
              <td>{new Date(l.expires_at).toISOString().slice(0, 10)}
                {l.days_remaining !== null && l.days_remaining !== undefined && !l.expired ? ` (${l.days_remaining} day(s) left)` : ''}</td>
            </tr>
          ) : null}
          <tr key="nodes"><th>GPU nodes</th><td>{l.nodes_observed} observed{l.max_nodes > 0 ? ` · ${l.max_nodes} licensed` : ''}</td></tr>
          <tr key="clusters"><th>Clusters</th><td>{l.max_clusters}</td></tr>
          <tr key="ret"><th>Timeline retention</th><td>{l.retention_days} day(s)</td></tr>
        </tbody>
      </table>

      <h4 style={{ marginTop: '16px' }}>Features</h4>
      <ul className="feature-list">
        {features.map((f) => (
          <li key={f} className={l.features[f] ? 'feat-on' : 'feat-off'}>
            <span className="feat-mark">{l.features[f] ? '✓' : '–'}</span>
            {(l.feature_labels && l.feature_labels[f]) || f}
          </li>
        ))}
      </ul>

      {l.upgrade_hint ? (
        <div className="license-hint">
          <h4>Applying a key</h4>
          <p>{l.upgrade_hint}</p>
          <pre className="code-block">{'GPULENS_LICENSE_KEY=gpulens-… ./gpulens\n\n# or, from a Kubernetes Secret:\n./gpulens -license-key-file /etc/gpulens/license.key'}</pre>
          <p className="muted">
            Verification is an offline Ed25519 signature check. GPU Lens never contacts a licence server,
            and a bad key never stops the console: the instance runs Free and says why.
          </p>
        </div>
      ) : null}
    </div>
  );
}
