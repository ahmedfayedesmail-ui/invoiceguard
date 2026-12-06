// Sign-off screen. All text reaches the DOM through textContent (el()). The host owns the store; the screen asks it to apply an action.
import { el } from '../ui/dom.js';
import { signoffView } from './signoff-view.js';
import { withFocus } from './focus.js';

export function mountSignoff(root, { getWorld, onAction, onDownloadIcs }) {
  const st = { clientId: null, status: '', error: '', label: '', note: '' };
  function render() { withFocus(root, draw); }
  function draw() {
    const w = getWorld(); if (!st.clientId || !w.clients.some((c) => c.clientId === st.clientId)) st.clientId = w.clients[0]?.clientId ?? null;
    const client = w.clients.find((c) => c.clientId === st.clientId); if (!client) { root.replaceChildren(el('p', {}, 'No client is loaded.')); return; }
    const v = signoffView({ client, decisions: w.decisions[client.clientId] ?? [], signoffs: w.signoffs[client.clientId] ?? [], clocks: w.clocks?.[client.clientId] });
    const parts = [
      el('h2', { id: 's-h' }, 'Sign-off'),
      el('label', { class: 'q-f' }, 'Client ', el('select', { id: 's-client', onchange: (e) => { st.clientId = e.target.value; st.error = ''; render(); } }, w.clients.map((c) => el('option', { value: c.clientId, selected: c.clientId === st.clientId ? true : null }, c.label ? `${c.clientId} ${c.label}` : c.clientId)))),
      el('p', {}, el('strong', {}, `${v.clientId} ${v.label}, period ${v.periodId}: `), el('span', { id: 's-state', 'data-state': v.state }, v.stateText), `. Run ${v.runId}, rules ${v.ruleVersion}.`),
      v.preparedBy ? el('p', { class: 'mut' }, `Prepared by ${v.preparedBy}.` + (v.reviewedBy ? ` Reviewed by ${v.reviewedBy}.` : '')) : null,
      v.sameLabelWarning ? el('p', { class: 'q-note', id: 's-same' }, 'The same name was typed for preparing and signing off. Four eyes means two people.') : null,
      el('h3', {}, 'Checklist'), el('ul', { id: 's-check' }, v.checklist.filter((c) => c.blocker || !c.ok).map((c) => el('li', { 'data-id': c.id, 'data-ok': c.ok ? 'yes' : 'no' }, `${c.statusText}${c.count ? ` (${c.count})` : ''}: ${c.text}`))),
      el('h3', {}, 'Package'), el('p', { id: 's-pack' }, `${v.packageNote} ${v.included} accepted ${v.included === 1 ? 'item' : 'items'} would be included.`), v.totals.map((t) => el('p', { class: 'q-val' }, `${t.currency}: ` + [t.claimable ? `arithmetic on the client's rows ${t.claimable}` : null, t.needsReview ? `needs review ${t.needsReview}` : null].filter(Boolean).join('; '))),
      el('p', { class: 'mut' }, v.estimatesNote),
      el('div', { class: 'q-actions' }, v.actions.map((a) => el('button', { type: 'button', class: 'q-btn' + (a.enabled ? ' pri' : ''), 'data-action': a.action, 'aria-disabled': a.enabled ? null : 'true', onclick: () => act(a, v) }, a.label)),
        onDownloadIcs ? el('button', { type: 'button', class: 'q-btn', id: 's-ics', onclick: () => { st.status = onDownloadIcs(client.clientId) ?? ''; render(); } }, 'Download claim-by reminders (.ics)') : null),
      el('div', {}, el('label', { for: 's-by', class: 'q-f' }, 'Your name (a typed label, not a login)'), el('input', { id: 's-by', type: 'text', maxlength: '80', value: st.label }), el('label', { for: 's-note', class: 'q-f' }, 'Note (required to request changes)'), el('textarea', { id: 's-note', rows: '2', maxlength: '500' }, st.note)),
      el('p', { id: 's-err', class: 'q-err', role: 'alert' }, st.error), el('div', { id: 's-status', role: 'status', 'aria-live': 'polite', class: 'q-status' }, st.status),
      el('p', { class: 'mut' }, v.note),
      el('h3', {}, 'History'), v.history.length ? el('ol', { id: 's-hist' }, v.history.map((h) => el('li', {}, `${h.at} ${h.by}: ${h.state}.${h.note ? ' ' + h.note : ''}`))) : el('p', { class: 'mut' }, 'No sign-off events yet.')];
    root.replaceChildren(...parts.filter((x) => x != null));
  }
  async function act(a, v) {
    if (!a.enabled) { st.error = `${v.blockerCount} ${v.blockerCount === 1 ? 'blocker stands' : 'blockers stand'}. See the checklist.`; st.status = ''; render(); return; }
    st.label = document.getElementById('s-by').value; st.note = document.getElementById('s-note').value;
    try { st.status = (await onAction({ clientId: v.clientId, periodId: v.periodId, action: a.action, by: st.label, note: st.note })) ?? ''; st.error = ''; st.note = ''; } catch (e) { st.error = String(e?.message ?? e).replace(/^[a-z]+: /i, ''); st.status = ''; }
    render();
  }
  render(); return { refresh: render, state: st };
}
