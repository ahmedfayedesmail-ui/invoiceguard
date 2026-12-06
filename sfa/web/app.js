// InvoiceGuard Core: the page. No network, no storage. All text from files goes through textContent / clean().
import { plural } from './ui/plural.js';
import { decodeBytes } from '../src/parse.js';
import { clean } from '../src/report/text.js';
import { SourceBook } from '../src/report/sources.js';
import { buildBundle } from '../src/report/bundle.js';
import { exportView } from '../src/report/view.js';
import { nextStep } from '../src/report/next-step.js';
import { claimStateOf } from '../src/report/state.js';
import { summaryOf } from '../src/report/index.js';
import { neutralFileName } from '../src/report/sources.js';
import { orderByCurrency } from '../src/report/view.js';
import { resolveTotals } from '../src/report/totals.js';
import { stateForCode } from './ui/run-states.js';
import { progressText } from './ui/progress.js';
import { proseToken } from './ui/token.js';
import { coverageEl } from './ui/coverage.js';
import { summaryEl, filingBadge, filingBlockersEl, filingActive, routeLabelEl } from './ui/filing.js';
import { submitBadge, blockerList, checklistEl, claimableLines, blindSpotsEl, cleanScopeEl, cellsText, dataQualityView, ingestEl, firstNumberEl } from './ui/claim.js';
import { $, el, fmtBytes, num, tick } from './ui/dom.js';
import { TIERS, tierOf, amountOf, sortFindings, summarise, moneyText, moneyMap, reviewFlags, explain, confidenceText, planChecks } from './ui/model.js';
import { validateSettlement, validatePreview, validateDeclared, validateRulePack, MAX_BYTES } from './ui/validate.js';
import { generate } from '../gen/generate.js'; // TODO(G): replace with web/demo/** when it exists
import { unpackChosen, tooBigError, skippedChip } from './ui/zip-input.js';
import { createRunner } from '../src/runtime/client.js';
import { BUDGET, limitSentence } from '../src/runtime/budget.js';

const out = $('#out'), live = $('#live');
const say = (t) => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); };

// ---- state ----
const SLOTS = { settle: { key: 'settlements', label: 'Settlement file' }, preview: { key: 'feePreview', label: 'Fee Preview file' }, declared: { key: 'declared', label: 'Declared-dimensions file' }, rulepack: { key: 'rulePack', label: 'Rule pack file' } };
let state; const resetState = () => { state = { settlements: [], names: [], infos: [], feePreview: null, previewInfo: null, previewName: '', declared: null, declaredInfo: null, declaredName: '', rulePack: null, packText: null, packInfo: null, packName: '', synthetic: false }; }; resetState();
const blobUrls = []; const clearBlobs = () => { while (blobUrls.length) URL.revokeObjectURL(blobUrls.pop()); };
let runNotes = {};
const clearResults = () => { clearBlobs(); out.replaceChildren(); if (Object.keys(runNotes).length) { runNotes = {}; renderSlots(); } };

const HELD_SENTENCE = 'Nothing was checked, and nothing was cut off silently.';
const readFile = async (f, cap = BUDGET.maxFileBytes) => { if (f.size > cap) throw tooBigError(f.name, f.size, cap); return decodeBytes(await f.arrayBuffer()).text; };

// ---- slot rendering ----
const chip = (cls, name, meta, lines, onRemove, title) => el('li', { class: 'file ' + cls },
  el('div', { class: 'row' }, el('div', {}, el('div', { class: 'nm' }, (cls === 'ok' ? 'Read: ' : cls === 'warn' ? 'Read, with a warning: ' : cls === 'bad' ? 'Cannot use: ' : 'Reading: ') + clean(name, 80)), meta ? el('div', { class: 'meta' }, meta) : null),
    onRemove ? el('button', { type: 'button', class: 'alt sm', 'aria-label': 'Remove ' + clean(name, 80), onclick: onRemove }, 'Remove') : null),
  title ? el('p', { class: 'small', style: null }, el('b', {}, title)) : null, lines.length ? el('ul', {}, lines.map((l) => el('li', {}, l))) : null);
const rejectChip = (name, v) => chip('bad', name, null, [`Why: ${v.why}`, `What to do: ${v.next}`], null, v.title);
const infoMeta = (i) => i.kind === 'settlement' ? [`${plural(num(i.settlements), 'settlement')}`, `${num(i.rows)} lines read`, i.from ? `${proseToken(String(i.from), 'date', 0)} to ${proseToken(String(i.to), 'date', 1)}` : null, (i.currenciesShown ?? []).join(', ') || null, (i.marketplacesShown ?? []).join(', ') || null].filter(Boolean).join(' · ') : i.kind === 'feepreview' ? `${num(i.rows)} rows · ${num(i.skus)} SKUs${(i.currenciesShown ?? []).length ? ' · ' + i.currenciesShown.join(', ') : ''}` : i.kind === 'declared' ? `${num(i.rows)} SKUs` : `Source: ${i.source ? proseToken(String(i.source), 'source', 0) : 'none named'} · reviewed ${i.reviewedOn ? proseToken(String(i.reviewedOn), 'date', 0) : '?'} · expires ${i.expiresOn ? proseToken(String(i.expiresOn), 'date', 1) : '?'} · ${plural(i.tiers, 'tier')}`;
const sumLine = (i) => i.sum === 'ok' ? 'Adds up to the total written in the file.' : null;
let rejections = { settle: [], preview: null, declared: null, rulepack: null };
function renderSlots() {
  const L = $('#list-settle'); L.replaceChildren();
  state.settlements.forEach((_, i) => { const inf = state.infos[i]; L.append(chip(inf.level, state.names[i], infoMeta(inf), [sumLine(inf), CARRIED(neutralSettlement(i)), ...inf.warnings, runNotes[i] ? 'After checking: ' + runNotes[i] : null].filter(Boolean), () => removeSettlement(i))); });
  rejections.settle.forEach((r) => L.append(rejectChip(r.name, r.v)));
  const one = (id, name, info, rej, remove) => { const carried = NEUTRAL[id]; const l = $('#list-' + id); l.replaceChildren(); if (info) l.append(chip(info.level, name, infoMeta(info), [CARRIED(carried), ...info.warnings], remove)); if (rej) l.append(rejectChip(rej.name, rej.v)); };
  one('preview', state.previewName, state.previewInfo, rejections.preview, () => { state.feePreview = null; state.previewInfo = null; afterChange(); });
  one('declared', state.declaredName, state.declaredInfo, rejections.declared, () => { state.declared = null; state.declaredInfo = null; afterChange(); });
  one('rulepack', state.packName, state.packInfo, rejections.rulepack, () => { state.rulePack = null; state.packText = null; state.packInfo = null; afterChange(); });
}
function removeSettlement(i) { state.settlements.splice(i, 1); state.names.splice(i, 1); state.infos.splice(i, 1); invalidateRun(); clearResults(); afterChange(); say('File removed.'); $('#settle').focus(); }

const hasWorker = typeof Worker !== 'undefined';
// ---- declared limits, shown before any run (from src/runtime/budget.js) ----
{ const B = BUDGET, mb = (n) => (n / 1e6) + ' MB', k = (n) => num(n);
  $('#limits-list').append(...[limitSentence(), `Settlement files: up to ${k(B.maxRows)} rows and ${mb(B.maxFileBytes)} per file.`, `All your files together: up to ${mb(B.maxTotalBytes)}.`, `Fee Preview: up to ${k(B.maxPreviewRows)} rows and ${mb(B.maxPreviewBytes)}.`, `Your dimensions file: up to ${mb(B.maxDeclaredBytes)}.`, `Rule pack: up to ${mb(B.maxRulePackBytes)}.`, hasWorker ? 'This browser can run the check in the background, so the page stays usable.' : `This browser cannot run the check in the background. It is limited to about ${k(B.inlineMaxRows)} rows or ${mb(B.inlineMaxBytes)}, and the page may pause.`].map((t) => el('li', {}, t)));
  $('#dn-limit').textContent = limitSentence();
  $('#limits-note').textContent = 'A file over a limit is held. ' + 'Nothing was checked, and nothing was cut off silently.'; }

// ---- plan and run button ----
const val = (s) => $(s).value.trim();
const inputsNow = () => ({ surcharge: { pat: val('#s-pat'), rate: val('#s-rate'), start: val('#s-start'), src: val('#s-src') }, window: { days: val('#w-days'), asOf: val('#w-asof'), src: val('#w-src') } });
function renderPlan() {
  const inp = inputsNow(); const newest = state.infos.map((i) => i.newestDay).filter(Boolean).sort().pop() ?? null; const mk = [...new Set(state.infos.flatMap((i) => i.marketplaces ?? []))];
  const plan = planChecks({ settlements: state.settlements, feePreview: state.feePreview, declared: state.declared, rulePack: state.packText, newestDay: newest, marketplaces: mk, ...inp });
  const P = $('#plan'); P.replaceChildren(...plan.map((p) => el('li', { class: p.ok ? 'yes' : 'no' }, el('span', { class: 'ic', 'aria-hidden': 'true' }, p.ok ? '✓' : '–'), el('div', {}, el('b', {}, p.label), el('span', { class: 'vh' }, p.ok ? ' will run' : ' will not run'), p.reason ? el('div', { class: 'why' }, p.reason) : null))));
  const s = inp.surcharge, w = inp.window;
  $('#s-msg').textContent = (s.pat || s.rate || s.start || s.src) && !(s.pat && s.rate && s.start && s.src) ? 'The surcharge check needs all four boxes: line text, rate, start date and source.' : (s.rate && (Number(s.rate) < 0 || Number(s.rate) > 100)) ? 'The rate must be between 0 and 100.' : '';
  $('#w-msg').textContent = (w.days || w.asOf || w.src) && !(w.days && w.asOf && w.src) ? 'The deadline needs all three boxes: days, as-of date and source.' : (w.days && (Number(w.days) < 1 || Number(w.days) > 3650)) ? 'Days must be between 1 and 3650.' : '';
  const ready = state.settlements.length > 0; const btn = $('#run');
  btn.setAttribute('aria-disabled', ready ? 'false' : 'true'); btn.textContent = ready ? `Check my fees (${state.settlements.length} settlement file${state.settlements.length > 1 ? 's' : ''})` : 'Check my fees';
  const held = state.infos.filter((i) => i.sum !== 'ok').length; const totalBytes = state.infos.reduce((a, i) => a + (i.bytes ?? 0), 0);
  $('#run-hint').textContent = ready ? (totalBytes > BUDGET.maxTotalBytes ? `Your files add up to ${fmtBytes(totalBytes)}, over the ${fmtBytes(BUDGET.maxTotalBytes)} limit. The check will be held. Remove a file or split the work.` : held ? `${plural(held, 'file')} will be checked but their findings will be held, because the file does not add up or cannot be verified.` : 'Your files are loaded. Press Check my fees.') : 'Add a settlement report to begin.';
}
function afterChange() { renderSlots(); renderPlan(); }
document.querySelectorAll('#adv input').forEach((i) => i.addEventListener('input', () => { invalidateRun(); clearResults(); renderPlan(); }));

// ---- input handling (a failed read clears that input and any earlier results; v1 P1-1 kept) ----
const failInput = (e, slot, err) => {
  const key = SLOTS[slot].key;
  if (slot === 'settle') { state.settlements = []; state.names = []; state.infos = []; rejections.settle = []; } else { state[key] = null; state.packText = null; if (slot === 'preview') state.previewInfo = null; if (slot === 'declared') state.declaredInfo = null; if (slot === 'rulepack') state.packInfo = null; rejections[slot] = null; }
  try { e.target.value = ''; } catch { /* state is already cleared */ }
  clearBlobs();
  out.replaceChildren(el('div', { class: 'card t-held', id: 'inputerr', role: 'alert', tabindex: '-1' }, el('h3', { class: 'err' }, err?.tooBig ? 'Held: that file is over the size limit' : 'That file could not be read'), el('p', {}, err?.tooBig ? `The file could not be read. ${SLOTS[slot].label}: ${clean(err.message, 400)}` : `${SLOTS[slot].label}: ${clean(err?.message ?? 'unknown error', 300)}`), el('p', { class: 'small mut' }, 'The earlier results were cleared and nothing from this file is in use. Add the file again, or a different one.')));
  afterChange(); say('A file could not be read. Earlier results were cleared.');
};
const rejectNote = (slot, name, v) => {
  clearBlobs();
  out.replaceChildren(el('div', { class: 'card t-held', id: 'inputerr', role: 'alert', tabindex: '-1' }, el('h3', { class: 'err' }, 'That file cannot be used'), el('p', {}, `${SLOTS[slot].label} ${clean(name, 80)}: ${v.title}.`), el('p', { class: 'small mut' }, 'The reason and what to do are written next to the file box above. Earlier results were cleared.')));
  say(`${v.title}.`);
};
const onInput = (id, slot, fn) => $('#' + id).addEventListener('change', async (e) => {
  invalidateRun(); clearResults();
  const files = [...e.target.files]; if (!files.length) return;
  const busy = el('li', { class: 'file busy' }, el('div', { class: 'nm' }, 'Reading: ' + files.map((f) => clean(f.name, 60)).join(', ')), el('div', { class: 'meta' }, 'Checking the file before anything runs...'));
  $('#list-' + id).append(busy); say('Reading and checking your file.');
  try { await fn(files); } catch (err) { failInput(e, slot, err); return; }
  try { e.target.value = ''; } catch { /* some browsers refuse */ }
  afterChange();
});
onInput('settle', 'settle', async (picked) => {
  let files = picked;
  // choosing settlement files replaces the earlier set (and any demo), so an old file can never be checked by mistake
  state.settlements = []; state.names = []; state.infos = []; state.synthetic = false; rejections.settle = []; let firstRej = null;
  const unpacked = await unpackChosen(files); files = unpacked.files; for (const x of unpacked.skipped) rejections.settle.push(skippedChip(x));
  for (const f of files) {
    const text = await readFile(f); const v = validateSettlement(text); v.bytes = f.size;
    if (!v.ok) { rejections.settle.push({ name: f.name, v }); firstRej ??= { name: f.name, v }; continue; }
    if (state.names.includes(clean(f.name, 80)) && state.infos.some((i, k) => state.names[k] === clean(f.name, 80) && i.rows === v.rows)) { rejections.settle.push({ name: f.name, v: { title: 'This file is already added', why: 'A file with the same name and the same number of lines is already in the list.', next: 'Remove the earlier copy first if you meant to replace it.' } }); continue; }
    state.settlements.push(f); state.names.push(clean(f.name, 80)); state.infos.push(v);
  }
  state.synthetic = false;
  const dupIds = (() => { const m = new Map(); state.infos.forEach((i, k) => i.ids.forEach((id) => m.set(id, [...(m.get(id) ?? []), k + 1]))); return [...m].filter(([, a]) => a.length > 1); })();
  if (dupIds.length) rejections.settle.push({ name: 'duplicate settlement', v: { title: 'The same settlement is in more than one file', why: `Settlement id ${proseToken(dupIds[0][0], 'settlement', 0)} appears in files ${dupIds[0][1].join(' and ')}. Counting both would double the rows.`, next: 'Remove one of the files before checking.' } });
  if (firstRej) rejectNote('settle', firstRej.name, firstRej.v);
});
const SINGLE_CAP = { preview: BUDGET.maxPreviewBytes, declared: BUDGET.maxDeclaredBytes, rulepack: BUDGET.maxRulePackBytes };
const single = (id, slot, validator, nameKey, infoKey, valueKey) => onInput(id, slot, async ([f]) => {
  const text = await readFile(f, SINGLE_CAP[slot]); const v = validator(text); rejections[slot] = null;
  if (!v.ok) { rejections[slot] = { name: f.name, v }; state[valueKey] = null; state[infoKey] = null; rejectNote(slot, f.name, v); return; }
  state[valueKey] = f; state[infoKey] = v; state[nameKey] = clean(f.name, 80); if (slot === 'rulepack') state.packText = text;
});
single('preview', 'preview', validatePreview, 'previewName', 'previewInfo', 'feePreview');
single('declared', 'declared', validateDeclared, 'declaredName', 'declaredInfo', 'declared');
single('rulepack', 'rulepack', validateRulePack, 'packName', 'packInfo', 'rulePack');
// drag and drop onto each box
for (const id of Object.keys(SLOTS)) { const d = $('#drop-' + id), inp = $('#' + id); d.addEventListener('dragover', (e) => { e.preventDefault(); d.classList.add('over'); }); d.addEventListener('dragleave', () => d.classList.remove('over')); d.addEventListener('drop', (e) => { e.preventDefault(); d.classList.remove('over'); if (e.dataTransfer?.files?.length) { try { inp.files = e.dataTransfer.files; inp.dispatchEvent(new Event('change', { bubbles: true })); } catch { say('Your browser did not accept the dropped file. Use the Choose file button.'); } } }); }

// ---- running (src/runtime: bytes go to a worker, progress is real, cancel is a terminate) ----
const STAGE_TEXT = { read: 'Reading your files', decode: 'Decoding the text', parse: 'Reading your file', rules: 'Running the checks', gate: 'Applying the claim rules' };
const STAGE_ORDER = Object.keys(STAGE_TEXT);
const runner = createRunner({ workerUrl: new URL('./worker/audit.worker.js', import.meta.url).href });
function progressCard(onCancel) {
  const bar = el('progress', { max: '100', 'aria-label': 'Check progress' }), items = STAGE_ORDER.map((k) => el('li', {}, STAGE_TEXT[k])), note = el('p', { class: 'small mut' });
  const cancel = el('button', { type: 'button', class: 'alt', id: 'cancel', onclick: onCancel }, 'Cancel');
  const root = el('div', { class: 'card prog', id: 'progress', role: 'status', 'aria-busy': 'true' }, el('h3', {}, 'Checking your files'), el('ol', {}, items), bar, note, el('p', {}, cancel));
  let last = '';
  const set = (stage, text, pct) => { const i = Math.max(0, STAGE_ORDER.indexOf(stage)); items.forEach((s, k) => { s.className = k < i ? 'done' : ''; if (k === i) s.setAttribute('aria-current', 'step'); else s.removeAttribute('aria-current'); }); note.textContent = text; if (pct == null) bar.removeAttribute('value'); else bar.value = pct; if (STAGE_TEXT[stage] !== last) { last = STAGE_TEXT[stage]; say(last + '. ' + text); } };
  const advice = el('p', { class: 'small', id: 'prog-advice' }); root.insertBefore(advice, bar);
  const stat = el('p', { class: 'small', id: 'prog-status', role: 'status' }); root.insertBefore(stat, bar);
  return { root, set, advise: (m) => { advice.textContent = clean(m, 400); }, status: (m) => { stat.textContent = String(m ?? ''); } }; // the stall sentence is the runtime's own (STALL_STATUS), shown as it arrives
}
let running = false, epoch = 0, activeHandle = null;
const invalidateRun = () => { epoch++; if (running) { try { activeHandle?.cancel(); } catch { /* already finished */ } } };
const noteCard = (id, cls, title, parts, focus = true) => { clearResults(); out.append(el('div', { class: 'card ' + cls, id, role: 'alert', tabindex: '-1' }, el('h3', { class: 'err' }, title), parts.map((p) => el('p', { class: p.small ? 'small mut' : '' }, p.t ?? p)))); if (focus) $('#' + id).focus(); say(title); };
// S-18: nothing that leaves the browser (the engine report, the bundle) carries the seller's own file name. The screen maps back to it.
// The neutral names come from the report layer's one function. This page keeps no table of its own.
const NEUTRAL = { get preview() { return neutralFileName('fee_preview', 0, state.feePreview?.name ?? ''); }, get declared() { return neutralFileName('declared', 0, state.declared?.name ?? ''); }, get rulepack() { return neutralFileName('rulepack', 0, state.rulePack?.name ?? ''); } };
const neutralSettlement = (i) => neutralFileName('settlement', i, state.names[i] ?? '');
const CARRIED = (n) => `Carried in the results and downloads as ${n}. Your own file name is shown only here.`;
const bytesOf = async (f, name) => ({ name, bytes: await f.arrayBuffer() });
async function run() {
  if (running) return;
  if (!state.settlements.length && rejections.settle.length) { noteCard('nofile', 't-held', 'Nothing was checked: the file you chose cannot be used', [...rejections.settle.map((r) => `${clean(r.name, 80)}: ${r.v.title}. ${r.v.why} ${r.v.next}`), { t: 'No result is shown. Choose a settlement report in step 1, then check again.', small: true }]); return; }
  if (!state.settlements.length) { noteCard('nofile', '', 'The check did not run', ['Choose a settlement file first.', { t: 'The settlement report is the one required file. Add it in step 1, then check again.', small: true }]); return; }
  running = true; clearResults(); let handle = null; const mine = ++epoch;
  const pc = progressCard(() => handle?.cancel()); out.append(pc.root); pc.root.scrollIntoView({ block: 'nearest' }); $('#cancel').focus();
  const inp = inputsNow(); let texts = [];
  try {
    pc.set('read', 'Opening your files.', null);
    const input = { settlements: await Promise.all(state.settlements.map((f, i) => bytesOf(f, neutralSettlement(i)))) };
    if (state.feePreview) input.feePreview = await bytesOf(state.feePreview, NEUTRAL.preview); if (state.declared) input.declared = await bytesOf(state.declared, NEUTRAL.declared); if (state.rulePack) input.rulePack = await bytesOf(state.rulePack, NEUTRAL.rulepack);
    if (inp.surcharge.pat || inp.surcharge.rate || inp.surcharge.start || inp.surcharge.src) input.surcharge = { descPattern: inp.surcharge.pat, ratePct: inp.surcharge.rate, startDate: inp.surcharge.start, source: inp.surcharge.src };
    if (inp.window.days || inp.window.asOf || inp.window.src) input.claimWindow = { days: inp.window.days, asOf: inp.window.asOf, source: inp.window.src };
    handle = runner.start(input, { onProgress: (d) => { pc.status(''); pc.set(d.stage, progressText(d, hasWorker ? 'Running in the background. You can keep reading this page.' : 'This browser checks on the page itself, so the page can pause. That is expected.'), null); }, onNotice: (m) => pc.advise(m), onStatus: (m) => pc.status(m) });
    activeHandle = handle; const res = await handle.promise; activeHandle = null;
    if (mine !== epoch) { running = false; return; }
    running = false;
    if (!res.ok) {
      const st = stateForCode(res.code);
      return noteCard(st.id, st.cls, st.title, [res.code === 'ENCODING' ? 'A file could not be read.' : clean(res.message, 1200), st.held ? HELD_SENTENCE : st.note, st.again ? { t: st.again, small: true } : null].filter(Boolean).filter((x, i, arr) => arr.indexOf(x) === i && !(i === 0 && res.code === 'CANCELLED')));
    }
    pc.set('gate', 'Preparing your evidence files.', 100);
    texts = await Promise.all(state.settlements.map(async (f) => decodeBytes(await f.arrayBuffer()).text));
    if (mine !== epoch) { running = false; return; }
    const dec = async (f) => decodeBytes(await f.arrayBuffer()).text;
    const sources = state.settlements.map((f, i) => ({ source: 'settlement', fileName: neutralSettlement(i), text: texts[i] }));
    if (state.feePreview) sources.push({ source: 'fee_preview', fileName: NEUTRAL.preview, text: await dec(state.feePreview) });
    if (state.declared) sources.push({ source: 'declared', fileName: NEUTRAL.declared, text: await dec(state.declared) });
    if (state.packText) sources.push({ source: 'rulepack', fileName: NEUTRAL.rulepack, text: state.packText });
    let bundle = null, bundleError = null;
    const generatedAt = new Date().toISOString(); GEN = generatedAt; try { bundle = await buildBundle(res.report, { generatedAt, sources }); } catch (e) { bundleError = e; }
    if (mine !== epoch) { running = false; return; }
    show(res.report, texts, { bundle, bundleError, sources,  synthetic: state.synthetic, via: res.via, names: state.names });
  } catch (e) { running = false; if (mine !== epoch) return; noteCard('runerr', 't-held', 'The check did not run', ['The file could not be read: ' + clean(e?.message, 200), { t: 'Nothing was checked, and no result is shown.', small: true }]); }
}
$('#run').addEventListener('click', run);

// ---- results ----
const download = (name, text, type = 'text/csv', label) => { const url = URL.createObjectURL(new Blob([text], { type })); blobUrls.push(url); return el('a', { href: url, download: name }, label ?? 'Download ' + name); };
const tierBadge = (t) => el('span', { class: 'badge ' + { confirmed: 'b-ok', needs_review: 'b-dec', estimate: 'b-warn', listing: 'b-rev', held: 'b-bad' }[t] }, { confirmed: '', needs_review: '? ', estimate: '≈ ', listing: '• ', held: '⏸ ' }[t] + TIERS[t].label);
const amountEl = (f) => { const a = amountOf(f); if (!a) return el('div', { class: 'mut' }, 'No amount calculated'); if (Array.isArray(f.claimHold) && f.claimHold.length) return el('div', {}, el('span', { class: 'money held' }, 'Not counted: ' + moneyText(a.value, a.currency)), el('span', { class: 'small mut' }, ' Not money you can point to until what is missing is added.')); const lab = { confirmed: '', needs_review: '', estimate: '', held: ' (not counted)', lines: ' (sum of listed lines, not a claim)' }[a.kind]; return el('div', {}, el('span', { class: 'money ' + a.kind }, moneyText(a.value, a.currency)), lab ? el('span', { class: 'small mut' }, lab) : null); };

let BUNDLE = null, BOOK = null, VIEW = null, SUM = null, GEN = new Date().toISOString(); // GEN: the same instant the downloads were built with
const fileOf = (name) => BUNDLE?.files.find((f) => f.name === name) ?? null;
const fileLink = (name, label, type) => { const f = fileOf(name); if (!f) return null; const url = URL.createObjectURL(new Blob([f.bytes], { type })); blobUrls.push(url); return el('a', { href: url, download: name }, label ?? 'Download ' + name); };
// S-18/S-23: results never carry the seller's own file name, only the neutral one the downloads carry.
const rnames = () => state.settlements.map((_, i) => neutralSettlement(i));
function show(report, settlements, meta = {}) {
  clearBlobs(); out.replaceChildren();
  { const local = report.reliable === false ? state.infos.flatMap((i) => i.warnings.filter((w) => /does not add up|no summary row/i.test(w))) : [];
    const dqv = dataQualityView(report, rnames(), local); runNotes = dqv.runNotes; if (Object.keys(runNotes).length) renderSlots();
    if (dqv.state === 'problems') out.append(el('div', { class: 'card t-held', id: 'dq', role: 'alert' }, el('h3', { class: 'err' }, 'Read this first: problems with your file'), dqv.partialWithFindings ? el('p', { class: 'small' }, 'Some files were not checked. The findings below come only from the files that were.') : null, el('ul', { class: 'small' }, dqv.notes.slice(0, 50).map((d) => el('li', {}, clean(d, 600))))));
    else if (dqv.state === 'unsaid') out.append(el('p', { class: 'small mut', id: 'dq-unsaid' }, 'The engine did not say whether your files had data problems. Do not read this as a clean bill of health.'));
    else out.append(el('p', { class: 'small mut', id: 'dq-clean' }, 'No data problems were reported. That does not mean the file is complete.')); if (dqv.info?.length) out.append(el('p', { class: 'small mut', id: 'dq-info' }, dqv.info.map((x) => clean(x, 200)).join(' '))); if (dqv.encodingUnknown) out.append(el('details', { class: 'card small', id: 'dq-decoding' }, el('summary', {}, 'How the files were decoded'), el('p', {}, 'How some files were decoded was not stated, so a garbled SKU would not have been flagged. Check that the SKUs look right.'))); }
  if (meta.via === 'inline') out.append(el('p', { class: 'badge b-warn' }, `Your browser has no background worker, so the check ran on the page itself (limit about ${num(BUDGET.inlineMaxRows)} rows or ${BUDGET.inlineMaxBytes / 1e6} MB).`));
  if (!report.ok) { out.append(el('div', { class: 'card t-held', id: 'runerr', role: 'alert', tabindex: '-1' }, el('h3', { class: 'err' }, 'The check did not run'), el('p', {}, clean(report.message, 600)), dataQualityView(report, state.names).notes.length ? el('ul', { class: 'small' }, dataQualityView(report, state.names).notes.map((d) => el('li', {}, clean(d, 600)))) : null, el('p', { class: 'small mut' }, 'Nothing was checked, and no result is shown. Fix the problem above and check again.'))); $('#runerr').focus(); say('The check did not run. ' + clean(report.message, 200)); return; }
  BUNDLE = meta.bundle ?? null; BOOK = new SourceBook(meta.sources ?? []);
  // The page reads the report layer's export view and nothing else: the same view the downloads are built from, so the screen cannot show a field the files withhold.
  VIEW = null; try { VIEW = exportView(report, BOOK, { generatedAt: GEN }); } catch { VIEW = null; }
  if (!VIEW || !Array.isArray(VIEW.findings)) { out.append(el('div', { class: 'card t-held', id: 'runerr', role: 'alert', tabindex: '-1' }, el('h3', { class: 'err' }, 'The results could not be prepared'), el('p', {}, 'Nothing is shown, so nothing here can disagree with the files you download.'))); return; }
  report = VIEW;
  const S = summarise(report); const order = sortFindings(report.findings, 'importance');
  const num_ = new Map(orderByCurrency(report.findings).map((f, i) => [f, i + 1])); // the same numbers as evidence-N.csv in the download
  let TOTALS = null; try { TOTALS = resolveTotals(report); } catch { /* totals stay unstated */ }
  SUM = null; try { SUM = summaryOf(report, { book: BOOK, totals: TOTALS ?? undefined, generatedAt: GEN }); } catch { /* no filing view: the page says nothing about filing */ }
  if (meta.synthetic) out.append(el('p', { class: 'badge b-warn' }, 'SYNTHETIC demo data, not a real seller file'));
  const title = el('h2', { id: 'results-title', tabindex: '-1' }, report.findings.length ? `${plural(report.findings.length, 'finding')} in ${plural(settlements.length, 'file')}` : 'No findings'); out.append(title); { const dq0 = dataQualityView(report, rnames()); if (dq0.partial) out.append(el('div', { class: 'card t-held', id: 'partial-note', role: 'alert' }, el('p', {}, el('b', {}, 'Partial run. '), 'At least one file was not read, so every figure here covers only the files that were. A figure from a partial run is not the whole picture.'))); }
  // ONE summary card. Its group tiles are the claim-state groups, which partition every finding, so their counts add up to the heading. Empty groups are one line, not alarm-coloured tiles.
  const specs = [];
  for (const k of ['confirmed', 'needs_review', 'estimate', 'listing', 'held']) {
    const t = S.tiers[k];
    specs.push({ cls: 't-' + k, label: TIERS[k].label, k, money: filingActive(SUM) ? null : (t.cells && cellsText(t.cells)) || (t.money ? moneyMap(t.money) : null), count: t.count, meaning: TIERS[k].meaning, short: TIERS[k].short, est: k === 'estimate' });
  }
  const tiles = specs.filter((x) => x.count > 0).map((x) => el('div', { class: 'tile ' + x.cls, role: 'group', 'aria-label': x.label, 'data-group': x.k, 'data-count': String(x.count) }, el('div', { class: 'n' }, x.label), el('div', { class: 'big' }, x.money ? (x.est ? 'about ' : '') + x.money : plural(x.count, 'finding')), el('p', {}, (x.money ? `${plural(x.count, 'finding')}. ` : '') + x.short), el('p', { class: 'vh' }, x.meaning)));
  const emptyGroups = specs.filter((x) => !(x.count > 0)).map((x) => x.label);
  const legacy = S.legacy; const dqv0 = dataQualityView(report, rnames());
  const routeEl = report.findings.length ? summaryEl(SUM, TOTALS?.heldNoCurrency) : null;
  out.append(el('div', { class: 'card', id: 'readout' }, el('h3', {}, 'In short. What this file shows'),
    report.findings.length ? null : el('p', { id: 'no-findings' }, 'No findings. Nothing crossed the checks that ran. This does not mean there are no errors.'),
    report.findings.length ? null : cleanScopeEl(report, settlements.length),
    report.findings.length ? firstNumberEl(report, TOTALS, settlements.length) : null,
    report.findings.length ? el('div', { class: 'tiles', id: 'group-tiles' }, tiles) : null,
    report.findings.length && emptyGroups.length ? el('p', { class: 'small mut', id: 'group-empty' }, 'No findings in: ' + emptyGroups.join(', ') + '.') : null,
    report.findings.length ? (legacy ? el('p', { class: 'small' }, el('b', {}, 'Totals are not split by group yet. '), `This engine version gives one combined figure: ${Object.entries(S.legacyTotals).map(([c, v]) => moneyText(v, c)).join(', ') || 'none'}. Read it as an upper bound at most: it can include Fee Preview estimates and overlapping findings, and it is not a refund. The groups above are counted but not summed. Read the amount on each finding.`) : el('p', { class: 'small' }, 'Each group is added up on its own, in its own currency, by the checking engine. Groups and currencies are never added together. Findings of this kind can overlap, so treat the confirmed figure as an upper bound for a case, not a refund.')) : null,
    routeEl,
    report.findings.length && TOTALS && !filingActive(SUM) && claimableLines(report).length ? el('ul', { class: 'small', id: 'claimlines' }, claimableLines(report).map((x) => el('li', {}, x))) : null,
    report.reliable === false ? el('p', { class: 'small err' }, 'At least one file does not add up or could not be verified. Findings from it are held.') : null,
    el('p', { class: 'small mut' }, 'Nothing here shows that Amazon owes you money. It shows what your file says, so you can ask Amazon about it.')));
  // biggest problems
  const top = order.filter((f) => ['confirmed', 'needs_review', 'estimate'].includes(tierOf(f))).slice(0, 3);
  if (top.length) out.append(el('div', { class: 'card', id: 'top' }, el('h3', {}, 'Biggest fee changes and flagged lines first'), el('ul', { class: 'top3' }, top.map((f) => el('li', {}, tierBadge(tierOf(f)), el('span', { class: 't' }, clean(f.title, 200)), amountEl(f), el('button', { type: 'button', class: 'alt sm', 'aria-label': 'Go to finding ' + num_.get(f), onclick: () => { const c = $('#f-' + num_.get(f)); c.scrollIntoView({ block: 'start' }); c.focus(); } }, 'Open'))))));
  out.append(coverageEl(report)); out.append(blindSpotsEl(report)); { const ing = ingestEl(report, rnames()); if (ing) out.append(ing); }
  // controls + list
  const list = el('div', { id: 'findings' }), count = el('p', { class: 'small mut', id: 'fcount', 'aria-live': 'polite' });
  let sortMode = 'money', tierFilter = 'all', q = '';
  const draw = () => {
    let l = sortFindings(report.findings, sortMode); if (tierFilter !== 'all') l = l.filter((f) => tierOf(f) === tierFilter); if (q) l = l.filter((f) => (f.sku ?? '').toLowerCase().includes(q) || f.title.toLowerCase().includes(q));
    list.replaceChildren(...l.map((f) => findingCard(f, num_.get(f), report, settlements))); count.textContent = `Showing ${l.length} of ${plural(report.findings.length, 'finding')}.`;
  };
  const seg = (name, legend, opts, cur, on) => el('fieldset', { class: 'seg' }, el('legend', {}, legend), opts.map(([v, t]) => { const i = el('input', { type: 'radio', name, value: v }); if (v === cur) i.checked = true; i.addEventListener('change', () => on(v)); return el('label', {}, i, el('span', {}, t)); }));
  if (report.findings.length) {
    out.append(el('h2', {}, 'All findings'), el('div', { class: 'controls' },
      seg('sort', 'Sort by', [['money', 'Amount'], ['importance', 'Importance'], ['confidence', 'Confidence'], ['date', 'First posted']], sortMode, (v) => { sortMode = v; draw(); }),
      seg('tier', 'Show', [['all', 'All'], ...Object.entries(TIERS).filter(([k]) => S.tiers[k].count).map(([k, t]) => [k, t.label])], tierFilter, (v) => { tierFilter = v; draw(); }),
      el('div', {}, el('label', { for: 'q', style: null }, 'Find a SKU'), el('input', { type: 'text', id: 'q', maxlength: '80', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } }))),
      el('p', { class: 'small mut' }, 'Amount sorts by size. Importance puts confirmed first, then decisions, estimates, suspicions and held. Confidence puts the most solid evidence first.'), count, list); draw();
  } else out.append(el('div', { class: 'card' }, el('h3', {}, 'No findings'), el('p', {}, 'Nothing in these files crossed the checks that ran. This does not mean there are no errors.'), el('p', { class: 'small' }, 'Look at "What could not be checked" below, and add the optional files to run more checks.')));
  // downloads (built by src/report: the same files, hashes and numbering as the manifest says)
  if (meta.bundleError) {
    const issues = (meta.bundleError.issues ?? []).slice(0, 10).map((i) => clean(i?.text ?? i?.message ?? String(i), 300));
    out.append(el('div', { class: 'card t-held', id: 'exports', role: 'alert' }, el('h2', { style: null }, 'Downloads were not built'), el('p', {}, 'The evidence files failed their own consistency check, so none were produced. Nothing was cut off silently: the findings above are the engine\'s output and can still be read.'), issues.length ? el('ul', { class: 'small' }, issues.map((x) => el('li', {}, x))) : el('p', { class: 'small' }, clean(meta.bundleError.message, 300))));
  } else if (BUNDLE) {
    const mk = el('button', { type: 'button', id: 'zipbtn' }, 'Download everything (.zip)');
    mk.addEventListener('click', () => { const url = URL.createObjectURL(new Blob([BUNDLE.zip], { type: 'application/zip' })); blobUrls.push(url); const a = el('a', { href: url, download: 'sfa-evidence.zip' }); document.body.append(a); a.click(); a.remove(); say(`Prepared sfa-evidence.zip with ${BUNDLE.files.length + 1} files.`); });
    out.append(el('div', { class: 'card', id: 'exports' }, el('h2', { style: null }, 'Download your evidence'), el('p', { class: 'small' }, 'Every file is listed, with a fingerprint, in MANIFEST.txt inside the zip. Findings are numbered the same way as on this page.'),
      el('div', { class: 'dl' }, el('div', {}, mk, el('p', { class: 'small mut' }, 'Report, findings, next steps, and for each finding its evidence. A claimable finding also gets paste-ready text and a submission checklist; a finding in needs review gets neither.')), el('div', {}, fileLink('report.md', 'report.md: the full report', 'text/markdown'), el('p', { class: 'small mut' }, 'Read it, or paste it into a document.')), el('div', {}, fileLink('findings.csv', 'findings.csv: one row per finding', 'text/csv'), el('p', { class: 'small mut' }, 'Open in a spreadsheet. The claim state column keeps estimates apart.')), el('div', {}, fileLink('next-steps.csv', 'next-steps.csv: what to ask for and attach', 'text/csv'), el('p', { class: 'small mut' }, 'One row per finding.')))));
  }
  // what was checked
  if (report.explained.length) out.append(el('details', { class: 'card' }, el('summary', {}, `Seen but not flagged (${report.explained.length})`), el('ul', {}, report.explained.map((e) => el('li', { class: 'small' }, clean(e.text, 400))))));
  if (report.unchecked.length) out.append(el('details', { class: 'card' }, el('summary', {}, `What could not be checked (${report.unchecked.length})`), el('ul', {}, report.unchecked.slice(0, 100).map((u, k) => el('li', { class: 'small' }, `${u.rule} ${u.sku ? proseToken(u.sku, 'SKU', k) : ''}: ${clean(u.reason, 300)}`))), report.unchecked.length > 100 ? el('p', { class: 'small mut' }, `And ${report.unchecked.length - 100} more (all are in report.md).`) : null));
  const h = report.health;
  out.append(el('details', { class: 'card' }, el('summary', {}, 'Report health and files read'), el('ul', { class: 'small' }, [`Rules run: ${h.rulesRun.join(', ')}`, ...h.rulesNotRun.map((n) => `Not run (${n.rules.join(', ')}): ${clean(n.reason, 300)}`), ...h.rejected.map((n) => `File ${n.file + 1} could not be read.`), ...h.notes.map((n) => clean(n, 300)), ...h.blindSpots.map((n) => 'Blind spot: ' + clean(n, 300)), `Line dictionary: ${h.dictionary}`].map((t) => el('li', {}, t)))));
  const t = $('#results-title'); t.focus(); t.scrollIntoView({ block: 'start' }); say(`Check finished. ${plural(report.findings.length, 'finding')}: ${S.tiers.confirmed.count} confirmed, ${S.tiers.needs_review.count} in needs review, ${S.tiers.estimate.count} estimates, ${S.tiers.listing.count} suspicions, ${S.tiers.held.count} with a file problem.`);
}

function rowsTable(f, settlements) {
  const wrap = el('div', { class: 'tbl' });
  if (!f.refs?.length) { wrap.append(el('p', { class: 'small mut' }, 'No settlement rows. This finding compares numbers from two files or from your own input.')); return wrap; }
  const cache = new Map(); const lines = (fi) => { if (!cache.has(fi)) cache.set(fi, String(settlements[fi] ?? '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)); return cache.get(fi); };
  const cols = ['posted-date', 'sku', 'amount-description', 'quantity-purchased', 'amount', 'order-id']; const shown = f.refs.slice(0, 20);
  const tb = el('table', { class: 'stack' }, el('thead', {}, el('tr', {}, ['Reference', ...cols].map((c) => el('th', { scope: 'col' }, c)))));
  const body = el('tbody');
  for (const r of shown) { const ls = lines(r.file), head = (ls[0] ?? '').split('\t').map((x) => x.trim().toLowerCase()), cells = (ls[r.line - 1] ?? '').split('\t'); const ref = `${clean(rnames()[r.file] ?? 'file ' + (r.file + 1), 40)}, line ${r.line}`; body.append(el('tr', {}, el('td', { 'data-h': 'Reference' }, ref), cols.map((c) => el('td', { 'data-h': c }, clean(cells[head.indexOf(c)] ?? '', 80))))); }
  tb.append(body); wrap.append(tb, el('p', { class: 'small mut' }, `Showing ${shown.length} of ${plural(f.refsTotal, 'row')}. ${f.refsTotal > shown.length ? 'All rows are in the evidence file. ' : ''}Line numbers are the physical lines of your file (line 1 is the header).`));
  return wrap;
}

// Findings that cite some of the same settlement lines. This is a fact about the citations (file and line), not a figure: the page compares no amounts and says nothing about totals.
function sameLinesEl(f, report) {
  const key = (r) => `${r.file}:${r.line}`; const mine = new Set((f.refs ?? []).map(key)); if (!mine.size) return null;
  const numbering = new Map(orderByCurrency(report.findings).map((x, i) => [x, i + 1]));
  const others = report.findings.filter((x) => x !== f && (x.refs ?? []).some((r) => mine.has(key(r))));
  if (!others.length) return null;
  return el('div', { class: 'small same-lines' }, el('p', {}, others.length === 1 ? `Finding ${numbering.get(others[0])} cites some of the same lines as this one.` : `${others.length} other findings cite some of the same lines as this one.`),
    others.map((o) => el('button', { type: 'button', class: 'alt sm', onclick: () => { const c = $('#f-' + numbering.get(o)); if (c) { c.scrollIntoView({ block: 'start' }); c.focus(); } } }, 'Go to finding ' + numbering.get(o))));
}

function findingCard(f, n, report, settlements) {
  const t = tierOf(f), ex = explain(f, n), flags = reviewFlags(f, report);
  // The next step, the timing sentence and the blockers are the export's own (src/report/next-step.js, the same call the bundle makes): the page writes none of them.
  const ns = nextStep(f, { rank: n, state: claimStateOf(f), fileNames: BOOK.all().map((e) => e.fileName), generatedAt: GEN });
  const rows = el('div'); const det = el('details', {}, el('summary', {}, 'Show the rows, assumptions and downloads'), rows);
  det.addEventListener('toggle', () => { if (!det.open || rows.childNodes.length) return;
    rows.append(el('h4', {}, `Underlying rows (${f.refsTotal})`), rowsTable(f, settlements), f.assumptions?.length ? el('div', {}, el('h4', {}, 'Assumptions'), el('ul', { class: 'small' }, f.assumptions.map((a) => el('li', {}, clean(a, 300))))) : null,
      ); });
  // downloads must exist without opening the details (stable names, same numbering as the zip)
  const heldCard = Array.isArray(f.claimHold) && f.claimHold.length;
  const dls = BUNDLE ? el('p', { class: 'small' }, fileLink(`evidence-${n}.csv`, null, 'text/csv'), ' ', heldCard ? null : fileLink(`case-text-${n}.txt`, null, 'text/plain'), ' ', heldCard ? null : fileLink(`submission-${n}.csv`, null, 'text/csv')) : null;
  const cl = heldCard ? null : checklistEl(f, n, BOOK);
  // The engine's status is a lowercase fragment; it is folded into the confidence line as a sentence, never printed on its own line.
  const statusSentence = (v) => { const t = clean(v, 200).trim(); return t ? t[0].toUpperCase() + t.slice(1).replace(/[.]*$/, '.') : ''; };
  return el('article', { class: 'card finding t-' + t, id: 'f-' + n, tabindex: '-1', 'aria-labelledby': 'ft-' + n },
    el('div', { class: 'head' }, el('span', { class: 'badge b-rev' }, 'Finding ' + n), tierBadge(t), filingBadge(f) ?? (typeof f.filingState === 'string' ? null : submitBadge(f)), flags.length ? el('span', { class: 'badge b-warn' }, `Points to settle (${flags.length})`) : null),
    el('h3', { id: 'ft-' + n }, clean(f.title, 300)), amountEl(f), routeLabelEl(f),
    el('div', { class: 'kv' }, el('b', {}, 'Why it appeared'), ex.why),
    typeof f.fileWording === 'string' && f.fileWording ? el('div', { class: 'kv' }, el('b', {}, 'Name in your file (shown as written)'), el('code', {}, f.fileWording)) : null,
    sameLinesEl(f, report),
    el('p', { class: 'small' }, 'Formula: ' + clean(f.formula, 700)),
    el('p', { class: 'small mut' }, `Rule ${f.rule}${f.firstDay ? ', first posted ' + f.firstDay : ''}, ${plural(f.refsTotal, 'row')}. ${confidenceText(f)}${f.status ? ` Status: ${statusSentence(f.status)}` : ''}`),
    flags.length ? el('ul', { class: 'flags' }, flags.map((x) => el('li', {}, x))) : null,
    el('p', { class: 'dnp' }, el('b', {}, 'What this does not prove: '), f.doesNotProve),
    typeof f.filingState === 'string' ? filingBlockersEl(f) : blockerList(f),
    el('div', { class: 'next-block' }, el('p', { class: 'next' }, el('b', {}, 'Next step: '), ns.action), ns.claimType ? el('p', { class: 'small' }, el('b', {}, 'What to ask for: '), ns.claimType) : null,
      ns.attach.length ? el('p', { class: 'small' }, el('b', {}, 'Attach: '), ns.attach.join('; ')) : null, el('p', { class: 'small timing' }, el('b', {}, 'Timing: '), ns.deadlineText),
      ns.blockers.length ? el('div', { class: 'small' }, el('b', {}, heldCard ? 'Why this is in needs review:' : 'Before sending, note:'), el('ul', {}, ns.blockers.map((b) => el('li', {}, b)))) : null),
    cl ? el('details', { class: 'checklist-wrap', open: true }, el('summary', {}, 'What Amazon asks for, and what you still need'), cl) : null,
    dls, det);
}

// ---- demo ----
$('#demo').addEventListener('click', async () => {
  invalidateRun(); clearResults(); let g;
  try { g = generate({ seed: 7, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }] }); } catch { out.append(el('div', { class: 'card', role: 'alert' }, 'The demo data is not available in this build.')); return; }
  resetState(); rejections = { settle: [], preview: null, declared: null, rulepack: null };
  const F = (t, n) => new File([t], n, { type: 'text/plain' });
  state.settlements = g.files.map((t, i) => F(t, `SYNTHETIC-settlement-${i + 1}.txt`)); state.synthetic = true; state.names = state.settlements.map((f) => f.name); state.infos = g.files.map((t) => validateSettlement(t));
  state.feePreview = F(g.feePreview, 'SYNTHETIC-fee-preview.txt'); state.previewName = state.feePreview.name; state.previewInfo = validatePreview(g.feePreview);
  const dcsv = ['sku,longest,median,shortest,dimUnit,weight,weightUnit', ...g.declared.map((d) => [d.sku, d.longest, d.median, d.shortest, d.dimUnit, Number(d.weight.toFixed(3)), d.weightUnit].join(',') /* the generator gives 0.6000000000000001; the parser rightly refuses it, so the demo file is written at 3 decimals */)].join('\n');
  state.declared = F(dcsv, 'SYNTHETIC-dimensions.csv'); state.declaredName = state.declared.name; state.declaredInfo = validateDeclared(dcsv);
  afterChange(); run();
});
afterChange();
