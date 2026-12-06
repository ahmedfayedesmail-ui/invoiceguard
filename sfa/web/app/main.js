// Boot: the route table, the navigation, and nothing else. Page logic lives in pages/, components in components/.
import { el, clear } from './components/dom.js';
import { createRouter } from './router.js';
import { mountShell } from './components/shell.js';
import * as home from './pages/home.js';
import * as findings from './pages/findings.js';
import * as check from './pages/check.js';
import * as data from './pages/data.js';
import * as casePage from './pages/case.js';
import * as notFound from './pages/not-found.js';

// The Process explorer owns its container and draws into it after the router has put it in the page, because the
// surface it draws is a full-height canvas with its own scroll, not a document that flows.
const processRoute = async () => {
  const m = await import('./pages/process.js');
  const host = el('div', { class: 'process-host' });
  requestAnimationFrame(() => m.mount(host));
  return host;
};
// The engine-backed process evidence view stays reachable: it is the same event data the explorer will read once the two
// are wired, and it carries the evidence file a person can take away.
const processEvidenceRoute = async (ctx) => { const m = await import('./pages/process-evidence.js'); return await m.render(ctx); };

const ROUTES = [
  { path: '/', title: 'What we found', render: findings.render },
  { path: '/home', title: 'Overview', render: home.render },
  { path: '/check', title: 'Check a file', render: check.render },
  { path: '/data', title: 'Load data', render: data.render },
  { path: '/process', title: 'Process explorer', render: processRoute },
  { path: '/process-evidence', title: 'Process evidence', render: processEvidenceRoute },
  { path: '/case', title: 'Cases behind a finding', render: casePage.render },
  { path: '*', title: '', render: notFound.render },
];

const view = document.getElementById('view');
const rail = document.getElementById('rail');
const topbar = document.getElementById('topbar');
const tabbar = document.getElementById('tabbar');
const shell = mountShell({ rail, topbar, tabbar, onNavigate: (path) => { location.hash = path; } });
const nav = document.createElement('nav'); // the router marks the current route here; the rail renders the model itself

const router = createRouter({
  routes: ROUTES,
  view,
  nav,
  onError: (e, path) => el('div', { class: 'card' }, el('h2', { text: 'This page did not load' }), el('p', { class: 'muted', text: String(e?.message ?? e) }), el('p', { class: 'small muted', text: 'Address: ' + path })),
});

const draw = () => { const path = location.hash.replace(/^#/, '') || '/'; shell.render(path); };
window.addEventListener('hashchange', draw);
draw();
router.render();
