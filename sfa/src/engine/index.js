// Engine orchestration. Rules run in one fixed order; each rule returns its own findings, explained, unchecked and health lines,
// merged here in that order. Claimability and totals are decided by the gate (src/gate/apply.js), not by the rules.
import { CARRIED, DEFAULTS, NOT_PROVE, RunMedian, sameStore, r2, plainList, plainToken, pl, vb } from './shared.js';
import { DICTIONARY_SOURCE } from '../dictionary.js';
import { LIMITS } from '../ingest/settlement.js';
import { loadFiles } from './derive/load.js';
import { deriveFeeLines } from './derive/fee-lines.js';
import { deriveSteps } from './derive/steps.js';
import { deriveGlobals } from './derive/globals.js';
import { derivePreview } from './derive/preview.js';
import { derivePack } from './derive/pack.js';
import { buildCoverage } from './derive/coverage.js';
import { runD1 } from './rules/d1-unit-fee-step.js';
import { runD2 } from './rules/d2-global-change.js';
import { runD4 } from './rules/d4-charged-vs-preview.js';
import { runD3 } from './rules/d3-dimensions.js';
import { runD9 } from './rules/d9-tier-crossing.js';
import { runD5 } from './rules/d5-referral-rate.js';
import { runD6 } from './rules/d6-surcharge.js';
import { runD7 } from './rules/d7-unclassified.js';
import { runD8 } from './rules/d8-duplicates.js';
import { runD10 } from './rules/d10-refund-fee.js';
import { applyCarryHoldsDeep } from './derive/carry-deep.js';
import { applyGate } from '../gate/apply.js';
import { applyFeeCalendar } from './derive/calendar.js';
import { applyClaimWindows } from './derive/windows.js';
export { DEFAULTS, NOT_PROVE, RunMedian };

/** Fixed rule order. Derived data blocks sit where the v1 code computed them, so output order is unchanged. */
export const RULE_ORDER = ['D1', 'D2', 'D4', 'D3', 'D9', 'D5', 'D6', 'D7', 'D8', 'D10'];

function merge(c, res) {
  // Loops, never push(...array): one entry per SKU can exceed ~125k elements, which overflows the call stack.
  const addAll = (to, from) => { for (const x of from) to.push(x); };
  addAll(c.findings, res.findings); addAll(c.explained, res.explained); addAll(c.unchecked, res.unchecked);
  for (const k of ['rulesRun', 'rulesNotRun', 'dataQuality', 'notes']) addAll(c.health[k], res.health[k]);
}

export function runAudit(input = {}, userParams = {}, hooks = {}) {
  // Progress goes out through hooks (third argument), never through params: the report embeds params and a function there breaks postMessage.
  const emit = (o) => { try { if (typeof hooks?.onProgress === 'function') hooks.onProgress({ rulesTotal: RULE_ORDER.length, ...o }); } catch { /* a throwing hook never fails the run */ } };
  let rulesDone = 0; const rules = (id, fn) => { emit({ stage: 'rules', rule: id, rulesDone }); merge(c, fn(c)); rulesDone++; emit({ stage: 'rules', rule: id, rulesDone }); };
  if (input === null || typeof input !== 'object') input = {}; // runAudit(null) returns NO_INPUT, not a raw TypeError (F S-5)
  const p = { ...DEFAULTS };
  const health = { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], dictionary: DICTIONARY_SOURCE, blindSpots: [], dataQuality: [] };
  // Every setting is checked once, here: a finite number inside its range, else the default is kept and the report says so. Never "no problem found" because a threshold became NaN, 0 or negative.
  // int: whole numbers only. Reals must be above 0. Percentages stop at 100. maxRows can lower the row cap, never lift it past the hard one.
  const RANGE = { minBase: [1, 1e6, true], minRun: [1, 1e6, true], globalMinSkus: [1, 1e6, true], maxRefs: [1, 1e6, true], renameMaxGapDays: [1, 3650, true], maxRows: [1, LIMITS.maxRows, true],
    stepPct: [0, 100], levelTolPct: [0, 100], priceBandPct: [0, 100], dimTolPct: [0, 100], previewTolPct: [0, 100], globalSharePct: [0, 100], baselineMinRatioPct: [0, 100],
    stepAbs: [0, 1e6], levelTolAbs: [0, 1e6], previewTolAbs: [0, 1e6], surchargeTolAbs: [0, 1e6], refStepPts: [0, 100], globalSpreadPts: [0, 100] };
  for (const [k, v] of Object.entries(userParams ?? {})) {
    const r = RANGE[k];
    if (!r) { if (!(k in DEFAULTS)) p[k] = v; continue; } // keys the engine does not know are passed through unchanged, as before
    const [lo, hi, int] = r; const ok = typeof v === 'number' && Number.isFinite(v) && v <= hi && (int ? Number.isInteger(v) && v >= lo : v > lo);
    if (ok) { p[k] = v; if (v !== DEFAULTS[k]) health.dataQuality.push(k === 'maxRows' ? `Your row limit of ${v} lines per file is in use (a summary line counts as one).` : `Your setting "${k}" = ${v} is in use instead of the default ${DEFAULTS[k]}.`); } else health.dataQuality.push(`The setting "${k}" was not ${int ? `a whole number from ${lo} to ${hi}` : `a number above ${lo} and up to ${hi}`}, so ${k in DEFAULTS ? `its default (${DEFAULTS[k]})` : 'the built-in limit'} was used.`);
  }
  const findings = [], explained = [], unchecked = [];
  if (input.declared != null && !Array.isArray(input.declared)) { input = { ...input, declared: undefined }; health.dataQuality.push('The declared dimensions were not a list, so they were ignored and the dimension check did not run.'); } // F S-5
  const c = { input, p, health, findings, explained, unchecked };
  emit({ stage: 'read', rulesDone: 0 });
  Object.assign(c, loadFiles(c));
  const { all, badFiles, unverifiedFiles } = c;
  CARRIED.clear(); for (const r of all) if (r.currencyAssumed) CARRIED.add(r.file + ':' + r.line);
  if (!all.length) return { ok: false, findings, explained, unchecked, health, params: p, error: health.rejected[0]?.error ?? 'NO_INPUT', message: health.rejected[0]?.message ?? 'No settlement file was given.' };

  // Same settlement id in several files is normal (Amazon splits a settlement). Only repeated ORDER LINES make a duplicate upload.
  if (c.overlap.length) { const t = 'Uploaded files ' + c.overlap.map((o) => `${o.files[0] + 1} and ${o.files[1] + 1} share ${o.shared} of ${o.of} ${o.orderless ? 'lines' : 'order lines'}`).join('; ') + '. Findings were not run, so no row is counted twice.'; health.notes.push(t); return { ok: false, findings, explained, unchecked, health, params: p, error: 'DUPLICATE_UPLOAD', message: 'Some of the same order lines appear in more than one uploaded file (' + t.replace(/\.$/, '') + '). Remove the copy and run again.' }; }

  Object.assign(c, deriveFeeLines(c)); Object.assign(c, deriveSteps(c)); for (const sk of c.shortChangeSkus.slice(0, 5)) c.health.notes.push(`SKU ${plainToken(sk, 'one SKU')}: a fee change lasted fewer than ${c.p.minRun} rows and then went back. It is counted in coverage and not listed as a finding.`); Object.assign(c, deriveGlobals(c));
  emit({ stage: 'prepare', rows: all.length, rowsTotal: all.length, rulesDone: 0 });
  rules('D1', runD1); rules('D2', runD2); applyFeeCalendar(c);
  Object.assign(c, derivePreview(c)); rules('D4', runD4);
  Object.assign(c, derivePack(c)); rules('D3', runD3); rules('D9', runD9);
  rules('D5', runD5); rules('D6', runD6); rules('D7', runD7); rules('D8', runD8); rules('D10', runD10);
  emit({ stage: 'gate', rulesDone });
  // Lines with no order id repeated in another file were counted in each file (they cannot be matched safely, so they are not dropped). Hold every finding on those SKUs for review.
  if (c.orderlessRepeat?.size) for (const f of findings) { const sk = [f.sku, ...(f.skus ?? [])].filter((k) => k && c.orderlessRepeat.has(k)); if (!sk.length) continue; const n = sk.reduce((a, k) => a + c.orderlessRepeat.get(k), 0); const text = `${pl(n, 'line with no order id', 'lines with no order id')} for ${sk.length === 1 ? 'this SKU' : 'these SKUs'} ${vb(n, 'appears', 'appear')} in more than one file, so this figure may count ${n === 1 ? 'it' : 'them'} twice. Check the files before filing.`; f.holds = [...(f.holds ?? []), { code: 'NEEDS_REVIEW', text }]; }

  // Final review finding 1 (and QA A, D): identical repeated lines (same type, order, item, shipment, adjustment, SKU, amount, day, quantity, currency) for a SKU. A fee step on that SKU may count the repeats as separate excess, so every money finding on that SKU and currency is held for review (fail closed). Rows with no order id count too, within one file (D8 skips them). Scope: SKU + currency across the whole run, not marketplace. Near-duplicates that differ in day or shipment id are NOT detected (they can be real separate charges). D8 keeps its own state.
  { const seen = new Map(), dup = new Map(); for (const x of all) { if (!x.sku || x.cls === 'unclassified' && !x.desc) continue; const k = [x.orderId ? '' : x.file, x.type, x.orderId, x.orderItemCode, x.shipmentId, x.adjustmentItemId, x.sku, x.amountType, x.desc, x.amount, x.day, x.qty, x.currency].join('|'); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); if (n === 2) { const sk = x.sku + '|' + (x.currency ?? ''); dup.set(sk, (dup.get(sk) ?? 0) + 1); } }
    if (dup.size) for (const f of findings) { if (f.rule === 'D8' || f.rule === 'D7') continue; const sk = [f.sku, ...(f.skus ?? [])].filter(Boolean).filter((k) => dup.has(k + '|' + (f.currency ?? ''))); if (!sk.length) continue; const n = sk.reduce((a, k) => a + dup.get(k + '|' + (f.currency ?? '')), 0); f.holds = [...(f.holds ?? []), { code: 'NEEDS_REVIEW', dupLines: true, text: `The file has ${pl(n, 'group', 'groups')} of identical lines (same order, item, amount, day and quantity) for ${sk.length === 1 ? 'this SKU' : 'these SKUs'}, so this figure may count the repeats as separate charges. Check the file for a repeated upload or a repeated export before filing.` }]; } }
  // Round 2 (claims audit A): the same order, item, description and amount repeated with a different posted day or shipment id (a shifted re-export looks like this). Real split shipments look the same, so this only HOLDS for a check; it is never a duplicate verdict.
  { const nearSeen = new Map(), nearDup = new Map(); for (const x of all) { if (!x.sku || !x.orderId || x.cls === 'unclassified' && !x.desc) continue; const k = [x.type, x.orderId, x.orderItemCode, x.sku, x.amountType, x.desc, x.amount, x.currency].join('|'); const n = (nearSeen.get(k) ?? 0) + 1; nearSeen.set(k, n); if (n === 2) { const sk = x.sku + '|' + (x.currency ?? ''); nearDup.set(sk, (nearDup.get(sk) ?? 0) + 1); } }
    if (nearDup.size) for (const f of findings) { if (f.rule === 'D7' || f.rule === 'D8') continue; const sk = [f.sku, ...(f.skus ?? [])].filter(Boolean).filter((k) => nearDup.has(k + '|' + (f.currency ?? ''))); if (!sk.length || (f.holds ?? []).some((h) => h.dupLines)) continue; const n = sk.reduce((a, k) => a + nearDup.get(k + '|' + (f.currency ?? '')), 0); f.holds = [...(f.holds ?? []), { code: 'NEEDS_REVIEW', nearDupLines: true, text: `The file has ${pl(n, 'group', 'groups')} of lines with the same order, item, description and amount that differ only in posted day or shipment for ${sk.length === 1 ? 'this SKU' : 'these SKUs'}. These can be separate shipments or a repeated export, so this figure may count a repeat as a separate charge. Check the file before filing.` }]; } }
  applyCarryHoldsDeep(findings, all); // ingest-owned hook (W1): findings that rest on a carried currency are held for review
  applyClaimWindows(c);
  { // Finding ids must be unique. Two series of one SKU in different marketplaces or currencies can otherwise produce the same id; the id then names the currency and marketplace.
    const seen = new Map(); for (const f of findings) seen.set(f.id, (seen.get(f.id) ?? 0) + 1);
    const used = new Set(); for (const f of findings) { if (seen.get(f.id) > 1) { const base = `${f.id}:${f.currency ?? ''}:${f.marketplace ?? ''}`; let id = base, n = 2; while (used.has(id)) id = `${base}:${n++}`; f.id = id; } used.add(f.id); } }
  for (const f of findings) { // see unlinkedReversals in derive/fee-lines.js: a positive fee line we could not link might reduce this figure
    if (f.rule !== 'D1' && f.rule !== 'D4') continue;
    const u = (c.unlinkedReversals ?? []).filter((x) => x.cur === (f.currency ?? '') && (!x.mkt || !f.marketplace || sameStore(x.mkt, f.marketplace)) && (!x.sku || x.sku === f.sku));
    if (u.length) f.unlinkedReversals = { count: u.length, amount: r2(u.reduce((s, x) => s + x.amount, 0)), refs: u.slice(0, 10).map((x) => ({ file: x.file, line: x.line, amount: x.amount })) };
  }
  const { totalsByCurrency, totals } = applyGate(c);
  health.coverage = { ...(health.coverage ?? {}), rowsUsed: all.length, feeLinesUsed: c.fee.length, skusWithEnoughData: c.activeSkus.size, marketplaces: plainList(c.mkts, 'marketplace'), currencies: plainList(c.curs, 'currency') };
  const coverage = buildCoverage(c, findings, (f) => f.claimState); health.coverage = { ...health.coverage, ...coverage };
  const filesNotRead = health.rejected.filter((x) => x.file != null).map((x) => ({ file: x.file, error: x.error })); const filesAudited = health.files.map((x) => x.file);
  // Rows a parsed file could not read are lost data too: counted per file with reasons, and they make the run partial.
  const { rowsSkipped, rowsSkippedByFile } = coverage; // computed once, in buildCoverage
  return { ok: true, partial: filesNotRead.length > 0 || rowsSkipped > 0, rowsSkipped, rowsSkippedByFile, blindSpots: health.blindSpots, encodings: health.encodings ?? [], ingestSummary: health.ingest ?? [], filesAudited, filesNotRead, reliable: badFiles.length === 0 && unverifiedFiles.length === 0, completenessChecked: unverifiedFiles.length === 0, coverage, dataQuality: health.dataQuality, findings, explained, unchecked, health, params: p, totalsByCurrency, totals, totalsNote: 'Totals add findings by currency. Findings can overlap (for example a step and a preview gap on the same SKU), so the sum can double count. Use the list, not the sum, for a case.' };
}
