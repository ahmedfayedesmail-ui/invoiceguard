// The Attention Inbox screen: one list for all clients and periods, worked by mouse or keyboard.
// Pain records answered: R1#2, R2#7 narrowed, R3#1 and R3#2, R4#1 (each session during close, an inference).
// All text reaches the DOM through textContent (via el()). The screen keeps nothing between sessions: the host owns the events and the status file.
import { el } from '../ui/dom.js';
import { attentionView, ACTIONS, ACTION_HELP } from './attention-view.js';

const OFFER = { new: ['ask_client', 'resolve', 'accept_as_is', 'note'], asked_client: ['resolve', 'accept_as_is', 'note', 'reopen'], resolved: ['note', 'reopen'], accepted_as_is: ['note', 'reopen'] };

export function mountAttention(root, { getWorld, onAction, onBulk, onExport, onImport, getSavedText }) {
  const st = { filters: {}, selected: null, form: null, checked: new Set(), status: '', label: '' };
  let view = null;
  const sel = (id, label, options, value, onchange) => el('label', { class: 'a-f' }, label + ' ', el('select', { id, onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => el('option', { value: v, selected: v === value ? true : null }, t))));
  const allRows = () => [...view.needs, ...view.waiting, ...view.closed];

  function render() {
    view = attentionView(getWorld(), st.filters);
    if (!allRows().some((r) => r.key === st.selected)) st.selected = view.needs[0]?.key ?? view.waiting[0]?.key ?? null;
    const keys = new Set(view.needs.map((r) => r.key)); for (const k of [...st.checked]) if (!keys.has(k)) st.checked.delete(k);
    root.replaceChildren(...[
      el('section', { id: 'a-summary', 'aria-labelledby': 'a-head' },
        el('p', { id: 'a-head', class: 'a-head' }, view.headline),
        el('p', { class: 'a-counts' }, view.splitText), el('p', { class: 'a-counts mut' }, view.otherCountsText),
        view.currencyLines.length ? el('ul', { class: 'a-cur', 'aria-label': 'Amounts per currency, never added across currencies' }, view.currencyLines.map((l) => el('li', { 'data-currency': l.currency }, el('strong', {}, l.currency + ': '), [l.confirmed && 'confirmed ' + l.confirmed, l.needsReview && 'needs review ' + l.needsReview, l.estimate && 'estimate ' + l.estimate].filter(Boolean).join('; ')))) : null,
        el('p', { class: 'mut' }, view.coverageText),
        el('p', { class: 'mut' }, `${view.waitingText}. ${view.closedText}.`)),
      el('details', { class: 'a-sortwrap' }, el('summary', { id: 'a-sortline' }, view.sortLine), el('p', { class: 'a-note', id: 'a-sortkey' }, view.sortKey)),
      el('details', { class: 'a-sortwrap', open: (st.filters.clientId || st.filters.evidence) ? true : null }, el('summary', {}, 'Filter the list'), el('div', { class: 'a-filters' },
        sel('a-client', 'Client', [['', 'All clients'], ...view.clients], st.filters.clientId ?? '', (v) => { st.filters.clientId = v || undefined; render(); }),
        sel('a-evidence', 'Evidence', [['', 'All'], ['confirmed', 'Confirmed'], ['needs_review', 'Needs review'], ['not_checked', 'Could not be checked'], ['estimate', 'Estimates']], st.filters.evidence ?? '', (v) => { st.filters.evidence = v || undefined; render(); }))),
      el('div', { id: 'a-bulk', class: 'a-bulk' }, bulkBar()),
      el('h3', {}, 'Needs you'), el('p', { id: 'a-needs-hint', class: 'mut' }, 'Open an item to act on it.'),
      view.needs.length ? list('a-needs', 'Items that need you, in order', view.needs, true) : el('div', { id: 'a-needs-empty', class: 'mut' }, el('p', {}, view.nothingNeedsYou ? view.headline : 'Nothing in the list for this filter.'), view.nothingNeedsYou ? el('p', { id: 'a-state-where' }, view.stateWhereText) : null),
      el('h3', {}, 'Waiting on client'), view.waiting.length ? list('a-waiting', 'Items waiting on a client', view.waiting, false) : el('p', { class: 'mut' }, 'Nothing is waiting on a client.'),
      el('h3', {}, 'Checked, nothing found'), view.checkedClean.length ? el('ul', { id: 'a-clean', class: 'a-plain' }, view.checkedClean.map((c) => el('li', { 'data-key': c.key }, c.text))) : el('p', { id: 'a-clean', class: 'mut' }, 'No settlement is recorded as checked with nothing found.'),
      el('details', { class: 'a-closed-wrap' }, el('summary', {}, `Closed (${view.closed.length})`), view.closed.length ? list('a-closed', 'Closed items', view.closed, false) : el('p', { class: 'mut' }, 'Nothing is closed.')),
      view.rejectedText ? el('p', { class: 'a-note', id: 'a-rejected' }, view.rejectedText) : null, view.orphanText ? el('p', { class: 'mut', id: 'a-orphans' }, view.orphanText) : null,
      el('p', { class: 'mut' }, view.notes.estimate), el('p', { class: 'mut' }, view.notes.state),
      el('div', { class: 'a-file' },
        el('button', { type: 'button', class: 'a-btn', id: 'a-export', onclick: () => { st.status = onExport(); render(); } }, 'Save status file'), ' ',
        el('label', { class: 'a-btn', for: 'a-import' }, 'Open status file'), el('input', { type: 'file', id: 'a-import', accept: '.json,application/json', class: 'a-hide', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { st.status = onImport(await f.text()); } catch (err) { st.status = 'The file was refused and nothing changed: ' + String(err?.message ?? err); } render(); } })),
      el('div', { id: 'a-status', role: 'status', 'aria-live': 'polite', class: 'a-status' }, st.status)].filter(Boolean));
    document.getElementById('a-form')?.scrollIntoView({ block: 'nearest' }); // keep the Save button clear of the sticky footer
    void getSavedText;
  }

  function bulkBar() {
    const n = st.checked.size; if (!n && !(st.form?.mode === 'bulk')) return null;
    return [el('p', {}, `${n} selected `, el('button', { type: 'button', class: 'a-btn', id: 'a-bulk-ask', onclick: () => { st.form = { mode: 'bulk', action: 'ask_client', error: '' }; render(); document.getElementById('a-reason')?.focus(); } }, 'Ask client about the selected'), ' ', el('button', { type: 'button', class: 'a-btn', id: 'a-bulk-clear', onclick: () => { st.checked.clear(); if (st.form?.mode === 'bulk') st.form = null; render(); } }, 'Clear selection')),
      st.form?.mode === 'bulk' ? form(null) : null];
  }

  function list(id, caption, rows, selectable) {
    return el('ul', { id, class: 'a-list', 'aria-label': caption }, rows.map((r) => card(r, selectable)));
  }
  function card(r, selectable) {
    const on = r.key === st.selected;
    return el('li', { 'data-key': r.key, 'data-evidence': r.evidence, 'data-confidence': r.confidence, class: 'a-card' + (on ? ' on' : ''), tabindex: on ? '0' : '-1', 'aria-current': on ? 'true' : null,
      onclick: (e) => { if (e.target.closest('button, input, textarea, select, label, a')) return; st.selected = r.key; st.form = st.form?.mode === 'bulk' ? st.form : null; render(); } },
      el('div', { class: 'a-top' }, selectable ? el('input', { type: 'checkbox', 'aria-label': 'Select ' + r.title, checked: st.checked.has(r.key) ? true : null, onchange: (e) => { e.target.checked ? st.checked.add(r.key) : st.checked.delete(r.key); render(); } }) : null,
        el('p', { class: 'a-title' }, r.title), el('p', { class: 'a-amount' + (r.hasAmount ? '' : ' mut') }, r.amountText)),
      el('p', { class: 'a-meta' }, `${r.client} · ${r.period} · ${r.rowsText}`),
      el('p', { class: 'a-tags' }, el('span', { class: 'a-tag' }, r.evidenceLabel), ' ', el('span', { class: 'a-tag' }, r.confidenceLabel), ' ', el('span', { class: 'a-tag' }, r.stateLabel)),
      el('p', { class: 'a-next' }, el('strong', {}, 'Next step: '), r.nextStep),
      r.reopenedText ? el('p', { class: 'a-back' }, r.reopenedText) : null,
      r.decisionText ? el('p', { class: 'a-dec' }, r.decisionText) : null,
      el('p', { class: 'a-age mut' }, [r.ageText, r.followUpText, r.checkedOnText, r.sourcesText].filter(Boolean).join(' · ')),
      r.notes.length ? el('ul', { class: 'a-notes' }, r.notes.map((n) => el('li', {}, `${n.text} (${n.by}, ${n.at})`))) : null,
      on ? (st.form?.mode === 'single' ? form(r) : el('div', { class: 'a-actions' }, OFFER[r.state].map((a) => el('button', { type: 'button', class: 'a-btn', 'data-action': a, onclick: () => { st.form = { mode: 'single', action: a, error: '' }; render(); document.getElementById('a-reason')?.focus(); } }, ACTIONS[a])))) : null);
  }

  function form(row) {
    const f = st.form; const bulk = f.mode === 'bulk'; const isNote = f.action === 'note';
    const save = async () => {
      const reason = document.getElementById('a-reason').value; const by = document.getElementById('a-by').value; st.label = by;
      const input = { action: f.action, by }; if (isNote) input.note = reason; else input.reason = reason;
      if (f.action === 'ask_client') { const a = document.getElementById('a-asked').value.trim(), u = document.getElementById('a-followup').value.trim(); if (a) input.askedOn = a; if (u) input.followUpOn = u; }
      try {
        st.status = (bulk ? await onBulk({ keys: [...st.checked], ...input }) : await onAction({ key: row.key, input })) ?? ''; st.form = null; if (bulk) st.checked.clear();
      } catch (err) { f.error = String(err?.message ?? err).replace(/^[a-z ]+: /i, ''); f.reason = reason; f.asked = input.askedOn; f.followUp = input.followUpOn; }
      render(); if (st.form) document.getElementById('a-reason')?.focus();
    };
    return el('div', { id: 'a-form', class: 'a-form', role: 'group', 'aria-label': (bulk ? 'Ask the client about the selected items' : ACTIONS[f.action]) },
      el('p', { id: 'a-form-help' }, el('strong', {}, (bulk ? 'Ask client, all selected. ' : ACTIONS[f.action] + '. ')), ACTION_HELP[f.action]),
      el('label', { for: 'a-reason' }, isNote ? 'Note (required)' : f.action === 'ask_client' ? 'What you asked (required)' : 'Why (required)'), el('textarea', { id: 'a-reason', rows: '3', maxlength: '500', 'aria-describedby': 'a-form-help a-form-err' }, f.reason ?? ''),
      el('label', { for: 'a-by' }, 'Your name (a typed label, not a login)'), el('input', { id: 'a-by', type: 'text', maxlength: '80', value: st.label }),
      f.action === 'ask_client' ? [el('label', { for: 'a-asked' }, 'Date you asked, YYYY-MM-DD (optional)'), el('input', { id: 'a-asked', type: 'text', inputmode: 'numeric', placeholder: 'YYYY-MM-DD', maxlength: '10', value: f.asked ?? '' }),
        el('label', { for: 'a-followup' }, 'Follow-up date you want, YYYY-MM-DD (optional)'), el('input', { id: 'a-followup', type: 'text', inputmode: 'numeric', placeholder: 'YYYY-MM-DD', maxlength: '10', value: f.followUp ?? '' })] : null,
      el('p', { id: 'a-form-err', class: 'a-err', role: 'alert' }, f.error),
      el('button', { type: 'button', class: 'a-btn pri', id: 'a-save', onclick: save }, 'Save'), ' ', el('button', { type: 'button', class: 'a-btn', id: 'a-cancel', onclick: () => { st.form = null; render(); } }, 'Cancel'));
  }

  root.addEventListener('keydown', (e) => {
    const tag = e.target.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = view?.needs ?? []; const i = rows.findIndex((r) => r.key === st.selected);
    if ((e.key === 'j' || e.key === 'ArrowDown') && i >= 0 && i < rows.length - 1) { e.preventDefault(); st.selected = rows[i + 1].key; st.form = null; render(); root.querySelector('li.on')?.focus(); }
    else if ((e.key === 'k' || e.key === 'ArrowUp') && i > 0) { e.preventDefault(); st.selected = rows[i - 1].key; st.form = null; render(); root.querySelector('li.on')?.focus(); }
    else if (e.key === 'Escape' && st.form) { st.form = null; render(); }
  });
  render();
  return { refresh: render, state: st };
}
