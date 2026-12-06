// Client workspace page (ACCOUNTING-WORKFLOW.md Mode A). No network, no browser storage: the workspace is a .sfaws file the office saves and re-opens.
// Everything typed or read from a file reaches the page through textContent (el) and clean(). Checks run in the existing audit worker.
import { createWorkspace, openWorkspace, WorkspaceError, WS_LIMITS } from '../../src/workspace/workspace.js';
import { createRunner } from '../../src/runtime/client.js';
import { decodeBytes } from '../../src/parse.js';
import { clean } from '../../src/report/text.js';
import { formatMinor } from '../../src/report/money.js';
import { plural } from '../ui/plural.js';
import { neutralFileName } from '../../src/report/sources.js';
import { $, el, fmtBytes, num } from '../ui/dom.js';
import { TIERS, tierOf, amountOf, moneyText } from '../ui/model.js';
import { validateSettlement, validatePreview, validateDeclared, validateRulePack, validateVidr } from '../ui/validate.js';
import { BUDGET } from '../../src/runtime/budget.js';
import { sniffKind } from '../ui/model.js';
import { repostScan, formatMinorBig } from '../../src/office/repost-scan.js';
import { portfolioWorldFromWorkspace } from '../../src/workspace/portfolio-adapter.js';
import { renderFeeTimeline } from './fee-timeline-tab.js';
import { buildReviewPacketFromWorkspace, PacketRefusal } from '../../src/office/review-packet.js';
import { buildAuditTrailFromWorkspace, AuditTrailRefusal, verifyAuditTrail } from '../../src/office/audit-trail.js';
import { rollupText, intakeBanner, checkCardView } from './check-card-view.js';
import { blindSpotsOf } from '../../src/report/blindspots.js';
import { buildSeal, checkSealSelf } from '../../src/office/seal.js';
import { mountAttention } from '../office/attention-screen.js';
import { createStatusBridge } from '../office/attention-status.js';
import { worldFromOpenWorkspace } from '../office/attention-workspace.js';
import { makeCaseEvent, bulkAskClient, rowKey } from '../../src/office/case-state.js';

const live = $('#live'), view = $('#view'), notes = $('#notes');
const say = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); };
let ws = createWorkspace({ label: 'Office' });
const ui = { view: 'clients', clientId: null, periodId: null, currency: null, search: '', status: 'active', lane: 'review', queueLimit: 50, import: null, retention: null, busy: false, pick: new Set(), pickPeriod: null, firm: '' };
const runner = createRunner({ workerUrl: new URL('../worker/audit.worker.js', import.meta.url).href });
const STATE_LABEL = { claimable: TIERS.confirmed.label, needs_review: TIERS.needs_review.label, estimate_only: TIERS.estimate.label };
const ALERT_TEXT = { unreliable_file: 'File does not add up: not counted', unverified_file: 'File completeness not checked', partial_run: 'Some files were not checked' };
const err = (e) => (e instanceof WorkspaceError || e?.name === 'ZipFormatError' ? e.message : 'Something went wrong and nothing was changed. Reload the page and try again.');
const note = (cls, text) => { notes.replaceChildren(el('div', { class: 'card ' + cls, role: 'status' }, text)); say(text); };
const UNAVAILABLE = 'Total unavailable: exceeds exact numeric range';
const money = (m, cur) => (m ? (m.unsafe === true || m.minor === null || !Number.isSafeInteger(m.minor) ? UNAVAILABLE : `${formatMinor(m.minor, cur)} ${cur}`) : '—');

// ---- footer and unsaved banner ----
// Plain local time for people ("3 Dec 2026, 14:34 local"); ISO stays in the files themselves.
const fmtLocal = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? clean(String(iso ?? ''), 40) : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' local'; };
function chrome() {
  const s = ws.status();
  $('#ws-name').textContent = clean(ws.meta.label, 80) + ' · ' + s.clients + ' client' + (s.clients === 1 ? '' : 's');
  const slot = $('#unsaved-slot'); slot.replaceChildren();
  if (s.dirty) slot.append(el('div', { class: 'unsaved', id: 'unsaved-banner', role: 'status' }, `NOT SAVED. ${s.changes} change${s.changes === 1 ? '' : 's'} since ${s.savedAt ? 'the last save' : 'this workspace was created'}. Use Save workspace to keep them. Closing the tab discards unsaved work.`));
  else slot.append(el('div', { class: 'savedline', id: 'saved-line' }, 'Saved ' + fmtLocal(s.savedAt) + '. No changes since.'));
  const f = $('#foot-saved'); f.replaceChildren(s.dirty ? el('b', { class: 'ns' }, 'Saved: NOT SAVED') : 'Saved: ' + fmtLocal(s.savedAt));
  $('#nav-client').hidden = !ui.clientId; if (ui.clientId) $('#nav-client').textContent = 'Client: ' + clean(ws.list().find((r) => r.id === ui.clientId)?.label ?? '', 40);
  for (const [id, v] of [['nav-clients', 'clients'], ['nav-queue', 'queue'], ['nav-client', 'client'], ['nav-inbox', 'inbox']]) { const b = $('#' + id); b.className = ui.view === v ? '' : 'alt'; if (ui.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  $('#inbox-own-page-wrap').hidden = ui.view !== 'inbox';
  const dl = $('#quick-list'); dl.replaceChildren(...ws.list().map((r) => el('option', { value: r.label })));
}
// ---- attention inbox status file: the bridge owns the case events; the page stores nothing ----
const statusBridge = createStatusBridge({ events: [], onChange: ({ isDirty }) => { $('#ws-save-status').hidden = !isDirty; } });
const downloadText = (name, text) => { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const a = el('a', { href: url, download: name, class: 'vh' }, 'Download'); notes.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); };
const saveStatusFile = () => { const text = statusBridge.exportStatus(); downloadText('sfa-inbox-status.json', text); statusBridge.markExported(text); note('b-ok', `Status file built (${statusBridge.getEvents().length} ${statusBridge.getEvents().length === 1 ? 'event' : 'events'}) and handed to your browser's downloads. It holds your notes and reasons about client work; this page cannot see where it went.`); };
$('#ws-save-status').addEventListener('click', saveStatusFile);
$('#ws-open-status').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const r = statusBridge.importStatus(new Uint8Array(await f.arrayBuffer())); $('#ws-status-open').hidden = true; note('b-ok', `Status file imported: ${r.added} added, ${r.duplicates} already here.`); if (ui.view === 'inbox') render(); }
  catch (er) { note('t-held', 'The status file was refused and nothing changed: ' + err(er)); }
});
const confirmStatusDiscard = (what) => { note('b-warn', `The attention inbox has unsaved status changes. Save the status file first, or choose ${what} again to discard them.`); const again = ui.statusDiscardArmed; ui.statusDiscardArmed = true; setTimeout(() => { ui.statusDiscardArmed = false; }, 8000); return again; };
window.addEventListener('beforeunload', (e) => { if (ws.status().dirty || statusBridge.isDirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---- helpers over the index ----
const currencies = () => [...new Set(ws.list().flatMap((r) => Object.keys(r.byCurrency)))].sort();
const pickCurrency = () => { const cs = currencies(); if (!cs.includes(ui.currency)) ui.currency = cs.includes('EUR') ? 'EUR' : cs[0] ?? null; return cs; };
function currencySelect(cs) {
  const s = el('select', { id: 'cur', 'aria-label': 'Currency' }, cs.map((c) => el('option', { value: c, selected: c === ui.currency }, c)));
  s.addEventListener('change', () => { ui.currency = s.value; render(); }); return el('div', {}, el('label', { for: 'cur' }, 'Currency'), s);
}

// ---- views ----
function clientsView() {
  const cs = pickCurrency(); const recs = ws.list();
  const q = ui.search.toLowerCase();
  let rows = recs.filter((r) => (ui.status === 'all' || r.officeStatus === ui.status) && r.label.toLowerCase().includes(q));
  const cl = (r) => { const m = r.byCurrency[ui.currency]?.claimable; return m && !m.unsafe && Number.isSafeInteger(m.minor) ? m.minor : -1; };
  rows.sort((a, b) => cl(b) - cl(a) || a.id.localeCompare(b.id));
  const add = el('input', { type: 'text', id: 'client-add-input', maxlength: String(WS_LIMITS.labelChars), autocomplete: 'off' });
  const doAdd = () => { try { const id = ws.addClient(add.value); add.value = ''; openClient(id, 'import'); say('Client added.'); } catch (e) { note('t-held', err(e)); } };
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
  const search = el('input', { type: 'text', id: 'client-search', value: ui.search, autocomplete: 'off' });
  search.addEventListener('input', () => { ui.search = search.value; renderRows(); });
  const status = el('select', { id: 'client-status' }, ['active', 'paused', 'archived', 'all'].map((v) => el('option', { value: v, selected: v === ui.status }, v[0].toUpperCase() + v.slice(1))));
  status.addEventListener('change', () => { ui.status = status.value; render(); });
  const tbody = el('tbody', { id: 'client-rows' });
  function renderRows() {
    const q2 = ui.search.toLowerCase();
    const rs = ws.list().filter((r) => (ui.status === 'all' || r.officeStatus === ui.status) && r.label.toLowerCase().includes(q2)).sort((a, b) => cl(b) - cl(a) || a.id.localeCompare(b.id));
    tbody.replaceChildren(...rs.map((r) => { const b = r.byCurrency[ui.currency]; const open = r.open.filter((i) => i.cur === ui.currency && i.st !== 'estimate_only').length;
      return el('tr', { class: 'pick', 'data-client': r.id }, el('td', {}, el('b', {}, clean(r.label, 80))), el('td', {}, el('button', { type: 'button', class: 'sm alt', onclick: () => openClient(r.id), 'aria-label': 'Open ' + clean(r.label, 80) }, 'Open')), el('td', {}, r.latest ? clean(r.latest.label, 40) : 'No periods yet'),
        el('td', { class: 'num' }, b ? money(b.claimable, ui.currency) : 'none'), el('td', { class: 'num' }, b ? money(b.needsReview, ui.currency) : 'none'), el('td', { class: 'num est' }, b ? money(b.estimate, ui.currency) + (b.estimate.unsafe ? '' : ' *') : 'none'),
        el('td', { class: 'num' }, r.latest ? String(open) : 'none'), el('td', { class: 'cc-roll' }, rollupText(r.checkRollup)), el('td', {}, r.alerts.map((a) => el('span', { class: 'badge b-bad' }, ALERT_TEXT[a] ?? a)))); }));
    $('#client-count').textContent = `${rs.length} of ${ws.list().length} clients shown`;
  }
  const root = el('div', {},
    el('div', { class: 'card' }, el('h2', {}, 'Add a client'), el('label', { for: 'client-add-input' }, 'Client name (a label only; the page never reads file names)'), add, el('p', {}, el('button', { type: 'button', id: 'client-add-btn', onclick: doAdd }, 'Add client'))),
    el('div', { class: 'card' }, el('h2', {}, 'Clients'), el('div', { class: 'bar' }, el('div', {}, el('label', { for: 'client-search' }, 'Search'), search), el('div', {}, el('label', { for: 'client-status' }, 'Status'), status), cs.length ? currencySelect(cs) : null),
      el('p', { class: 'small mut', id: 'client-count' }), el('div', { class: 'tbl', tabindex: '0', role: 'region', 'aria-label': 'Table. Use the arrow keys or swipe to scroll sideways for more columns.' }, el('table', {}, el('thead', {}, el('tr', {}, ['Client', '', 'Latest period', 'Matches the rows in your file', 'Needs review', 'Estimate *', 'Open', 'Settlement checks', 'Alerts'].map((h) => el('th', {}, h)))), tbody)),
      el('p', { class: 'small mut' }, '* An estimate is outside every figure to its left and is never added to them. Each currency is shown on its own; amounts in different currencies are never added.')));
  view.replaceChildren(root); renderRows();
}

async function queueView() {
  const cs = pickCurrency(); const recs = ws.list();
  const lane = ui.lane;
  const lanes = el('fieldset', { class: 'seg' }, el('legend', {}, 'Lane'), [['review', 'Arithmetic on your rows and needs review'], ['estimates', 'Estimates'], ['duplicates', 'Possible duplicates across periods']].map(([v, t]) => el('label', {}, el('input', { type: 'radio', name: 'lane', value: v, checked: lane === v, onchange: () => { ui.lane = v; render(); } }), el('span', {}, t))));
  if (lane === 'duplicates') return duplicatesView(cs, lanes);
  const want = lane === 'estimates' ? ['estimate_only'] : ['claimable', 'needs_review'];
  const items = recs.flatMap((r) => r.open.filter((i) => i.cur === ui.currency && want.includes(i.st)).map((i) => ({ ...i, client: r }))).sort((a, b) => (b.minor ?? -1) - (a.minor ?? -1) || a.client.id.localeCompare(b.client.id) || a.k.localeCompare(b.k));
  const other = recs.flatMap((r) => r.open.filter((i) => i.cur !== ui.currency && want.includes(i.st))).length;
  const shown = items.slice(0, ui.queueLimit);
  view.replaceChildren(el('div', { class: 'card' }, el('h2', {}, 'Queue: open items across all clients'),
    el('div', { class: 'controls' }, lanes, cs.length ? currencySelect(cs) : null),
    lane === 'estimates' ? el('p', { class: 'small' }, 'Estimates need a table you loaded. They are not money we can point to in the client\'s files.') : null,
    el('div', { class: 'tbl', tabindex: '0', role: 'region', 'aria-label': 'Table. Use the arrow keys or swipe to scroll sideways for more columns.' }, el('table', { id: 'queue-table' }, el('thead', {}, el('tr', {}, ['#', '', 'Value', 'State', 'Client', 'Period', 'Rule', 'What it is'].map((h) => el('th', {}, h)))),
      el('tbody', {}, shown.map((i, n) => el('tr', { 'data-client': i.client.id, 'data-key': i.k }, el('td', {}, String(n + 1)), el('td', {}, el('button', { type: 'button', class: 'sm alt', onclick: () => openClient(i.client.id, 'findings'), 'aria-label': 'Open item ' + String(n + 1) }, 'Open')), el('td', { class: 'num' + (lane === 'estimates' ? ' est' : '') }, i.minor == null ? 'No amount' : (lane === 'estimates' ? 'about ' : '') + `${formatMinor(i.minor, i.cur)} ${i.cur}`),
        el('td', {}, STATE_LABEL[i.st] ?? i.st), el('td', {}, clean(i.client.label, 80)), el('td', {}, i.client.latest ? clean(i.client.latest.label, 40) : ''), el('td', {}, clean(i.rule, 8)), el('td', {}, clean(i.title, 160))))))),
    el('p', { class: 'small mut', id: 'queue-foot' }, items.length ? `Showing 1 to ${shown.length} of ${num(items.length)} open items in ${ui.currency}.` : 'No open items in this lane and currency.', other ? ` Items in other currencies: ${num(other)} (change the currency).` : ''),
    items.length > shown.length ? el('p', {}, el('button', { type: 'button', class: 'alt', onclick: () => { ui.queueLimit += 50; render(); } }, 'Show 50 more')) : null));
}

// Possible duplicates across periods: the same settlement line seen in more than one period, compared on
// privacy-preserving line fingerprints stored at import (pseudonymous, not anonymous: the line text is never
// stored). Estimate only: nothing here is added to any figure anywhere else, and a person always checks.
async function duplicatesView(cs, lanes) {
  let scan;
  try { scan = repostScan((await portfolioWorldFromWorkspace(ws)).clients); } catch (e) { return note('t-held', err(e)); }
  const cur = ui.currency; // null when no currency is known yet: then every duplicate is listed, never dropped
  const items = scan.items.filter((i) => cur === null || i.currency === cur);
  const amb = scan.ambiguous.filter((i) => cur === null || i.currency === cur);
  const labelOf = (id) => clean(ws.list().find((r) => r.id === id)?.label ?? String(id ?? '?'), 80);
  const notChecked = (scan.periodsWithoutRows ?? 0) + (scan.notCheckable?.length ?? 0);
  const shown = items.slice(0, ui.queueLimit);
  const totals = Object.entries(scan.totalsByCurrency).sort();
  view.replaceChildren(el('div', { class: 'card' }, el('h2', {}, 'Queue: possible duplicates across periods'),
    el('div', { class: 'controls' }, lanes, cs.length ? currencySelect(cs) : null),
    el('p', { class: 'small mut' }, 'A fingerprint of each settlement line is stored when a period is imported, and fingerprints of one client are compared across periods. Fingerprint records contain hashes, amounts, dates and source positions, not order IDs, SKUs or descriptions. These records are pseudonymous, not anonymous: a file holder can test guessed lines using the stored salt. The workspace also keeps reports and cited excerpts separately. Open the named files and compare the named lines. Every figure here is an estimate only, is not claimable, and is never added to any other figure on this page. Two real events can post identical lines, so each match is listed for a person to check.'),
    items.length ? el('div', { class: 'tbl', tabindex: '0', role: 'region', 'aria-label': 'Table. Use the arrow keys or swipe to scroll sideways for more columns.' }, el('table', { id: 'dup-table' }, el('thead', {}, el('tr', {}, ['#', 'Estimate *', 'Client', 'Periods', 'Lines', 'What it is'].map((h) => el('th', {}, h)))),
      el('tbody', {}, shown.map((i, n) => el('tr', { 'data-client': i.clientId, 'data-key': i.key }, el('td', {}, String(n + 1)),
        el('td', { class: 'num est' }, formatMinorBig(i.excessMinor, i.currency) + ' ' + i.currency + ' *'),
        el('td', {}, labelOf(i.clientId)),
        el('td', {}, i.periods.map((p) => clean(String(p), 40)).join(', ')),
        el('td', { class: 'num' }, String(i.occurrences.length)),
        el('td', {}, clean(i.text, 600))))))) : null,
    !items.length ? el('p', { class: 'mut', id: 'dup-empty' }, notChecked
      ? `Nothing could be compared${cur ? ' for this currency' : ''}: ${notChecked} period${notChecked === 1 ? '' : 's'} could not take part in the cross-period duplicate check. ${[...new Set(scan.notCheckable.map((x) => `${labelOf(x.clientId)}, period ${clean(String(x.periodId ?? '?'), 40)}: ${x.reason}`))].slice(0, 4).join(' ')}`
      : `No possible re-post across periods is visible${cur ? ' for ' + cur : ''}.`) : null,
    totals.length ? el('p', { class: 'small mut', id: 'dup-total' }, 'Across every currency, kept separate: ' + totals.map(([c, t]) => `${formatMinorBig(t.possibleExcessMinor, c)} ${c}* in ${t.groups} ${t.groups === 1 ? 'group' : 'groups'}`).join('; ') + '. Estimate only, never added to any figure on this page.') : null,
    items.length && notChecked ? el('p', { class: 'small mut', id: 'dup-notchecked' }, `${notChecked} period${notChecked === 1 ? '' : 's'} could not take part in this check: ${[...new Set(scan.notCheckable.map((x) => `${labelOf(x.clientId)}, period ${clean(String(x.periodId ?? '?'), 40)}: ${x.reason}`))].slice(0, 4).join(' ')} What is shown covers only the periods that could be compared.`) : null,
    amb.length ? el('p', { class: 'small mut', id: 'dup-ambiguous' }, `${amb.length} possible ${amb.length === 1 ? 'match rests' : 'matches rest'} on lines with neither a shipment id nor an item code: they cannot be told from one shipment posting in parts, so they are listed for a person to check and carry no figure of any kind.`) : null,
    items.length > shown.length ? el('p', {}, el('button', { type: 'button', class: 'alt', onclick: () => { ui.queueLimit += 50; render(); } }, 'Show 50 more')) : null));
}

async function clientView(tab) {
  const r = ws.list().find((x) => x.id === ui.clientId); if (!r) { ui.view = 'clients'; return render(); }
  let periods; try { periods = await ws.periods(r.id); } catch (e) { return note('t-held', err(e)); }
  if (!periods.some((p) => p.id === ui.periodId)) ui.periodId = periods.length ? periods[periods.length - 1].id : null;
  const cs = [...new Set(periods.flatMap((p) => Object.keys(p.byCurrency)))].sort(); if (!cs.includes(ui.currency)) ui.currency = cs[0] ?? ui.currency;
  const sel = el('select', { id: 'period-select', 'aria-label': 'Period' }, periods.slice().reverse().map((p) => el('option', { value: p.id, selected: p.id === ui.periodId }, clean(p.label, 40) + (p.snapshot === 'pruned' ? ' (summary only)' : ''))));
  sel.addEventListener('change', () => { ui.periodId = sel.value; ui.tab = 'findings'; render(); });
  const head = el('div', { class: 'card' }, el('h2', { id: 'client-h' }, clean(r.label, 80)), el('div', { class: 'bar' }, periods.length ? el('div', {}, el('label', { for: 'period-select' }, 'Period'), sel) : null, cs.length ? currencySelect(cs) : null,
    el('div', {}, el('button', { type: 'button', class: ui.tab === 'import' ? '' : 'alt', id: 'tab-import', onclick: () => { ui.tab = 'import'; render(); } }, 'Add files'), ' ', el('button', { type: 'button', class: ui.tab === 'findings' ? '' : 'alt', id: 'tab-findings', onclick: () => { ui.tab = 'findings'; render(); } }, 'Findings'), ' ', el('button', { type: 'button', class: ui.tab === 'periods' ? '' : 'alt', id: 'tab-periods', onclick: () => { ui.tab = 'periods'; render(); } }, 'Periods'), ' ', el('button', { type: 'button', class: ui.tab === 'timeline' ? '' : 'alt', id: 'tab-timeline', onclick: () => { ui.tab = 'timeline'; render(); } }, 'Fee timeline'))));
  const body = el('div', { id: 'client-body' });
  view.replaceChildren(head, body);
  if (ui.tab === 'import' || !periods.length) importTab(body, r); else if (ui.tab === 'periods') periodsTab(body, periods); else if (ui.tab === 'timeline') await renderFeeTimeline(body, { ws, client: { id: r.id, label: r.label }, ui, el, clean, formatMinor, note, say, rerender: render }); else await findingsTab(body, r, periods);
}
function periodsTab(body, periods) {
  body.append(el('div', { class: 'card' }, el('h3', {}, 'Periods'), el('div', { class: 'tbl', tabindex: '0', role: 'region', 'aria-label': 'Table. Use the arrow keys or swipe to scroll sideways for more columns.' }, el('table', {}, el('thead', {}, el('tr', {}, ['Period', 'Run', 'Matches the rows in your file', 'Needs review', 'Estimate *', 'Detail', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, periods.slice().reverse().map((p) => { const b = p.byCurrency[ui.currency];
      return el('tr', { 'data-period': p.id }, el('td', {}, clean(p.label, 40)), el('td', {}, String(p.runSeq)), el('td', { class: 'num' }, b ? money(b.claimable, ui.currency) : p.alerts.length ? 'Held' : '—'), el('td', { class: 'num' }, b ? money(b.needsReview, ui.currency) : '—'), el('td', { class: 'num est' }, b ? money(b.estimate, ui.currency) + (b.estimate.unsafe ? '' : ' *') : '—'),
        el('td', {}, p.snapshot === 'pruned' ? `Summary only. Detail removed by retention on ${clean(String(p.prunedAt), 24)}; its findings can no longer be compared line by line.` : 'Full detail stored'),
        el('td', {}, p.snapshot === 'pruned' ? null : el('button', { type: 'button', class: 'sm alt', onclick: () => { ui.periodId = p.id; ui.tab = 'findings'; render(); } }, 'View')));
    }))))));
}
async function findingsTab(body, r, periods) {
  const p = periods.find((x) => x.id === ui.periodId); if (!p) return;
  let data; try { data = await ws.period(r.id, p.id); } catch (e) { return note('t-held', err(e)); }
  if (data.pruned) return body.append(el('div', { class: 'card' }, el('h3', {}, clean(p.label, 40)), el('p', {}, `Summary only. The detail of this period was removed by retention on ${clean(String(data.pruned.at), 24)}.`)));
  const rep = data.snapshot.report; const fs = (rep.findings ?? []).slice(); const file = Object.values(data.excerpts.files);
  const list = fs.sort((a, b) => TIERS[tierOf(a)].rank - TIERS[tierOf(b)].rank || (amountOf(b)?.value ?? 0) - (amountOf(a)?.value ?? 0));
  if (ui.pickPeriod !== p.id) { ui.pick = new Set(); ui.pickPeriod = p.id; }
  const texts = ui.texts?.[p.id] ?? null;   // the file text is held only for the period stored in this session; later the stored excerpts are all there is
  const lineText = (c, line) => data.excerpts.files[c.fileSha256]?.lines?.[line] ?? texts?.[c.fileIndex]?.[line - 1] ?? null;
  body.append(checkCardView({ el, clean }, { cards: data.snapshot.checks ?? [], lineText, money: (m, cur) => money({ minor: m }, cur), blind: blindSpotsOf(rep) }));
  body.append(packetCard(r, p, list));
  body.append(el('div', { class: 'card' }, el('h3', {}, 'Findings: ' + clean(p.label, 40)), el('p', { class: 'small mut' }, `${list.length} finding${list.length === 1 ? '' : 's'}. Run ${data.snapshot.runSeq}, stored ${fmtLocal(data.snapshot.ranAt)}. Cited lines below are copies of the lines in the file, kept in the workspace.`),
    list.length ? list.map((f) => { const t = TIERS[tierOf(f)], a = amountOf(f);
      const lines = (f.refs ?? []).slice(0, 8).map((rf) => { const ex = Object.values(data.excerpts.files)[Number.isInteger(rf.file) ? rf.file : 0]; return ex?.lines?.[rf.line] ? el('div', { class: 'fx' }, `line ${rf.line}: ` + clean(ex.lines[rf.line], 400)) : null; });
      const fid = String(f.id ?? ''); const pick = el('input', { type: 'checkbox', class: 'pk-sel', style: 'width:24px;height:24px', 'data-fid': fid, id: 'pk-' + list.indexOf(f), checked: ui.pick.has(fid) ? true : null, disabled: fid ? null : true });
      pick.addEventListener('change', () => { if (pick.checked) ui.pick.add(fid); else ui.pick.delete(fid); packetCount(); });
      return el('div', { class: 'card finding t-' + tierOf(f), 'data-finding': f.id ? 'y' : '' }, el('label', { class: 'pk-row', for: pick.id, style: 'display:flex;gap:8px;align-items:center;min-height:44px;margin:0;color:#17202a;font-size:1rem' }, pick, ' Include in review packet'), el('div', { class: 'head' }, el('span', { class: 'badge b-rev' }, t.label), a ? el('span', { class: 'money' + (tierOf(f) === 'estimate' ? ' estimate' : '') }, moneyText(a.value, a.currency)) : el('span', { class: 'mut' }, 'No amount calculated')),
        el('h4', {}, clean(f.title, 200)), f.formula ? el('p', { class: 'small' }, 'Formula: ' + clean(f.formula, 600)) : null, el('p', { class: 'small mut' }, `${(f.refs ?? []).length} cited line${(f.refs ?? []).length === 1 ? '' : 's'} in the file. ${t.short}`),
        lines.some(Boolean) ? el('details', {}, el('summary', {}, 'Cited lines (first 8)'), lines) : null); }) : el('p', {}, 'This run listed no findings. That does not mean the files are complete or free of problems.')));
}

// ---- review packet: selected findings of one client and one period, built on this page from the workspace in memory ----
const packetCount = () => { const old = $('#packet-error'); if (old) old.remove(); const n = ui.pick.size; const c = $('#pk-count'); if (c) c.textContent = n + ' selected'; const b = $('#packet-build'); if (b) b.setAttribute('aria-disabled', n && !ui.busy ? 'false' : 'true'); };
function packetCard(r, p, list) {
  const ids = list.map((f) => String(f.id ?? '')).filter(Boolean);
  const all = el('button', { type: 'button', class: 'alt sm', id: 'packet-all', onclick: () => { ids.forEach((i) => ui.pick.add(i)); render(); } }, 'Select all');
  const none = el('button', { type: 'button', class: 'alt sm', id: 'packet-none', onclick: () => { ui.pick = new Set(); render(); } }, 'Clear');
  const go = el('button', { type: 'button', id: 'packet-build', 'aria-disabled': ui.pick.size ? 'false' : 'true', onclick: () => buildPacket(r, p) }, 'Download review packet');
  const firm = el('input', { type: 'text', id: 'report-firm', maxlength: '80', value: ui.firm, autocomplete: 'off', oninput: (e) => { ui.firm = e.target.value; } }); // session only: never saved
  const rep = el('button', { type: 'button', id: 'report-build', onclick: () => buildPacket(r, p, true) }, 'Download review packet with client report (ZIP)');
  return el('div', { class: 'card', id: 'packet-card' }, el('h3', {}, 'Review packet'),
    el('p', {}, 'A ZIP for a reviewer: the findings you tick below, with their cited lines, figures per currency and state, saved decisions, and what was not checked. It is a review packet, not a claim file. Nothing is filed from it.'),
    ws.status().dirty ? el('p', { class: 'small mut', id: 'packet-dirty' }, 'This workspace has changes that are not saved. The packet is built from what is in memory now.') : null,
    el('div', { class: 'bar' }, all, ' ', none, ' ', el('span', { id: 'pk-count', class: 'small' }, ui.pick.size + ' selected'), ' ', go),
    el('div', { class: 'bar' }, el('label', { for: 'report-firm' }, 'Firm name for the report header (text only, kept for this session, not saved)'), firm, ' ', rep), el('p', { class: 'small' }, 'The client report page is inside the ZIP and opens from the evidence check page.'), el('div', { id: 'packet-result', role: 'status' }));
}
function stateBreakdown(fs) { const c = {}; for (const f of fs) { const k = f.held ? 'held' : f.state; c[k] = (c[k] ?? 0) + 1; } return 'Selected items by state: ' + Object.keys(c).sort().map((k) => `${k}: ${c[k]}`).join('; '); }
async function buildPacket(r, p, whole = false) {
  if (ui.busy) return; const out = $('#packet-result');
  if (!whole && !ui.pick.size) { out.replaceChildren(el('p', { class: 'err', id: 'packet-error' }, 'Tick at least one finding first.')); return say('Tick at least one finding first.'); }
  try {
    const res = await buildReviewPacketFromWorkspace(ws, { clientId: r.id, periodId: p.id, select: whole ? 'all' : [...ui.pick], generatedAt: new Date().toISOString(), firmName: ui.firm });
    const url = URL.createObjectURL(new Blob([res.zip], { type: 'application/zip' }));
    const a = el('a', { href: url, download: res.fileName, id: 'packet-download', class: 'vh' }, 'Download packet'); out.replaceChildren(a); a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    const held = res.findings.filter((f) => f.held).length, stale = res.findings.filter((f) => f.stale).length, gaps = res.findings.reduce((n, f) => n + (f.citedLines - f.storedLines), 0);
    const msg = `Built ${res.fileName}: ${res.findings.length} finding${res.findings.length === 1 ? '' : 's'}, ${res.files.length + 1} files. It was read back and every hash matches its manifest.` + (res.figures.length ? '' : ' No arithmetic figures in this packet: it is evidence-only. ' + stateBreakdown(res.findings) + '.') + (held ? ` ${held} held (no figure).` : '') + (stale ? ` ${stale} with a stale decision.` : '') + (gaps ? ` ${gaps} cited line${gaps === 1 ? ' has' : 's have'} no stored text; the packet names them.` : '');
    out.append(el('p', { id: 'packet-ok', class: 'small' }, msg)); say(msg);
  } catch (e) {
    const t = e instanceof PacketRefusal ? 'No packet was built: ' + e.message : 'No packet was built. Reload the page and try again.';
    out.replaceChildren(el('p', { class: 'err', id: 'packet-error', 'data-code': e instanceof PacketRefusal ? e.code : 'error' }, clean(t, 400))); say(t);
  }
}

// ---- import: several files, one client, one period, no settings ----
function importTab(body, r) {
  const st = ui.import && ui.import.clientId === r.id ? ui.import : (ui.import = { clientId: r.id, files: [], label: '', error: '' });
  const input = el('input', { type: 'file', id: 'import-files', multiple: true, accept: '.txt,.tsv,.csv,.json,text/plain,text/csv,text/tab-separated-values,application/json' });
  input.addEventListener('change', async () => { const fs = [...input.files]; input.value = ''; await addFiles(st, fs); render(); });
  const lab = el('input', { type: 'text', id: 'import-label', value: st.label, maxlength: '40', autocomplete: 'off' }); lab.addEventListener('input', () => { st.label = lab.value; });
  const usable = st.files.filter((f) => f.ok);
  const go = el('button', { type: 'button', id: 'import-run', onclick: () => runImport(st, r), 'aria-disabled': usable.some((f) => f.role === 'settlement') && !ui.busy ? null : 'true' }, ui.busy ? 'Checking...' : 'Check and store');
  body.append(el('div', { class: 'card', id: 'import-card' }, el('h3', {}, 'Add files for ' + clean(r.label, 80)),
    el('p', {}, 'Choose all the files for one period at once: the settlement report, and the Fee Preview or your own dimensions file if you have them. The page sorts them by their contents. File names are never used.'),
    el('label', { for: 'import-files' }, 'Files'), input,
    st.files.length ? el('ul', { class: 'files', id: 'import-list' }, st.files.map((f, i) => el('li', { class: 'file ' + (f.ok ? 'ok' : 'bad') }, el('div', { class: 'row' }, el('div', {}, el('div', { class: 'nm' }, (f.ok ? 'Read: ' : 'Cannot use: ') + clean(f.name, 80)), el('div', { class: 'meta' }, f.ok ? f.roleText : clean(f.why, 300))), el('button', { type: 'button', class: 'alt sm', 'aria-label': 'Remove ' + clean(f.name, 80), onclick: () => { st.files.splice(i, 1); render(); } }, 'Remove'))))) : null,
    el('label', { for: 'import-label' }, 'Period label (suggested from the dates in the settlement file; change it if you want)'), lab,
    st.error ? el('p', { class: 'err', id: 'import-error', role: 'alert' }, st.error) : null,
    intakeBanner({ el, clean }, st.notices),
    st.dups ? el('div', { class: 'card t-held', id: 'import-dups' }, el('p', {}, st.dups.map((d) => `A file here is already stored for ${clean(d.clientLabel, 80)}, period ${clean(d.periodLabel, 40)}.`).join(' ')), el('button', { type: 'button', class: 'alt', id: 'import-anyway', onclick: () => { runImport(st, r, true); } }, 'Store it anyway')) : null,
    el('p', { class: 'runbar' }, go, el('span', { class: 'small mut' }, usable.some((f) => f.role === 'settlement') ? 'Ready.' : 'Add a settlement report to begin.')),
    el('div', { id: 'import-result' })));
}
const ROLE = { settlement: 'Settlement report', feepreview: 'FBA Fee Preview report', declared: 'Your own dimensions and weight', rulepack: 'Size-tier rule pack', vidr: 'VAT Invoice Data Report' };
async function addFiles(st, files) {
  st.error = ''; st.dups = null; st.notices = [];
  for (const f of files) {
    try {
      if (f.size > BUDGET.maxFileBytes) { st.files.push({ name: f.name, ok: false, why: `${fmtBytes(f.size)} is above the ${fmtBytes(BUDGET.maxFileBytes)} limit for one file. Download a shorter date range.` }); continue; }
      const buf = await f.arrayBuffer(); const text = decodeBytes(buf).text; const kind = sniffKind(text);
      const role = kind === 'settlement' ? 'settlement' : kind === 'feepreview' ? 'feepreview' : kind === 'declared' ? 'declared' : kind === 'json' ? 'rulepack' : kind === 'vidr' ? 'vidr' : null;
      if (!role) { st.files.push({ name: f.name, ok: false, why: 'This is not a file type the page reads (settlement report, Fee Preview, dimensions file, rule pack or VAT Invoice Data Report).' }); continue; }
      const v = { settlement: validateSettlement, feepreview: validatePreview, declared: validateDeclared, rulepack: validateRulePack, vidr: validateVidr }[role](text);
      if (!v.ok) { st.files.push({ name: f.name, ok: false, why: `${v.title}. ${v.why} ${v.next}` }); continue; }
      st.files.push({ name: clean(f.name, 80), ok: true, role, text, bytes: buf, roleText: `${ROLE[role]}${role === 'settlement' ? `, ${num(v.rows)} rows${v.from ? ', ' + v.from + ' to ' + v.to : ''}` : role === 'vidr' ? `, ${num(v.shipments)} shipments` : ''}`, to: v.to ?? null });
    } catch (e) { st.files.push({ name: clean(f.name, 80), ok: false, why: clean(e?.message ?? 'The file could not be read.', 200) }); }
  }
  try { st.notices = await ws.intakeNotice(st.files.filter((f) => f.ok && f.role === 'settlement').map((f) => ({ text: f.text }))); } catch { st.notices = []; }
  const ends = st.files.filter((f) => f.ok && f.role === 'settlement' && f.to).map((f) => String(f.to).slice(0, 7)).sort();
  if (!st.label && ends.length) st.label = ends[ends.length - 1];
}
async function runImport(st, r, acceptDuplicates = false) {
  if (ui.busy) return; const use = st.files.filter((f) => f.ok); const sets = use.filter((f) => f.role === 'settlement');
  if (!sets.length) { st.error = 'Add a settlement report first.'; return render(); }
  const wsAt = ws;   // the workspace this check began in: the result is stored there or nowhere
  ui.busy = true; st.error = ''; st.dups = null; render();
  const names = { settlement: 0 };
  const neutral = (f) => neutralFileName(f.role === 'feepreview' ? 'fee_preview' : f.role, f.role === 'settlement' ? names.settlement++ : 0, f.name);
  const srcRole = (f) => (f.role === 'feepreview' ? 'fee_preview' : f.role);
  const input = { settlements: sets.map((f) => ({ name: neutralFileName('settlement', sets.indexOf(f), f.name), bytes: f.bytes.slice(0) })) };
  for (const [role, key] of [['feepreview', 'feePreview'], ['declared', 'declared'], ['rulepack', 'rulePack']]) { const f = use.find((x) => x.role === role); if (f) input[key] = { name: neutralFileName(role === 'feepreview' ? 'fee_preview' : role, 0, f.name), bytes: f.bytes.slice(0) }; }
  let res; try { res = await runner.start(input, { onProgress: (d) => say('Checking: ' + clean(String(d.stage ?? ''), 20)) }).promise; } catch (e) { res = { ok: false, message: 'The check did not run.' }; }
  names.settlement = 0;
  try {
    if (!res.ok) { st.error = clean(res.message ?? 'The check did not run.', 600) + ' No period was added.'; }
    else {
      const sources = []; for (const f of sets) sources.push({ source: 'settlement', fileName: neutralFileName('settlement', sets.indexOf(f), f.name), text: decodeBytes(f.bytes).text });
      for (const [role, src] of [['feepreview', 'fee_preview'], ['declared', 'declared'], ['rulepack', 'rulepack']]) { const f = use.find((x) => x.role === role); if (f) sources.push({ source: src, fileName: neutralFileName(src, 0, f.name), text: decodeBytes(f.bytes).text }); }
      use.filter((x) => x.role === 'vidr').forEach((f, i) => sources.push({ source: 'vidr', fileName: neutralFileName('vidr', i, f.name), text: decodeBytes(f.bytes).text }));
      if (ws !== wsAt) { st.error = 'The workspace was changed while the check ran, so nothing was stored.'; ui.busy = false; return render(); }
      const out = await wsAt.addPeriod(r.id, { label: st.label, report: res.report, sources, acceptDuplicates });
      ui.texts = { ...(ui.texts ?? {}), [out.periodId]: Object.fromEntries(out.checks.map((c) => [c.fileIndex, decodeBytes(sets[c.fileIndex]?.bytes ?? new Uint8Array()).text.split(/\r\n?|\n/)])) };
      if (ws === wsAt && ui.clientId === r.id) { ui.import = null; ui.periodId = out.periodId; ui.tab = 'findings'; }
      note('b-ok', `Stored period ${clean(st.label, 40)}: ${out.findings} finding${out.findings === 1 ? '' : 's'}${out.replaced ? ' (replaced the earlier run of this period)' : ''}. Not saved yet: use Save workspace.`);
    }
  } catch (e) { if (e.code === 'DUPLICATE_INPUT') st.dups = e.duplicates; else st.error = err(e); }
  ui.busy = false; render();
}

// ---- navigation ----
function openClient(id, tab) { ui.clientId = id; ui.view = 'client'; ui.periodId = null; ui.tab = tab ?? (ws.list().find((r) => r.id === id)?.periodCount ? 'findings' : 'import'); ui.import = null; render(); }
let token = 0;
// ---- attention inbox, hosted on this page: the world is the workspace in memory (no file re-open, nothing uploaded);
// case events live in the status bridge above and move only through the status file the person saves and opens.
async function inboxView() {
  const mount = el('div', { id: 'inbox-mount' });
  view.replaceChildren(el('div', { class: 'card' },
    el('h2', {}, 'Attention inbox'),
    el('p', { class: 'small mut', id: 'inbox-source' }, 'Reading this workspace, in memory…'),
    mount));
  let world;
  try { world = await worldFromOpenWorkspace(ws); } catch (e) { return note('t-held', err(e)); }
  const src = $('#inbox-source'); if (!src) return; // the person navigated away while the world was read
  src.textContent = `This workspace, in memory: ${world.clients} ${world.clients === 1 ? 'client' : 'clients'}, ${world.periods} ${world.periods === 1 ? 'period' : 'periods'}. Notes and triage states live in the status file you save; the workspace file does not hold them. Nothing is uploaded.`;
  const nowIso = () => new Date().toISOString();
  mountAttention(mount, {
    getWorld: () => ({ items: world.items, events: statusBridge.getEvents(), coverage: world.coverage, rejected: world.rejected, asOf: nowIso().slice(0, 10) }),
    onAction: async ({ key, input }) => { const item = world.items.find((i) => rowKey(i) === key); if (!item) throw new TypeError('case: item not found'); statusBridge.setEvents([...statusBridge.getEvents(), makeCaseEvent({ item, input, at: nowIso() })]); return 'Recorded. The amount and its evidence class are unchanged.'; },
    onBulk: async ({ keys, action, by, reason, askedOn, followUpOn }) => { const r = bulkAskClient({ events: statusBridge.getEvents(), items: world.items, keys, by, reason, askedOn, followUpOn, at: nowIso() }); statusBridge.setEvents(r.events); return `Recorded for ${r.applied} ${r.applied === 1 ? 'item' : 'items'}.` + (r.skipped.length ? ` ${r.skipped.length} skipped because they were no longer new.` : ''); },
    onExport: () => { saveStatusFile(); return 'Status file built and handed to your browser\'s downloads. It holds your notes and reasons about client work; this page cannot see where it went.'; },
    onImport: (text) => { const r = statusBridge.importStatus(text); return `Status file imported: ${r.added} added, ${r.duplicates} already here.`; },
  });
}
async function render() {
  const mine = ++token; notes.querySelector('.t-held') && 0; chrome();
  if (ui.view === 'clients') clientsView(); else if (ui.view === 'queue') await queueView(); else if (ui.view === 'inbox') await inboxView(); else await clientView(ui.tab);
  if (mine === token) chrome();
}
$('#nav-inbox').addEventListener('click', () => { ui.view = 'inbox'; render(); });
$('#nav-clients').addEventListener('click', () => { ui.view = 'clients'; render(); });
$('#nav-queue').addEventListener('click', () => { ui.view = 'queue'; render(); });
$('#nav-client').addEventListener('click', () => { ui.view = 'client'; render(); });
$('#quick').addEventListener('change', () => { const q = $('#quick').value.trim().toLowerCase(); if (!q) return; const hits = ws.list().filter((r) => r.label.toLowerCase() === q); const hit = hits[0] ?? ws.list().filter((r) => r.label.toLowerCase().startsWith(q))[0]; if (hit) { $('#quick').value = ''; openClient(hit.id); } else note('t-held', 'No client has that name.'); });
$('#quick').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#quick').dispatchEvent(new Event('change')); });

// ---- workspace file: new, open, save, verify ----
$('#ws-new').addEventListener('click', () => {
  if (ui.busy) return note('t-held', 'A check is running. Wait for it to finish before starting another workspace.');
  if (ws.status().dirty && ws.list().length && !confirmDiscard()) return;
  if (statusBridge.isDirty() && !confirmStatusDiscard('New workspace')) return;
  ws = createWorkspace({ label: 'Office' }); statusBridge.setEvents([]); $('#ws-status-open').hidden = true; Object.assign(ui, { view: 'clients', clientId: null, periodId: null, import: null }); notes.replaceChildren(); render();
});
const confirmDiscard = () => { note('b-warn', 'This workspace has changes that are not saved. Save it first, or choose New workspace again to discard them.'); const again = ui.discardArmed; ui.discardArmed = true; setTimeout(() => { ui.discardArmed = false; }, 8000); return again; };
$('#ws-open').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (ui.busy) return note('t-held', 'A check is running. Wait for it to finish before opening another workspace.');
  if (ws.status().dirty && ws.list().length && !confirmDiscard()) return;
  if (f.size > WS_LIMITS.openBytes) return note('t-held', `This file is ${fmtBytes(f.size)}; this page opens files up to ${fmtBytes(WS_LIMITS.openBytes)}.`);
  if (statusBridge.isDirty() && !confirmStatusDiscard('Open a workspace file')) return;
  try { const opened = await openWorkspace(new Uint8Array(await f.arrayBuffer())); if (ui.busy) return note('t-held', 'A check started while the file was read. Open the file again when it has finished.'); ws = opened; statusBridge.setEvents([]); $('#ws-status-open').hidden = false; Object.assign(ui, { view: 'clients', clientId: null, periodId: null, import: null }); notes.replaceChildren(); render(); say('Workspace opened.'); const ok = $('#ws-name'); ok.focus?.(); }
  catch (er) { note('t-held', err(er) + ' Nothing was opened.'); }
});
async function doSave(applyRetention) {
  try {
    if (applyRetention) await ws.applyRetention();
    const out = await ws.save(); ui.retention = null;
    const url = URL.createObjectURL(new Blob([out.bytes], { type: 'application/zip' }));
    const a = el('a', { href: url, download: out.suggestedName, id: 'ws-download', class: 'vh' }, 'Download workspace'); notes.replaceChildren(a); a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    note('b-ok', `Saved ${fmtBytes(out.size)} (${out.entries} entries). ${out.warnings.join(' ')} The file contains your clients' data and is not locked: keep it where you keep client files.`);
  } catch (e) { note('t-held', err(e)); }
  render();
}
$('#ws-save').addEventListener('click', async () => {
  let plan = []; try { plan = await ws.retentionPreview(); } catch (e) { return note('t-held', err(e)); }
  if (!plan.length) return doSave(false);
  notes.replaceChildren(el('div', { class: 'card t-held', id: 'retention-card', role: 'alert' }, el('h3', {}, 'Older periods can be reduced before saving'),
    el('p', {}, `${plan.length} older period${plan.length === 1 ? '' : 's'} (${fmtBytes(plan.reduce((n, x) => n + x.bytes, 0))}) would keep only a summary and decisions. Their findings can no longer be compared line by line. The newest ${ws.meta.settings.retentionPeriods} periods per client stay in full.`),
    el('ul', { class: 'small' }, plan.slice(0, 8).map((x) => el('li', {}, `${clean(x.clientLabel, 60)}: ${clean(x.label, 40)}`)), plan.length > 8 ? el('li', {}, `and ${plan.length - 8} more`) : null),
    el('p', {}, el('button', { type: 'button', id: 'ret-apply', onclick: () => doSave(true) }, 'Reduce them and save'), ' ', el('button', { type: 'button', class: 'alt', id: 'ret-keep', onclick: () => doSave(false) }, 'Save without reducing'))));
  $('#retention-card').scrollIntoView({ block: 'nearest' });
});
$('#ws-verify').addEventListener('click', async () => {
  try { const v = await ws.verify(); note(v.ok ? 'b-ok' : 't-held', v.ok ? `Checked ${v.checked} entries of the saved file against MANIFEST.json: all match. This catches accidents; it does not prove who wrote the file.` : `${v.problems.length} entries do not match: ${v.problems.slice(0, 5).map((p) => `${p.entry} (${p.problem})`).join('; ')}`); } catch (e) { note('t-held', err(e)); }
});
// ---- audit trail: one text file, a cover and the hash-chained log. Read-only over the workspace in memory. ----
$('#ws-audit').addEventListener('click', async () => {
  if (ui.busy) return note('t-held', 'A check is running. Wait for it to finish before exporting the audit trail.');
  try {
    const out = await buildAuditTrailFromWorkspace(ws, { generatedAt: new Date().toISOString(), buildSeal, checkSealSelf });
    const back = verifyAuditTrail(out.text); // the file is read back before it is offered
    const url = URL.createObjectURL(new Blob([out.text], { type: 'text/plain;charset=utf-8' }));
    const a = el('a', { href: url, download: out.fileName, id: 'audit-download', class: 'vh' }, 'Download audit trail'); notes.replaceChildren(a); a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    const n = out.summary.entries; const st = out.chain.status;
    const line = st === 'empty' ? 'The log has no entries. The file says so; it is not a pass.' : st === 'passed' ? `Chain check at export: passed for all ${n} entries.` : `Chain check at export: FAILED at entry ${out.chain.brokenAt}. The file says so. Do not rely on it as a record.`;
    const rec = out.records.mismatched || out.records.withoutRecord ? ` Stored records and the chain disagree in ${plural(out.records.mismatched + out.records.withoutRecord, 'place')}; the cover lists them.` : '';
    notes.append(el('div', { class: 'card ' + (st !== 'passed' || !back.ok ? 't-held' : 'b-ok'), id: 'audit-result', role: 'status' }, `Built ${out.fileName}. ${line}${rec} Read back after building: ${back.ok ? 'the file re-checks' : 'the re-check does not pass'}. ${st === 'passed' && back.ok ? 'It shows the log was not changed after it was written. ' : ''}It does not show who wrote an entry.`, ws.status().dirty ? ' This workspace has changes that are not saved. The audit trail was built from what is in memory now.' : ''));
    say(`Built ${out.fileName}. ${line}`);
  } catch (e) { note('t-held', e instanceof AuditTrailRefusal ? 'No audit trail was built: ' + clean(e.message, 300) : err(e)); }
});
render();
