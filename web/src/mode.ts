// Switches between Go Live (the default view) and the simulated demo (?view=demo). Both draw the same app shell
// (shell.tsx); the switch itself is a button in that shell's top bar.
import { requestRender } from './jsx-runtime';

let liveMode = true;

export function isLive(): boolean {
  return liveMode;
}

function syncUrl() {
  try {
    const u = new URL(window.location.href);
    if (liveMode) u.searchParams.delete('view');
    else {
      u.searchParams.set('view', 'demo');
      u.searchParams.delete('live_tab');
    }
    window.history.replaceState(null, '', u.toString());
  } catch {
    /* ignore */
  }
}

export function setLive(on: boolean) {
  if (liveMode === on) return;
  liveMode = on;
  syncUrl();
  window.scrollTo(0, 0);
  requestRender();
}

export function initMode() {
  try {
    // Go Live opens first; ?view=demo opens the simulation. (Old ?view=live links keep working.)
    liveMode = new URLSearchParams(window.location.search).get('view') !== 'demo';
  } catch {
    liveMode = true;
  }
}
