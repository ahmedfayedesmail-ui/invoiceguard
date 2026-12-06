// The Portfolio screen (B8): one ranked work list across every client and period, worked by mouse or keyboard.
// All text reaches the DOM through textContent (via el()). The screen keeps nothing between sessions; it asks the
// host to apply a decision (the host owns the store) and shows what the host returns.
import { el } from '../ui/dom.js';
import { portfolioView } from './portfolio-view.js';

const ACTIONS = { accept: 'Accept', dismiss: 'Dismiss', defer: 'Defer', note: 'Add note', mark_filed_outside: 'Mark filed outside' };
const ACTION_HELP = {
  accept: 'The office reviewed this and will include it in the client package. It does not mean anyone will pay.',
  dismiss: 'The office will not act on this item. The reason is kept and the item leaves this queue.',
  defer: 'Come back to this later. The item stays in the queue, marked as deferred.',
  note: 'A note only. The item stays open.',
  mark_filed_outside: 'The office filed this somewhere else. This tool cannot check that. The item leaves this queue.',
};

export function mountPortfolio(root, { getWorld, onDecide }) {
  const st = { filters: {}, selected: null, form: null, status: '', label: '' };
  let view = null;
  const sel = (id, label, options, value, onchange) => el('label', { class: 'q-f' }, label + ' ', el('select', { id, onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => el('option', { value: v, selected: v === value ? true : null }, t))));

  function render() {
    view = portfolioView(getWorld(), st.filters); st.filters.currency = view.currency ?? undefined;
    if (!view.ranked.some((r) => r.key === st.selected)) st.selected = view.ranked[0]?.key ?? null;
    const selRow = view.ranked.find((r) => r.key === st.selected);
    root.replaceChildren(
      el('h2', {}, 'Portfolio queue'),
      el('p', { class: 'mut', id: 'p-sortkey' }, view.sortKey),
      el('div', { class: 'q-filters' }, sel('p-cur', 'Currency', view.currencies.map((c) => [c, c]), view.currency, (v) => { st.filters.currency = v; st.selected = null; render(); })),
      el('dl', { id: 'p-totals', class: 'p-totals' }, view.totals.flatMap((t) => [el('dt', {}, t.label), el('dd', { class: 'q-val', 'data-kind': t.id }, t.text)])),
      el('p', { class: 'q-note', id: 'p-note' }, view.notes.ranked),
      view.ranked.length === 0 ? el('p', { id: 'p-empty' }, view.empty) : table('p-ranked', 'Open items, ranked', ['#', 'Value', 'State', 'Client', 'Period', 'Rule', 'Rows', 'Reason', 'Claim-by', 'Decision'], view.ranked.map((r) => rankedRow(r))),
      el('p', { class: 'q-foot', id: 'p-foot' }, view.footer),
      el('h3', {}, 'Estimates'),
      el('p', { class: 'q-note', id: 'p-est-note' }, view.notes.estimates),
      view.estimates.length ? table('p-estimates', 'Estimates', ['Value', 'State', 'Client', 'Period', 'Rule', 'Rows', 'Reason'], view.estimates.map((r) => rowCells(r, ['value', 'state', 'client', 'period', 'rule', 'rows', 'reason']))) : el('p', { class: 'mut', id: 'p-est-empty' }, 'No estimates are open for this currency.'),
      el('h3', {}, 'Possible duplicates across periods'),
      el('p', { class: 'q-note', id: 'p-repost-note' }, view.notes.reposts),
      view.reposts.length ? table('p-reposts', 'Possible duplicates across periods', ['Value', 'What it is', 'Client', 'Market', 'Periods', 'Rows', 'Why it is listed'], view.reposts.map((r) => repostRow(r))) : el('p', { class: 'mut', id: 'p-repost-empty' }, view.repostEmpty),
      view.repostTotalsText ? el('p', { class: 'q-foot', id: 'p-repost-total' }, view.repostTotalsText) : null,
      view.repostNotCheckedText ? el('p', { class: 'q-foot', id: 'p-repost-notchecked' }, view.repostNotCheckedText) : null,
      view.repostAmbiguousText ? el('p', { class: 'q-foot', id: 'p-repost-ambiguous' }, view.repostAmbiguousText) : null,
      el('h3', {}, 'Held and not counted'),
      el('p', { class: 'q-note', id: 'p-held-note' }, view.notes.held),
      view.held.length ? table('p-held', 'Held items', ['Client', 'Period', 'Rule', 'State', 'Why it is held'], view.held.map((r) => rowCells(r, ['client', 'period', 'rule', 'state', 'reason']))) : el('p', { class: 'mut', id: 'p-held-empty' }, 'Nothing is held.'),
      el('p', { id: 'p-decided', class: 'mut' }, view.decidedText),
      el('div', { id: 'p-detail', class: 'q-detail', tabindex: '-1' }, selRow ? detail(selRow) : null),
      el('div', { id: 'p-status', role: 'status', 'aria-live': 'polite', class: 'q-status' }, st.status));
  }

  function table(id, caption, head, bodyRows) {
    return el('table', { class: 'q-table', id, 'aria-label': caption }, el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, bodyRows));
  }
  function rankedRow(r) {
    return el('tr', { tabindex: r.key === st.selected ? '0' : '-1', 'aria-selected': r.key === st.selected ? 'true' : 'false', 'data-key': r.key, class: r.key === st.selected ? 'on' : '', onclick: () => { st.selected = r.key; st.form = null; render(); } },
      el('td', { class: 'q-val' }, String(r.rank)), el('td', { class: 'q-val' }, r.valueText), el('td', {}, r.stateLabel), el('td', {}, r.client), el('td', {}, r.period), el('td', {}, r.rule), el('td', {}, r.rowsText), el('td', {}, r.reason),
      el('td', { class: 'p-clock', 'data-status': r.clockStatus }, r.clockText), el('td', { class: r.stale ? 'q-stale' : '' }, r.dispositionText));
  }
  function rowCells(r, cols) {
    const cell = { value: () => el('td', { class: 'q-val' }, r.valueText), state: () => el('td', {}, r.stateLabel), client: () => el('td', {}, r.client), period: () => el('td', {}, r.period), rule: () => el('td', {}, r.rule || '—'), rows: () => el('td', {}, r.rowsText), reason: () => el('td', {}, r.reason) };
    return el('tr', { 'data-key': r.key }, cols.map((c) => cell[c]()));
  }

  function repostRow(r) {
    return el('tr', { 'data-key': r.key }, el('td', { class: 'q-val est' }, r.valueText), el('td', {}, r.label), el('td', {}, r.client), el('td', {}, r.market), el('td', {}, r.periodsText), el('td', {}, r.rowsText), el('td', {}, r.reason));
  }

  function detail(row) {
    return el('section', { 'aria-labelledby': 'p-dh' },
      el('h3', { id: 'p-dh' }, `${row.client}, ${row.period}, ${row.rule}`),
      el('p', {}, el('strong', {}, row.hasValue ? row.valueText + ' ' : ''), row.stateLabel),
      el('p', {}, row.reason),
      el('p', { class: 'p-clock', 'data-status': row.clockStatus }, el('strong', {}, 'Claim-by: '), row.clockText),
      row.stale ? el('p', { class: 'q-stale', id: 'p-stale' }, 'An earlier decision on this item no longer applies: the numbers changed in a later run. Decide again on the current numbers.') : null,
      st.form ? form(row) : el('div', { class: 'q-actions' }, Object.entries(ACTIONS).map(([a, t]) => el('button', { type: 'button', class: 'q-btn', 'data-action': a, onclick: () => { st.form = { action: a, error: '' }; render(); document.getElementById('p-reason')?.focus(); } }, t))));
  }
  function form(row) {
    const save = async () => {
      const reason = document.getElementById('p-reason').value; const by = document.getElementById('p-by').value; st.label = by;
      try { st.status = (await onDecide({ clientId: row.clientId, periodId: row.periodId, findingKey: row.findingKey, action: st.form.action, reason, by })) ?? ''; st.form = null; } catch (err) { st.form.error = String(err?.message ?? err).replace(/^[a-z]+: /i, ''); st.form.reason = reason; }
      render(); if (st.form) document.getElementById('p-reason')?.focus();
    };
    return el('div', { id: 'p-form', class: 'q-form', role: 'group', 'aria-label': 'Record a decision' },
      el('p', { id: 'p-form-help' }, el('strong', {}, ACTIONS[st.form.action] + '. '), ACTION_HELP[st.form.action]),
      el('label', { for: 'p-reason' }, 'Why (required)'), el('textarea', { id: 'p-reason', name: 'reason', rows: '3', maxlength: '500', 'aria-describedby': 'p-form-help p-form-err' }, st.form.reason ?? ''),
      el('label', { for: 'p-by' }, 'Your name (a typed label, not a login)'), el('input', { id: 'p-by', name: 'by', type: 'text', maxlength: '80', value: st.label }),
      el('p', { id: 'p-form-err', class: 'q-err', role: 'alert' }, st.form.error),
      el('button', { type: 'button', class: 'q-btn pri', id: 'p-save', onclick: save }, 'Save decision'), ' ', el('button', { type: 'button', class: 'q-btn', id: 'p-cancel', onclick: () => { st.form = null; render(); } }, 'Cancel'));
  }

  root.addEventListener('keydown', (e) => {
    const tag = e.target.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = view?.ranked ?? []; const i = rows.findIndex((r) => r.key === st.selected);
    if ((e.key === 'j' || e.key === 'ArrowDown') && i < rows.length - 1) { e.preventDefault(); st.selected = rows[i + 1].key; st.form = null; render(); root.querySelector('tr[aria-selected="true"]')?.focus(); }
    else if ((e.key === 'k' || e.key === 'ArrowUp') && i > 0) { e.preventDefault(); st.selected = rows[i - 1].key; st.form = null; render(); root.querySelector('tr[aria-selected="true"]')?.focus(); }
    else if (e.key === 'Escape' && st.form) { st.form = null; render(); }
  });

  render();
  return { refresh: render, state: st };
}
