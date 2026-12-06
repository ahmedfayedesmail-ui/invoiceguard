// The shell: rail, breadcrumb, frame. Ported from the design foundation (prototype/app.js, rail() and topbar()) into the
// product, and built only from the foundation's tokens and components.
//
// Two rules from the foundation that this file has to keep, because they are acceptance properties and not style choices:
// a nav entry that is not built says so rather than pretending, and every count printed in the frame is the count of what
// the surface behind it opens.
import { el } from './dom.js';
import { groupsFor, forRoute, byId } from '../model/capabilities.js';

const ICONS = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  queue: 'M3 6h11M3 12h11M3 18h7M17 16l2 2 4-4',
  process: 'M6 3v12M18 6a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM18 6a9 9 0 01-9 12',
  variants: 'M12 2l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
  conformance: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  cases: 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 13h8M8 17h5',
  clients: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87',
  rules: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  sources: 'M21 5c0 1.7-4 3-9 3S3 6.7 3 5s4-3 9-3 9 1.3 9 3zM3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3',
  workspace: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
  audit: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
  data: 'M4 4h16v6H4zM4 14h16v6H4z',
  check: 'M20 6L9 17l-5-5',
  search: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.35-4.35',
  info: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01',
  layers: 'M12 2l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 17l9 5 9-5',
  chevronRight: 'M9 18l6-6-6-6',
  panel: 'M3 3h18v18H3zM9 3v18',
};

const svg = (name, size = 15) => {
  const d = ICONS[name];
  if (!d) return null;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.7');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d); s.append(p);
  return s;
};

// The rail is a render of the registry (model/capabilities.js), never a list kept here. A hidden capability renders
// nothing: no greyed item, no "soon". The rail therefore ships short and grows.
const navCounts = new Map();
const navNodes = new Map();
export function setNavCount(id, n) {
  if (n === null || n === undefined) navCounts.delete(id); else navCounts.set(id, n);
  paintCount(id);
}
function paintCount(id) {
  const b = navNodes.get(id); if (!b) return;
  b.querySelectorAll('.nav-count').forEach((e) => e.remove());
  const n = navCounts.get(id);
  if (typeof n === 'number' && n > 0) b.append(el('span', { class: 'nav-count', text: String(n), 'aria-label': n + ' items' }));
}

// A route that is not in the registry is still shown, as its own breadcrumb, rather than pretending it sits under a
// capability it does not belong to.
const PLACE = {
  '/check': { group: 'InvoiceGuard', label: 'Check a file', id: 'sources' },
  '/home': { group: 'InvoiceGuard', label: 'Overview', id: 'findings' },
  '/process-evidence': { group: 'InvoiceGuard', label: 'Process evidence', id: 'process' },
  // The drill is a page of its own under what we found, and it carries a query naming the finding, so the place is
  // resolved from the path without the query. A page that is not in the registry is never called "Not found": it has a
  // name here, and the page itself may name it further.
  '/case': { group: 'InvoiceGuard', label: 'Case', id: 'findings' },
};
const placeFor = (path) => {
  const bare = String(path || '').split('?')[0].split('#')[0] || '/';
  const c = forRoute(bare);
  if (c) return { group: 'InvoiceGuard', label: c.label, id: c.id };
  return PLACE[bare] || { group: 'InvoiceGuard', label: 'Not found', id: null };
};

/** The mode lives on <html> and in localStorage, so it survives a route change and a reload. */
export function currentMode() { return document.documentElement.dataset.mode === 'advanced' ? 'advanced' : 'simple'; }
export function setMode(mode, onNavigate) {
  const m = mode === 'advanced' ? 'advanced' : 'simple';
  document.documentElement.dataset.mode = m;
  try { localStorage.setItem('ig.mode', m); } catch {}
  window.dispatchEvent(new CustomEvent('ig:mode', { detail: m }));
  return m;
}
try { const saved = localStorage.getItem('ig.mode'); if (saved) document.documentElement.dataset.mode = saved; } catch {}

function modeSwitch(onChange) {
  const wrap = el('div', { class: 'mode-switch', role: 'group', 'aria-label': 'Mode' });
  for (const m of ['simple', 'advanced']) {
    const b = el('button', { class: 'mode-btn', type: 'button', 'data-mode': m, 'aria-pressed': String(currentMode() === m) }, el('span', { text: m === 'simple' ? 'Simple' : 'Advanced' }));
    b.addEventListener('click', () => { setMode(m); onChange && onChange(); });
    wrap.append(b);
  }
  return wrap;
}

export function mountShell({ rail, topbar, tabbar, onNavigate }) {
  const state = { collapsed: false, density: 'comfortable' };
  const render = (path) => {
    const place = placeFor(path);
    const mode = document.documentElement.dataset.mode === 'advanced' ? 'advanced' : 'simple';
    rail.replaceChildren();
    const brand = el('div', { class: 'rail-brand' },
      el('div', { class: 'rail-word' }, el('b', { text: 'InvoiceGuard' }), el('span', { text: 'Process intelligence' })));
    rail.append(brand);
    const scroll = el('div', { class: 'rail-scroll' });
    for (const g of groupsFor(mode)) {
      const group = el('div', { class: 'rail-group' }, el('div', { class: 'rail-label', text: g.label }));
      for (const i of g.items) {
        const isCur = i.id === place.id;
        const b = el('button', { class: 'nav-item', type: 'button', title: i.label, 'aria-current': isCur ? 'page' : null });
        b.dataset.navId = i.id; b.dataset.route = i.route; navNodes.set(i.id, b);
        const ic = svg(i.icon); if (ic) b.append(ic);
        b.append(el('span', { text: i.label }));
        paintCount(i.id);
        b.addEventListener('click', () => onNavigate(i.route));
        group.append(b);
      }
      scroll.append(group);
    }
    rail.append(scroll);
    const foot = el('div', { class: 'rail-foot' });
    const toggle = el('button', { class: 'rail-toggle', type: 'button', title: 'Collapse the rail' });
    const ti = svg('panel', 14); if (ti) toggle.append(ti);
    toggle.append(el('span', { text: 'Collapse' }));
    toggle.addEventListener('click', () => {
      state.collapsed = !state.collapsed;
      rail.classList.toggle('is-collapsed', state.collapsed);
      toggle.querySelector('span').textContent = state.collapsed ? 'Expand' : 'Collapse';
    });
    foot.append(toggle);
    rail.append(foot);

    topbar.replaceChildren();
    const crumbs = el('div', { class: 'crumb' });
    crumbs.append(el('span', { class: 'crumb-group', text: place.group }));
    const sep = svg('chevronRight', 11); if (sep) crumbs.append(sep);
    crumbs.append(el('b', { text: place.label }));
    const right = el('div', { class: 'top-right' });
    const search = el('input', { class: 'search-input', type: 'search', placeholder: 'Find a case, client or invoice', 'aria-label': 'Find a case, client or invoice', disabled: 'disabled', title: 'Search lands with capability 2: the case records it would search do not exist in this build yet.' });
    right.append(el('div', { class: 'search-wrap' }, svg('search', 13), search, el('kbd', { text: '/' })));

    // The layers icon is gone: it duplicated the workspace chip and two controls opening the same sheet is the defect the
    // spec names. The workspace chip takes its place and always names the workspace.
    const chip = el('button', { class: 'ws-chip', type: 'button', title: 'Workspace', 'data-workspace-kind': 'sample' });
    chip.append(el('b', { text: 'Sample workspace' }));
    right.append(chip);
    // The mode switch sits in the top bar from 860px up; below that the same control lives in the More sheet and the top
    // bar shows the current mode as a word, so a reader always knows which mode they are in.
    right.append(el('span', { class: 'mode-word', text: currentMode() === 'advanced' ? 'Advanced' : 'Simple' }));
    right.append(modeSwitch(() => render(location.hash.replace(/^#/, '') || '/')));
    // No notifications exist yet, so no bell: an unlabelled circular icon that does nothing is worse than no control.
    const count = navCounts.get('notifications');
    if (typeof count === 'number' && count > 0) {
      const bell = el('button', { class: 'icon-btn bell', type: 'button', title: 'Notifications (' + count + ')', 'aria-label': 'Notifications, ' + count });
      bell.append(svg('info', 15), el('span', { class: 'nav-count', text: String(count) }));
      right.append(bell);
    }
    topbar.append(crumbs, right);

    // The bottom tab bar is the only navigation under 768px. Five slots is the cap, not a promise: a capability earns a
    // slot by daily use, and a slot for something not built renders nothing, for the same reason a hidden rail item does.
    if (tabbar) {
      tabbar.replaceChildren();
      const slots = groupsFor(currentMode()).flatMap((g) => g.items).filter((c) => typeof c.tab === 'number').sort((a, b) => a.tab - b.tab);
      for (const c of slots) {
        const b = el('button', { class: 'tab-slot', type: 'button', 'data-route': c.route, 'aria-current': c.id === place.id ? 'page' : null });
        const ic = svg(c.icon); if (ic) b.append(ic);
        b.append(el('span', { class: 'tab-label', text: c.tabLabel || c.label }));
        b.addEventListener('click', () => onNavigate(c.route));
        tabbar.append(b);
      }
      const more = el('button', { class: 'tab-slot tab-more', type: 'button', 'aria-expanded': document.body.dataset.sheet === 'open' ? 'true' : 'false', 'aria-controls': 'more-sheet' });
      more.append(el('span', { class: 'tab-label', text: 'More' }));
      tabbar.append(more);
      const sheet = el('div', { class: 'more-sheet', id: 'more-sheet', hidden: document.body.dataset.sheet === 'open' ? null : 'hidden' });
      // Opening the sheet is one state change on the element that carries it. Setting aria-expanded and a body flag without
      // removing `hidden` leaves a control that reports itself open while the sheet stays display:none: the state and the
      // thing it describes must move together, or the surface lies about itself.
      const setSheet = (open) => {
        document.body.dataset.sheet = open ? 'open' : 'closed';
        more.setAttribute('aria-expanded', String(open));
        if (open) sheet.removeAttribute('hidden'); else sheet.setAttribute('hidden', '');
      };
      more.addEventListener('click', () => setSheet(document.body.dataset.sheet !== 'open'));
      sheet.append(el('div', { class: 'sheet-block' }, modeSwitch(() => render(location.hash.replace(/^#/, '') || '/'))));
      for (const g of groupsFor('advanced').filter((x) => x.id !== 'understand')) {
        const block = el('div', { class: 'sheet-block' }, el('div', { class: 'sheet-label', text: g.label }));
        for (const c of g.items) {
          const b = el('button', { class: 'sheet-item', type: 'button' }, el('span', { text: c.label }));
          // The sheet names the same capability the rail does, from the same registry entry, and carries its id and route
          // so a test can prove reachability without matching on prose.
          b.dataset.navId = c.id; b.dataset.route = c.route;
          b.addEventListener('click', () => { setSheet(false); onNavigate(c.route); });
          block.append(b);
        }
        sheet.append(block);
      }
      const ws = el('div', { class: 'sheet-block' }, el('div', { class: 'sheet-label', text: 'Workspace' }));
      const wsb = el('button', { class: 'sheet-item', type: 'button' }, el('b', { text: 'Sample workspace' }));
      ws.append(wsb); sheet.append(ws);
      tabbar.append(sheet);
    }
  };
  return { render };
}
