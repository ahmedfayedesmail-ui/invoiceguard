// Compare screen: all clients in one table, then one client's two periods. Text via el() only. The screen reads periods from the host; it stores nothing.
import { el } from '../ui/dom.js';
import { compare } from '../../src/office/compare.js';
import { compareView, compareOverview } from './compare-view.js';
import { withFocus } from './focus.js';

export function mountCompare(root, { getClients, getPeriods }) {
  const st = { clientId: null, a: null, b: null };
  const pair = (cid) => { const ps = getPeriods(cid); return ps.length >= 2 ? [ps[0].periodId, ps[ps.length - 1].periodId] : [null, null]; };
  function draw() {
    const clients = getClients(); if (!st.clientId || !clients.some((c) => c.clientId === st.clientId)) { st.clientId = clients[0]?.clientId ?? null; [st.a, st.b] = st.clientId ? pair(st.clientId) : [null, null]; }
    if (!clients.length) { root.replaceChildren(el('h2', { id: 'c-h' }, 'Compare'), el('p', {}, 'No client is loaded.')); return; }
    const periods = getPeriods(st.clientId); const by = (id) => periods.find((p) => p.periodId === id);
    const over = compareOverview(clients.map((c) => { const [a, b] = pair(c.clientId); const ps = getPeriods(c.clientId); return { clientId: c.clientId, label: c.label, cmp: a && b ? compare(ps.find((p) => p.periodId === a), ps.find((p) => p.periodId === b)) : null }; }));
    const parts = [el('h2', { id: 'c-h' }, 'Compare two periods'),
      el('p', { class: 'mut', id: 'c-intro' }, 'Shows what is new, what is not in the later period, and what changed in money. "Not in the later period" is not a result: nothing here says why. Amounts of different currencies are never added together.'),
      el('table', { class: 'q-table', id: 'c-over', 'aria-label': 'All clients, first period against last period' }, el('thead', {}, el('tr', {}, ['Client', 'Periods', 'New', 'Not in later period', 'Amount changed', 'State changed', 'Difference by currency', ''].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, over.map((o) => o.note && !o.earlier ? el('tr', { 'data-client': o.clientId }, el('td', {}, `${o.clientId} ${o.label}`), el('td', { colspan: '6' }, o.note), el('td', {})) : el('tr', { 'data-client': o.clientId }, el('td', {}, `${o.clientId} ${o.label}`), el('td', {}, `${o.earlier} and ${o.later}`), el('td', {}, String(o.newCount)), el('td', {}, String(o.notFoundCount)), el('td', {}, String(o.changedMoneyCount)), el('td', {}, String(o.changedStateCount)), el('td', { class: 'q-val' }, o.deltaText + (o.comparable ? '' : ' (reference only)')),
          el('td', {}, el('button', { type: 'button', class: 'q-btn', 'data-focus': 'open-' + o.clientId, onclick: () => { st.clientId = o.clientId; [st.a, st.b] = pair(o.clientId); withFocus(root, draw); document.getElementById('c-detail-h')?.focus(); } }, `Compare ${o.clientId}`)))))),
      el('h3', { id: 'c-detail-h', tabindex: '-1' }, `Client ${st.clientId}`),
      el('div', { class: 'q-filters' },
        el('label', { class: 'q-f' }, 'Client ', el('select', { id: 'c-client', onchange: (e) => { st.clientId = e.target.value; [st.a, st.b] = pair(st.clientId); withFocus(root, draw); } }, clients.map((c) => el('option', { value: c.clientId, selected: c.clientId === st.clientId ? true : null }, `${c.clientId} ${c.label}`)))),
        el('label', { class: 'q-f' }, 'Earlier period ', el('select', { id: 'c-a', onchange: (e) => { st.a = e.target.value; withFocus(root, draw); } }, periods.map((p) => el('option', { value: p.periodId, selected: p.periodId === st.a ? true : null }, p.periodId)))),
        el('label', { class: 'q-f' }, 'Later period ', el('select', { id: 'c-b', onchange: (e) => { st.b = e.target.value; withFocus(root, draw); } }, periods.map((p) => el('option', { value: p.periodId, selected: p.periodId === st.b ? true : null }, p.periodId))))),
      el('p', { class: 'mut' }, 'You choose which period is earlier and which is later. The page does not work this out from period names.')];
    if (periods.length < 2) parts.push(el('p', { id: 'c-none' }, 'Compare needs two periods for this client.'));
    else if (st.a === st.b) parts.push(el('p', { id: 'c-same', class: 'q-note' }, 'The same period is chosen twice. Choose two different periods.'));
    else {
      const v = compareView(compare(by(st.a), by(st.b)));
      parts.push(el('h3', { id: 'c-title' }, `${v.earlier} against ${v.later}`), ...v.notes.map((n) => el('p', { class: 'q-note', 'data-note': '1' }, n)), ...v.currencyChanges.map((n) => el('p', { class: 'q-note' }, n)),
        v.totals.length ? el('ul', { id: 'c-totals', 'aria-label': 'Totals by currency' }, v.totals.map((t) => el('li', { class: 'q-val' }, t.text))) : null, v.totalsNote ? el('p', { class: 'q-note', id: 'c-totals-note' }, v.totalsNote) : null,
        ...v.groups.filter((g) => g.items.length).map((g) => el('section', { 'aria-labelledby': 'c-g-' + g.id, 'data-group': g.id }, el('h4', { id: 'c-g-' + g.id }, `${g.title} (${g.items.length})`), el('ul', {}, g.items.map((i) => el('li', { 'data-status': i.status ?? null }, i.text, i.deltaText ? el('span', { class: 'q-val' }, ` Difference ${i.deltaText}.`) : null))))),
        el('p', { class: 'mut', id: 'c-same-count' }, `${v.unchangedCount} unchanged.`));
    }
    root.replaceChildren(...parts.filter((x) => x != null));
  }
  const render = () => withFocus(root, draw); render(); return { refresh: render, state: st };
}
