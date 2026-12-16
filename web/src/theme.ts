// Paper (light, default) and ink (dark) themes. The choice is remembered per browser.
// The theme is pure CSS on <html data-theme="...">, so no component DOM changes between themes.
// The switch lives in the top bar's "more" menu (see shell.tsx); nothing floats over the page.
import { requestRender } from './jsx-runtime';

export type Theme = 'light' | 'dark';
// A new key, so every visitor first sees the paper (day) theme once; after that their own choice sticks.
const KEY = 'gpulens-theme-v3';

function read(): Theme {
  try {
    const v = window.localStorage.getItem(KEY);
    if (v === 'dark' || v === 'light') return v;
  } catch {
    /* storage can be unavailable; fall through */
  }
  return 'light';
}

export function applyTheme(t: Theme) {
  document.documentElement.setAttribute('data-theme', t);
}

export function currentTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function initTheme() {
  applyTheme(read());
}

export function chooseTheme(t: Theme) {
  try {
    window.localStorage.setItem(KEY, t);
  } catch {
    /* ignore */
  }
  applyTheme(t);
  requestRender();
}

/** The menu entry that switches to the other theme. */
export function themeMenuItem(): { label: string; onClick: () => void } {
  const next: Theme = currentTheme() === 'light' ? 'dark' : 'light';
  return {
    label: next === 'dark' ? 'Switch to dark theme' : 'Switch to light theme',
    onClick: () => chooseTheme(next),
  };
}
