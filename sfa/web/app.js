import { runAudit } from '../src/engine.js';
import { findingsCsv, evidencePack, reportMarkdown, clean } from '../src/export.js';
import { generate } from '../gen/generate.js';
import { decodeBytes } from '../src/parse.js';
const $ = (s) => document.querySelector(s), out = $('#out');
const el = (t, props = {}, ...kids) => { const e = document.createElement(t); for (const [k, v] of Object.entries(props)) k === 'class' ? (e.className = v) : e.setAttribute(k, v); for (const x of kids.flat()) if (x != null) e.append(x.nodeType ? x : String(x)); return e; };
const baseline = new Set(performance.getEntriesByType('resource').map((r) => r.name));
const tick = () => { $('#netcount').textContent = String(performance.getEntriesByType('resource').filter((r) => !baseline.has(r.name)).length); window.__netAfterLoad = Number($('#netcount').textContent); };
try { new PerformanceObserver(tick).observe({ type: 'resource', buffered: false }); } catch { /* refreshed on each action */ } setInterval(tick, 1000);
let state = { settlements: [], names: [], feePreview: null, declared: null, rulePack: null };
const readText = async (f) => { if (f.size > 150e6) throw new Error('A file is larger than the 150 MB this page can read.'); return decodeBytes(await f.arrayBuffer()).text; };
// P1-1: every input handler is wrapped. A failed read clears that input's state, empties the file picker and removes any findings
// from an earlier run, so the page never shows old findings next to a new file name.
const clearResults = () => { window.__report = null; out.replaceChildren(); };
const failInput = (e, key, label) => {
  if (key === 'settlements') { state.settlements = []; state.names = []; } else state[key] = null;
  try { e.target.value = ''; } catch { /* some browsers refuse; state is already cleared */ }
  window.__report = null; out.replaceChildren(el('div', { class: 'card', id: 'inputerr' }, el('h3', { class: 'err' }, 'That file could not be read'), el('p', {}, `${label}: ` + clean(e.__err?.message ?? 'unknown error', 200) + ' The earlier results were cleared. Nothing from this file is in use.')));
};
const onInput = (sel, key, label, fn) => $(sel).addEventListener('change', async (e) => {
  clearResults();
  try { await fn(e); } catch (err) { e.__err = err; failInput(e, key, label); }
});
onInput('#settle', 'settlements', 'Settlement file', async (e) => { const fs = [...e.target.files]; const texts = await Promise.all(fs.map(readText)); state.settlements = texts; state.names = fs.map((f) => clean(f.name, 80)); });
onInput('#preview', 'feePreview', 'Fee Preview file', async (e) => { state.feePreview = e.target.files[0] ? await readText(e.target.files[0]) : null; });
onInput('#rulepack', 'rulePack', 'Rule pack file', async (e) => { state.rulePack = e.target.files[0] ? await readText(e.target.files[0]) : null; });
onInput('#declared', 'declared', 'Declared-tier file', async (e) => { state.declared = e.target.files[0] ? parseDeclared(await readText(e.target.files[0])) : null; });
function parseDeclared(text) { const lines = text.split(/\r?\n/).filter(Boolean).slice(0, 5001); if (!lines.length) return null; const sep = lines[0].includes('\t') ? '\t' : ','; const head = lines[0].split(sep).map((h) => h.trim()); const idx = (n) => head.indexOf(n); return lines.slice(1).map((l) => { const c = l.split(sep); const g = (n) => (c[idx(n)] ?? '').trim(); return { sku: g('sku'), longest: g('longest'), median: g('median'), shortest: g('shortest'), dimUnit: g('dimUnit'), weight: g('weight'), weightUnit: g('weightUnit') }; }); }
function download(name, text, type = 'text/csv') { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }, 'Download ' + name); return a; }
function show(report, settlements) {
  window.__report = report; out.replaceChildren();
  if (!report.ok) { out.append(el('div', { class: 'card' }, el('h3', { class: 'err' }, 'The check did not run'), el('p', {}, report.message))); return; }
  if (report.dataQuality?.length) out.append(el('div', { class: 'card', id: 'dq' }, el('h3', { class: 'err' }, 'Read this first: problems with your file'), el('ul', { class: 'small' }, report.dataQuality.slice(0, 50).map((d) => el('li', {}, clean(d, 600))))));
  { const cl = Object.entries(report.totalsByCurrency), est = {}; for (const f of report.findings) if (!f.claimable && f.extraMoney) est[f.currency ?? ''] = (est[f.currency ?? ''] || 0) + f.extraMoney;
    out.append(el('div', { class: 'card', id: 'readout' }, el('h3', {}, 'What this file shows'),
      el('div', { class: 'money' }, cl.length ? cl.map(([c, v]) => `${v.toFixed(2)} ${c}`).join(' + ') : 'No claimable money figure'),
      el('p', { class: 'small' }, `${report.findings.length} finding(s). The figure adds the claimable findings that came from rows in your own file. Findings can overlap, so treat it as an upper bound for a case, not a refund.` + (Object.keys(est).length ? ` Estimates that are not counted: ${Object.entries(est).map(([c, v]) => `${v.toFixed(2)} ${c}`).join(', ')}.` : '')),
      el('p', { class: 'small mut' }, 'Nothing here shows that Amazon owes you money. It shows what your file says, so you can ask Amazon about it.'))); }
  out.append(el('h2', {}, `Findings (${report.findings.length}), sorted by money effect`));
  const tot = Object.entries(report.totalsByCurrency); if (tot.length) out.append(el('p', { class: 'mut small' }, 'Claimable findings added by currency: ' + tot.map(([c, v]) => `${v.toFixed(2)} ${c}`).join(', ') + '. ' + report.totalsNote));
  if (!report.findings.length) out.append(el('div', { class: 'card' }, 'No findings. This does not mean there are no errors. See what could not be checked below.'));
  report.findings.forEach((f, i) => {
    const pack = evidencePack(report, f, settlements);
    const card = el('div', { class: 'card' }, el('h3', {}, clean(f.title, 300)), f.money != null ? el('div', { class: 'money' }, `${f.money.toFixed(2)} ${f.currency ?? ''}`) : el('div', { class: 'mut' }, 'No money figure calculated'),
      el('p', { class: 'small' }, 'Formula: ' + clean(f.formula, 700)), el('p', { class: 'small mut' }, `Rule ${f.rule}${f.firstDay ? ', first posted ' + f.firstDay : ''}, ${f.refsTotal} row(s), confidence: ${f.confidence}`),
      f.status ? el('p', { class: 'small mut' }, clean(f.status, 200)) : null, f.deadline ? el('p', { class: 'small' }, `Deadline from the window you entered: ${f.deadline.date} (${f.deadline.windowPassed ? "the window you entered has passed" : f.deadline.daysLeft + " day(s) left"}). ${clean(f.deadline.basis, 300)}`) : null, f.windowNote ? el('p', { class: 'small err' }, clean(f.windowNote, 400)) : null,
      el('p', { class: 'small' }, el('b', {}, 'What this does not prove: '), f.doesNotProve),
      el('p', {}, download(`evidence-${i + 1}.csv`, pack.csv), ' ', download(`case-text-${i + 1}.txt`, pack.text, 'text/plain')));
    out.append(card);
  });
  if (report.explained.length) out.append(el('div', { class: 'card' }, el('h3', {}, 'Seen but not flagged'), el('ul', {}, report.explained.map((e) => el('li', { class: 'small' }, clean(e.text, 400))))));
  if (report.unchecked.length) out.append(el('div', { class: 'card' }, el('h3', {}, 'What could not be checked'), el('ul', {}, report.unchecked.slice(0, 100).map((u) => el('li', { class: 'small' }, `${u.rule} ${clean(u.sku ?? '', 80)}: ${clean(u.reason, 300)}`)))));
  const h = report.health;
  out.append(el('div', { class: 'card' }, el('h3', {}, 'Report health'), el('ul', { class: 'small' }, [`Rules run: ${h.rulesRun.join(', ')}`, ...h.rulesNotRun.map((n) => `Not run (${n.rules.join(', ')}): ${clean(n.reason, 300)}`), ...h.rejected.map((n) => `File ${n.file + 1} rejected: ${clean(n.message, 300)}`), ...h.notes.map((n) => clean(n, 300)), ...h.blindSpots.map((n) => 'Blind spot: ' + clean(n, 300)), `Line dictionary: ${h.dictionary}`].map((t) => el('li', {}, t)))),
    el('p', {}, download('findings.csv', findingsCsv(report)), ' ', download('report.md', reportMarkdown(report), 'text/markdown')));
}
function run() {
  const v = (s) => $(s).value.trim(); const input = { settlements: state.settlements, feePreview: state.feePreview ?? undefined, declared: state.declared ?? undefined, rulePack: state.rulePack ?? undefined };
  if (v('#s-pat') || v('#s-rate') || v('#s-start') || v('#s-src')) input.surcharge = { descPattern: v('#s-pat'), ratePct: v('#s-rate'), startDate: v('#s-start'), source: v('#s-src') };
  if (v('#w-days') || v('#w-asof') || v('#w-src')) input.claimWindow = { days: v('#w-days'), asOf: v('#w-asof'), source: v('#w-src') };
  if (!state.settlements.length) { show({ ok: false, message: 'Choose a settlement file first.' }, []); return; }
  let report; try { report = runAudit(input); } catch (e) { report = { ok: false, message: 'The file could not be read: ' + clean(e?.message, 200) }; }
  show(report, state.settlements); tick();
}
$('#run').addEventListener('click', run);
$('#demo').addEventListener('click', () => {
  const g = generate({ seed: 7, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }] });
  state = { settlements: g.files, names: ['synthetic'], feePreview: g.feePreview, declared: g.declared };
  const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared }); show(r, g.files); out.prepend(el('p', { class: 'badge b-warn' }, 'SYNTHETIC demo data, not a real seller file')); tick();
});
