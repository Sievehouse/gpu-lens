// The app shell shared by the live console and the simulation: a slim top bar and a grouped sidebar.
//
// Both modes used to draw their own masthead, tab strip and floating buttons. One shell keeps them looking
// like one product, puts every global action in one place (the top bar and its "more" menu), and leaves the
// page body to the view. Nothing in here fetches data; callers pass what to show.
import { h, Fragment, useState, useEffect } from './jsx-runtime';

export interface NavItem {
  key: string;
  label: string;
  /** Shown on the right of the item; null hides it. */
  count?: number | string | null;
  /** Tints the count when it needs attention. */
  tone?: 'critical' | 'warning' | '';
  /** Keeps the item highlighted when one of these view keys is open (sub-pages and detail views). */
  also?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export interface MenuItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}

/** The product mark. favicon.svg is the GPU Lens logo tile, served from web/public. */
export function BrandMark() {
  return (
    <div className="app-brand">
      <img src="/favicon.svg" width="28" height="28" alt="" />
      <span>GPU Lens</span>
    </div>
  );
}

/** One button for "how bad is it right now", on every page. Hidden when nothing is open. */
export function SeverityChip(props: { critical: number; warning: number; inconclusive?: number; onClick: () => void }) {
  const c = props.critical || 0;
  const w = props.warning || 0;
  const i = props.inconclusive || 0;
  if (c + w + i === 0) return <span className="sev-chip sev-ok">No open incidents</span>;
  const kind = c > 0 ? 'is-critical' : w > 0 ? 'is-warning' : 'is-info';
  const parts: any[] = [];
  if (c > 0) parts.push(<b key="c">{c} critical</b>);
  if (w > 0) parts.push(<span key="w">{parts.length ? '· ' : ''}{w} warning</span>);
  if (i > 0) parts.push(<span key="i">{parts.length ? '· ' : ''}{i} inconclusive</span>);
  return (
    <button className={'sev-chip ' + kind} onClick={props.onClick} title="Open the incident queue">
      {parts}
    </button>
  );
}

const DOTS = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
);

function MoreMenu(props: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest && t.closest('.app-menu')) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="app-menu">
      <button
        className="icon-btn"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open ? 'true' : 'false'}
        onClick={() => setOpen(!open)}
      >
        {DOTS}
      </button>
      {open ? (
        <div className="app-menu-list" role="menu">
          {props.items.map((m) => (
            <button
              key={m.label}
              role="menuitem"
              disabled={!!m.disabled}
              title={m.title || ''}
              onClick={() => {
                setOpen(false);
                m.onClick();
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Shell(props: {
  /** Cluster name, cluster switcher or scenario picker, right of the brand. */
  context: any;
  /** Live / paused / demo status. */
  status: any;
  /** Severity chip, plan badge and the one or two buttons that matter on every page. */
  actions: any;
  menu: MenuItem[];
  nav: NavGroup[];
  active: string;
  onNav: (key: string) => void;
  navFooter?: any;
  /** Strips that must be seen before the page: errors, emulated data, viewer role. */
  notices?: any;
  footer?: any;
  children?: any;
}) {
  return (
    <div className="app-shell">
      <header className="app-top">
        <BrandMark />
        <span className="app-divider" aria-hidden="true" />
        <div className="app-context">{props.context}</div>
        <div className="app-status">{props.status}</div>
        <div className="app-spacer" />
        <div className="app-actions">
          {props.actions}
          <MoreMenu items={props.menu} />
        </div>
      </header>
      <div className="app-body">
        <nav className="app-nav" aria-label="Main">
          <div className="app-nav-inner">
          {props.nav.map((g) => (
            <div className="nav-group" key={g.label}>
              <div className="nav-group-label">{g.label}</div>
              {g.items.map((it) => {
                const on = props.active === it.key || (it.also || []).indexOf(props.active) >= 0;
                return (
                  <button
                    key={it.key}
                    className={'nav-item' + (on ? ' active' : '')}
                    aria-current={on ? 'page' : undefined}
                    onClick={() => props.onNav(it.key)}
                  >
                    <span>{it.label}</span>
                    {it.count !== null && it.count !== undefined && it.count !== '' ? (
                      <span className={'nav-count' + (it.tone ? ' ' + it.tone : '')}>{it.count}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
          {props.navFooter ? <div className="nav-footer">{props.navFooter}</div> : null}
          </div>
        </nav>
        <main className="app-main">
          {props.notices ? <div className="app-notices">{props.notices}</div> : null}
          {props.children}
          {props.footer ? <div className="app-footer">{props.footer}</div> : null}
        </main>
      </div>
    </div>
  );
}

/** Page heading: title, one line of context, and an optional control on the right. */
export function PageHead(props: { title: string; sub?: any; right?: any }) {
  return (
    <div className="page-head">
      <div>
        <h1 className="page-title">{props.title}</h1>
        {props.sub ? <p className="page-sub">{props.sub}</p> : null}
      </div>
      {props.right ? <div className="page-head-right">{props.right}</div> : null}
    </div>
  );
}

/** Tabs inside one page (Sources: status, checks, host, connections). */
export function SubNav(props: { items: [string, string][]; active: string; onChange: (k: string) => void }) {
  return (
    <div className="subnav" role="tablist">
      {props.items.map(([k, label]) => (
        <button
          key={k}
          role="tab"
          aria-selected={props.active === k ? 'true' : 'false'}
          className={'subnav-item' + (props.active === k ? ' active' : '')}
          onClick={() => props.onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
