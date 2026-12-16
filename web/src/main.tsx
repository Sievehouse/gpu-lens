import { h, Fragment, mountApp } from './jsx-runtime';
import { App } from './App';
import { LiveConsole } from './live/LiveConsole';
import { initMode, isLive, setLive } from './mode';
import { initTheme } from './theme';

const rootEl = document.getElementById('root');
if (rootEl) {
  initTheme();
  initMode();
  mountApp(() => (isLive() ? <LiveConsole onExit={() => setLive(false)} /> : <App />), rootEl);
}
