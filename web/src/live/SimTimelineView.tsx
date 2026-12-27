// Crash Timeline in the offline simulation.
//
// Same correlator, same renderer (crashview.tsx), same honest-precision rules as the live view — only the
// endpoint differs. If a fixture scenario carries no crash-timeline events, the view says so instead of
// pretending the cluster was clean.
import { h, Fragment, useEffect, useState } from '../jsx-runtime';
import { CrashTimeline, TimelineList, TimelineSummary } from './types';
import { CrashCard, CrashDetail } from './crashview';

async function getJSON<T>(path: string): Promise<T> {
  const resp = await fetch(path, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()) as T;
}

/** A component (not a render function) so its hooks belong to it, not to whichever view draws it. */
export function SimTimelines(props: { scenarioID: string; onPickScenario?: () => void }) {
  const [list, setList] = useState<TimelineList | null>(null);
  const [detail, setDetail] = useState<CrashTimeline | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [err, setErr] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    setList(null);
    setDetail(null);
    setSelected('');
    setErr('');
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
  }, [props.scenarioID]);

  function open(id: string) {
    setSelected(id);
    setDetail(null);
    getJSON<CrashTimeline>('/api/v1/timelines/' + encodeURIComponent(id))
      .then(setDetail)
      .catch(() => setErr('Could not load that crash timeline.'));
  }

  if (err) return <div className="card card-pad"><h2 className="card-title">Crash timelines</h2><p className="muted">{err}</p></div>;
  if (!list) return <div className="card card-pad"><p className="muted">Loading crash timelines…</p></div>;

  const rows: TimelineSummary[] = list.timelines || [];
  if (rows.length === 0) {
    return (
      <div className="card empty-card">
        <h2 className="card-title">No GPU crashes in this scenario</h2>
        <p className="muted">
          This scenario has no crash-timeline events. Pick <strong>GPU Crash Timeline</strong> or <strong>Workload failure correlation</strong> in
          the scenario menu at the top to see a full correlated crash.
        </p>
      </div>
    );
  }

  return (
    <div className="crash-split">
      <div className="crash-list" aria-label="Crashes">
        <div className="crash-list-head">{rows.length} crash{rows.length === 1 ? '' : 'es'} in this scenario</div>
        {rows.map((t) => (
          <CrashCard key={t.id} row={t} selected={t.id === selected} currency="USD" onSelect={() => open(t.id)} />
        ))}
      </div>
      {detail ? (
        <CrashDetail
          t={detail}
          currency="USD"
          actions={
            <Fragment>
              <a className="btn btn-primary" href={`/api/v1/timelines/${encodeURIComponent(detail.id)}/export?format=markdown`} target="_blank" rel="noopener">Export postmortem</a>
              <a className="btn" href={`/api/v1/timelines/${encodeURIComponent(detail.id)}/export?format=json`} target="_blank" rel="noopener">JSON</a>
            </Fragment>
          }
        />
      ) : (
        <div className="card card-pad"><p className="muted">Loading…</p></div>
      )}
    </div>
  );
}
