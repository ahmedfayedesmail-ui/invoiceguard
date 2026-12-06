// The Queue screen: one list of items across clients, worked by keyboard or mouse. All text reaches the DOM through textContent (via el()).
// The screen keeps nothing between sessions. It asks the host to apply a decision (host owns the store) and shows what the host returns.
import { el } from '../ui/dom.js';
import { queueView, detailOf, ACTION_TEXT, ACTION_HELP, DISPOSITION_TEXT, FORM_ACTIONS } from './queue-view.js';
import { moneyText } from '../../src/report/money.js';

const ACTION_KEYS = { a: 'accept', d: 'dismiss', f: 'defer', n: 'note', x: 'mark_filed_outside' };
export function mountQueue(root, { getWorld, onDecide, onRerunDemo, getClock, getProposal, onDownloadIcs }) {
  const st = { filters: { lane: 'review', disposition: 'open' }, selected: null, form: null, status: '', label: '' };
  let view = null;
  const sel = (id, label, options, value, onchange) => el('label', { class: 'q-f' }, label + ' ', el('select', { id, onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => el('option', { value: v, selected: v === value ? true : null }, t))));
  function render() {
    const world = getWorld(); view = queueView(world, st.filters); st.filters.currency = view.currency ?? undefined;
    if (!view.rows.some((r) => r.key === st.selected)) st.selected = view.rows[0]?.key ?? null;
    const selRow = view.rows.find((r) => r.key === st.selected);
    root.replaceChildren(
      el('h2', { id: 'q-h' }, 'Queue'),
      el('div', { role: 'tablist', 'aria-label': 'Queue lanes', class: 'q-tabs' }, view.tabs.map((t) => el('button', { type: 'button', role: 'tab', 'aria-selected': t.active ? 'true' : 'false', class: 'q-tab' + (t.active ? ' on' : ''), onclick: () => { st.filters.lane = t.lane; st.selected = null; st.form = null; render(); } }, `${t.label} (${t.count})`))),
      el('div', { class: 'q-filters' },
        sel('q-cur', 'Currency', view.currencies.map((c) => [c, c]), view.currency, (v) => { st.filters.currency = v; st.selected = null; render(); }),
        sel('q-disp', 'Show', [['open', 'Open'], ['accepted', 'Accepted'], ['dismissed', 'Dismissed'], ['deferred', 'Deferred'], ['filed_outside', 'Filed outside'], ['closed_reimbursed', 'Closed as reimbursed'], ['all', 'All']], st.filters.disposition, (v) => { st.filters.disposition = v; st.selected = null; render(); }),
        sel('q-client', 'Client', [['', 'All clients'], ...view.clients.map((c) => [c.id, c.label])], st.filters.clientId ?? '', (v) => { st.filters.clientId = v || undefined; st.selected = null; render(); }),
        sel('q-rule', 'Rule', [['', 'All rules'], ...view.rules.map((r) => [r, r])], st.filters.rule ?? '', (v) => { st.filters.rule = v || undefined; st.selected = null; render(); }),
        onRerunDemo ? el('button', { type: 'button', id: 'q-rerun', class: 'q-btn', onclick: () => { st.status = onRerunDemo() ; render(); } }, 'Demo: simulate a re-run that changes one accepted amount') : null),
      el('p', { class: 'q-note', id: 'q-note' }, view.note),
      view.rows.length === 0 ? el('p', { class: 'q-empty', id: 'q-empty' }, view.empty) : table(view, st),
      el('p', { class: 'q-foot', id: 'q-foot' }, view.footer),
      el('div', { id: 'q-detail', class: 'q-detail', tabindex: '-1' }, selRow ? detail(world, selRow) : null),
      el('div', { id: 'q-status', role: 'status', 'aria-live': 'polite', class: 'q-status' }, st.status));
    const t = root.querySelector('tr[aria-selected="true"]'); if (t && st.focusRow) { t.focus(); st.focusRow = false; }
  }
  function table(view, st) {
    const head = ['Value', 'State', 'Client', 'Period', 'Rule', 'Reason', 'Evidence', 'Stage', 'Decision'].filter((h) => view.showValue || h !== 'Value');
    return el('table', { class: 'q-table', id: 'q-table', 'aria-label': 'Queue items' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, view.rows.map((r) => el('tr', { tabindex: r.key === st.selected ? '0' : '-1', 'aria-selected': r.key === st.selected ? 'true' : 'false', 'data-key': r.key, class: r.key === st.selected ? 'on' : '', onclick: () => { st.selected = r.key; st.form = null; st.focusRow = true; render(); } },
        view.showValue ? el('td', { class: 'q-val' }, r.valueText) : null, el('td', {}, r.stateLabel), el('td', {}, r.client), el('td', {}, r.period), el('td', {}, r.rule), el('td', {}, r.reason), el('td', {}, r.rowsText), el('td', {}, r.stageText), el('td', { class: r.stale ? 'q-stale' : '' }, r.dispositionText)))));
  }
  function detail(world, row) {
    const d = detailOf(world, row); if (!d) return el('p', {}, 'This item is no longer in the loaded run.');
    return el('section', { 'aria-labelledby': 'q-dh' },
      el('h3', { id: 'q-dh' }, `${row.client}, ${row.period}, ${row.rule}`),
      el('p', {}, el('strong', {}, row.hasValue ? row.valueText + ' ' : ''), row.stateLabel),
      el('p', {}, d.title), d.reasons.map((x) => el('p', { class: 'mut' }, x)),
      el('p', {}, el('strong', {}, 'Formula: '), d.formula), el('p', {}, el('strong', {}, 'Does not prove: '), d.doesNotProve),
      el('p', {}, el('strong', {}, `Rows (${d.rows.length} of ${d.rowsTotal}): `), d.rows.join('; ')),
      row.stale ? el('p', { class: 'q-stale', id: 'q-stale' }, 'An earlier decision on this item no longer applies: the numbers changed in a later run. Decide again on the current numbers.') : null,
      row.ruleVersionChanged ? el('p', { class: 'mut' }, 'The rule version changed since the decision. The numbers did not.') : null,
      clockBlock(row), proposalBlock(row),
      el('h4', {}, 'Decision history'), d.history.length ? el('ol', { id: 'q-hist' }, d.history.map((h) => el('li', {}, `${h.at} ${h.by}: ${h.action}. ${h.reason} (run ${h.runId}, rules ${h.ruleVersion})`))) : el('p', { class: 'mut' }, 'No decisions yet.'),
      st.form ? form(row) : el('div', { class: 'q-actions' }, Object.entries(ACTION_TEXT).filter(([a]) => FORM_ACTIONS.includes(a)).map(([a, t]) => el('button', { type: 'button', class: 'q-btn', 'data-action': a, onclick: () => { st.form = { action: a, error: '' }; render(); document.getElementById('q-reason')?.focus(); } }, t + (a === 'accept' ? ' (a)' : a === 'dismiss' ? ' (d)' : a === 'defer' ? ' (f)' : a === 'note' ? ' (n)' : ' (x)')))));
  }
  function clockBlock(row) {
    const c = getClock?.(row); if (!c) return null;
    return el('div', { id: 'q-clock', 'data-status': c.status }, el('h4', {}, 'Claim-by date'), el('p', { class: c.status === 'past' ? 'q-stale' : '' }, c.text), c.source ? el('p', { class: 'mut' }, `Window source: ${c.source}`) : null,
      c.deadlineDay && onDownloadIcs ? el('button', { type: 'button', class: 'q-btn', id: 'q-ics', onclick: () => { st.status = onDownloadIcs(row) ?? ''; render(); } }, 'Download reminder (.ics)') : null);
  }
  function proposalBlock(row) {
    const p = getProposal?.(row); if (!p) return null;
    return el('div', { id: 'q-proposal', class: 'q-note' }, el('h4', {}, 'Proposal: close as reimbursed?'), el('p', {}, p.text),
      el('table', { class: 'q-table', id: 'q-prop-rows' }, el('thead', {}, el('tr', {}, ['Reimbursement file row', 'Reimbursement id', 'Approved', 'Amount paid, as the file states'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, p.matchedRows.map((r) => el('tr', {}, el('td', {}, `line ${r.line}`), el('td', {}, r.reimbursementId || '\u2014'), el('td', {}, r.approvalDay), el('td', { class: 'q-val' }, moneyText(r.amountMinor, r.unit)))))),
      p.findingValueMinor != null ? el('p', { class: 'mut' }, `Item amount from the audit: ${moneyText(p.findingValueMinor, p.unit)}. The two figures are shown side by side and are not compared here.`) : null,
      st.form ? null : el('button', { type: 'button', class: 'q-btn', id: 'q-close', 'data-action': 'close_reimbursed', onclick: () => { st.form = { action: 'close_reimbursed', error: '' }; render(); document.getElementById('q-reason')?.focus(); } }, 'Read the rows and close as reimbursed'));
  }
  function form(row) {
    const save = async () => {
      const reason = document.getElementById('q-reason').value; const by = document.getElementById('q-by').value; st.label = by;
      try { st.status = (await onDecide({ clientId: row.clientId, findingKey: row.findingKey, action: st.form.action, reason, by })) ?? ''; st.form = null; st.focusRow = true; } catch (err) { st.form.error = String(err?.message ?? err).replace(/^[a-z]+: /i, ''); st.form.reason = reason; }
      render(); if (st.form) document.getElementById('q-reason')?.focus();
    };
    return el('div', { id: 'q-form', class: 'q-form', role: 'group', 'aria-label': 'Record a decision' },
    el('p', { id: 'q-form-help' }, el('strong', {}, ACTION_TEXT[st.form.action] + '. '), ACTION_HELP[st.form.action]),
    el('label', { for: 'q-reason' }, 'Why (required)'), el('textarea', { id: 'q-reason', name: 'reason', rows: '3', maxlength: '500', 'aria-describedby': 'q-form-help q-form-err', onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } } }, st.form.reason ?? ''),
    el('label', { for: 'q-by' }, 'Your name (a typed label, not a login)'), el('input', { id: 'q-by', name: 'by', type: 'text', maxlength: '80', value: st.label }),
    el('p', { id: 'q-form-err', class: 'q-err', role: 'alert' }, st.form.error),
    el('button', { type: 'button', class: 'q-btn pri', id: 'q-save', onclick: save }, 'Save decision'), ' ', el('button', { type: 'button', class: 'q-btn', id: 'q-cancel', onclick: () => { st.form = null; st.focusRow = true; render(); } }, 'Cancel'));
  }
  root.addEventListener('keydown', (e) => {
    const tag = e.target.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = view.rows; const i = rows.findIndex((r) => r.key === st.selected);
    if ((e.key === 'j' || e.key === 'ArrowDown') && i < rows.length - 1) { e.preventDefault(); st.selected = rows[i + 1].key; st.form = null; st.focusRow = true; render(); }
    else if ((e.key === 'k' || e.key === 'ArrowUp') && i > 0) { e.preventDefault(); st.selected = rows[i - 1].key; st.form = null; st.focusRow = true; render(); }
    else if (ACTION_KEYS[e.key] && i >= 0 && !st.form) { e.preventDefault(); st.form = { action: ACTION_KEYS[e.key], error: '' }; render(); document.getElementById('q-reason')?.focus(); }
    else if (e.key === 'Escape' && st.form) { st.form = null; st.focusRow = true; render(); }
  });
  render();
  return { refresh: render, state: st, setStatus: (s) => { st.status = s; } };
}
export { DISPOSITION_TEXT };
