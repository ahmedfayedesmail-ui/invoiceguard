// Log screen: read-only list of the audit chain with two filters. Text via el() only.
import { el } from '../ui/dom.js';
import { logView } from './log-view.js';
import { withFocus } from './focus.js';
export function mountLog(root, { getLog }) {
  const st = { filters: {} };
  const sel = (id, label, opts, value, on) => el('label', { class: 'q-f' }, label + ' ', el('select', { id, onchange: (e) => on(e.target.value) }, opts.map(([v, t]) => el('option', { value: v, selected: v === value ? true : null }, t))));
  function render() { withFocus(root, draw); }
  function draw() {
    const v = logView(getLog(), st.filters);
    root.replaceChildren(el('h2', { id: 'l-h' }, 'Log'), el('p', { id: 'l-chain', class: v.chainOk ? '' : 'q-stale', role: 'status' }, v.chainText), el('p', { class: 'q-note', id: 'l-note' }, v.note),
      el('div', { class: 'q-filters' }, sel('l-event', 'Event', [['', 'All events'], ...v.events.map((e) => [e, e])], st.filters.event ?? '', (x) => { st.filters.event = x || undefined; render(); }), sel('l-client', 'Client', [['', 'All clients'], ...v.clients.map((c) => [c, c])], st.filters.clientId ?? '', (x) => { st.filters.clientId = x || undefined; render(); })),
      v.empty ? el('p', { id: 'l-empty' }, v.empty) : el('table', { class: 'q-table', id: 'l-table', 'aria-label': 'Audit log' }, el('thead', {}, el('tr', {}, ['No.', 'Time', 'Who', 'Event', 'Client', 'Period', 'What', 'Evidence'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, v.rows.map((r) => el('tr', {}, el('td', {}, String(r.seq)), el('td', {}, r.at), el('td', {}, r.actor), el('td', {}, r.eventText), el('td', {}, r.client), el('td', {}, r.period), el('td', {}, r.summary), el('td', {}, r.rowsText))))),
      el('p', { class: 'mut' }, `${v.total} ${v.total === 1 ? 'entry' : 'entries'} in the log.`));
  }
  render(); return { refresh: render };
}
