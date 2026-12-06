// Engine orchestration. Rules run in one fixed order; each rule returns its own findings, explained, unchecked and health lines,
// merged here in that order. Claimability and totals are decided by the gate (src/gate/apply.js), not by the rules.
import { CARRIED, DEFAULTS, NOT_PROVE, RunMedian, sameStore, r2, plainList, plainToken, pl, vb } from './shared.js';
import { REASON_CAP } from '../office/confirmations.js';
import { DICTIONARY_SOURCE } from '../dictionary.js';
import { LIMITS } from '../ingest/settlement.js';
import { loadFiles } from './derive/load.js';
import { deriveFeeLines, classify } from './derive/fee-lines.js';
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
import { deriveClaimHolds } from './derive/claim-holds.js';
export { DEFAULTS, NOT_PROVE, RunMedian };

/** Fixed rule order. Derived data blocks sit where the v1 code computed them, so output order is unchanged. */
export const MAX_UNCLASSIFIED_DESCRIPTIONS = 2000;
export const RULE_ORDER = ['D1', 'D2', 'D4', 'D3', 'D9', 'D5', 'D6', 'D7', 'D8', 'D10'];

function merge(c, res) {
  // Loops, never push(...array): one entry per SKU can exceed ~125k elements, which overflows the call stack.
  const addAll = (to, from) => { for (const x of from) to.push(x); };
  addAll(c.findings, res.findings); addAll(c.explained, res.explained); addAll(c.unchecked, res.unchecked);
  for (const k of ['rulesRun', 'rulesNotRun', 'dataQuality', 'notes']) addAll(c.health[k], res.health[k]);
}

export function runAudit(input = {}, userParams = {}, hooks = {}) {
  // Progress goes out through hooks (third argument), never through params: the report embeds params and a function there breaks postMessage.
  const emit = (o) => { if (typeof hooks?.guard === 'function') hooks.guard(); try { if (typeof hooks?.onProgress === 'function') hooks.onProgress({ rulesTotal: RULE_ORDER.length, ...o }); } catch { /* a throwing hook never fails the run */ } };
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
  // Decision 6, applied rather than extended (red team pass 3). The tool never decides identity alone, and it never hard-blocks a person:
  // the only refusal left is the same bytes twice, which is not an identity question at all. Every other suspected duplicate is a HOLD with
  // its evidence in front of a person - how many lines two files share on the loose key, out of how many, and which columns differ on those
  // shared lines and in how many rows - and nothing is counted until that person records which of the two things it is.
  if (c.overlap.length) {
    // The caller hands the engine the decoded text (src/server/check-run.js), so identity of bytes is compared on the text it read.
    const entryOf = (i) => input.settlements?.[i];
    // `bytes` on a chunked-read entry is a byte COUNT, not content: two different files of one size are not the same bytes (red team: audit-differential, same_order_two_files).
    // A chunked read states its identity instead: the content digest and length of the text it read. Content is compared as content, a digest as a digest, never one as the other.
    const bytesOf = (i) => { const v = entryOf(i); if (v == null) return null; if (typeof v === 'string') return v; const t = v.text ?? v.bytes ?? null; return typeof t === 'string' || t instanceof Uint8Array ? t : null; };
    const identityOf = (i) => { const v = entryOf(i); return v != null && typeof v === 'object' && typeof v.identity === 'string' && v.identity !== '' ? v.identity : null; };
    // Same bytes, byte for byte, without a node built-in: this module is also loaded by the page.
    const sameBytes = (a, b) => {
      if (!a || !b) return false;
      const x = a instanceof Uint8Array ? a : new TextEncoder().encode(String(a)); const y = b instanceof Uint8Array ? b : new TextEncoder().encode(String(b));
      if (x.length !== y.length) return false; for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return false; return true;
    };
    const identical = c.overlap.filter((o) => sameBytes(bytesOf(o.files[0]), bytesOf(o.files[1])) || (identityOf(o.files[0]) != null && identityOf(o.files[0]) === identityOf(o.files[1])));
    if (identical.length) { const t = 'The same file was uploaded more than once: ' + identical.map((o) => `files ${o.files[0] + 1} and ${o.files[1] + 1} hold exactly the same text`).join('; ') + '. Findings were not run, so no row is counted twice.'; health.notes.push(t); return { ok: false, findings, explained, unchecked, health, params: p, error: 'DUPLICATE_UPLOAD', message: `${t} Remove the second copy and run again.` }; }
    // A person's decision is an event like a confirmation: named, timed, and withdrawable. Until one covers a pair, the pair is held.
    const decisions = (Array.isArray(input.events) ? input.events : []).filter((e) => e && e.type === 'overlap_decision');
    // The decisions are folded in order, not taken as the last one seen: a withdrawal after a decision puts the pair back on hold, and a
    // withdrawal is never read as a choice. The pair may also have been recorded in either order.
    // The decision log is folded once, in load.js, and this reads that single result: the bucket, the page and the pack cannot tell a person two
    // different stories about the same pair. A decision that failed validation there is said here, in plain words, and the pair stays held.
    const excluded = new Set();
    const unresolved = [];
    const pairKeyOf = (f) => `${Math.min(f[0], f[1])}|${Math.max(f[0], f[1])}`;
    for (const o of c.overlap) {
      const d = c.resolutions?.get?.(pairKeyOf(o.files)) ?? null;
      if (!d) { unresolved.push(o); continue; }
      if (d.choice === 'different_files') { const keep = Number.isInteger(d.keep) ? d.keep : o.files[0]; for (const f of o.files) if (f !== keep) excluded.add(f); }
      // 'one_settlement': both files are read together, and a line they share is counted once (the cross-file dedupe below does that).
    }
    if (excluded.size) { for (let i = all.length - 1; i >= 0; i -= 1) if (excluded.has(all[i].file)) all.splice(i, 1); }
    // A person's act that this run cannot check is never discarded in silence: it is said in plain words, listed as needing confirmation, and the pair
    // stays held. A refusal that leaves no trace is a defect of its own, whatever the reason for refusing.
    if ((c.overlapRefusals ?? []).length) {
      health.overlapRefusals = c.overlapRefusals.map((r) => ({
        files: r.files.map((x) => x + 1),
        needsConfirmation: true,
        // The owner's rule for every client-facing sentence: no internal term, no field name, no code, no "evidence", no "snapshot", no "this run".
        // Say what happened to the money and what to do next. The reason itself stays in the record above, where it can be checked, not in the sentence.
        text: `We could not apply the choice you made earlier about files ${r.files[0] + 1} and ${r.files[1] + 1}, because it was not saved with the files as they are now. Nothing from them is counted until you make the choice again.`,
      }));
      for (const r of health.overlapRefusals) health.dataQuality.push(r.text);
    }
    if (c.dedupedLines && !unresolved.length && !excluded.size) health.dataQuality.push(`${pl(c.dedupedLines, 'order line', 'order lines')} also ${vb(c.dedupedLines, 'appears', 'appear')} in another file you uploaded (same order, item, description, date and amount) and ${vb(c.dedupedLines, 'was', 'were')} counted once.`);
    if (unresolved.length) {
      health.overlaps = unresolved.map((o) => ({ files: o.files.map((x) => x + 1), shared: o.shared, of: o.of, key: o.key ?? null, keyShared: o.keyShared ?? o.shared, keyOf: o.keyOf ?? o.of, perKey: o.perKey ?? [], settlementIds: o.settlementIds ?? [], differing: o.differing ?? [] }));
      for (const o of unresolved) {
        const differ = (o.differing ?? []).length ? `On the lines that match on that key, these columns differ: ${o.differing.map((d) => `${d.label} in ${d.rows} ${d.rows === 1 ? 'row' : 'rows'}`).join(', ')}.` : 'On the lines that match on that key, no descriptive column differs: the lines are the same figures, described the same way.';
        const perKey = (o.perKey ?? []).length ? ` By key: ${o.perKey.map((k) => `${k.key} ${k.shared} of ${k.of}`).join('; ')}.` : '';
        const ids = o.settlementIds ?? [];
        const idA = ids[0] ?? [], idB = ids[1] ?? [];
        const idText = idA.length && idB.length && !(idA.length === 1 && idB.length === 1 && idA[0] === idB[0])
          ? ` File ${o.files[0] + 1} states settlement ${plainToken(idA.join(', '), 'one settlement')} and file ${o.files[1] + 1} states settlement ${plainToken(idB.join(', '), 'one settlement')}; the tool cannot tell a second settlement from a copy whose settlement id was edited.`
          : '';
        health.dataQuality.push(`Uploaded files ${o.files[0] + 1} and ${o.files[1] + 1}: share ${o.keyShared ?? o.shared} of ${o.keyOf ?? o.of} lines on the strongest key, ${o.key ?? 'order id, amount and day'}.${perKey}${idText} ${differ} The tool cannot tell a copy from a legitimate repeat of the same figures, so nothing from these files is counted until someone records which one it is: one settlement, checked together, or different files, of which only one is checked.`);
      }
      // A resolved pair is not enough. While any suspected pair is unresolved we do not know whether the lines those files share are one posting or two,
      // so every figure that depends on any file in any suspected pair is unknown. Those files are held entirely, not only the lines inside the pair:
      // a figure shown as counted while a question about its files is open is a number nobody can stand behind.
      { const touched = new Set(); for (const o of c.overlap) for (const f of o.files) touched.add(f);
        for (const f of touched) if (!unverifiedFiles.includes(f)) unverifiedFiles.push(f); }
      // Two client states, two sentences. This one is us not knowing, never the file being wrong: it must not read as the person's error.
      health.dataQuality.push('We cannot count the figures from these files yet, because a question about them is still open: they may be one settlement checked together, or different files of which only one is used. Nothing from them is counted until that question is answered.');
      // The lines the cross-file dedupe dropped are held, not counted, while the pair that shares them is unresolved.
      if (c.dedupedLines) health.dataQuality.push(`${pl(c.dedupedLines, 'order line', 'order lines')} also ${vb(c.dedupedLines, 'appears', 'appear')} in another file you uploaded (same order, item, description, date and amount) and ${vb(c.dedupedLines, 'was', 'were')} held, not counted: nothing from these files is counted until someone records which one it is.`);
      // One answer to "do these lines repeat": D8 lists the same pairs, with the same counts and the same key the engine matched on, so the
      // identical-lines check and the hold cannot tell a person two different stories. D8's own exact-field comparison stays as the narrower
      // check it is; it is not the thing that decides whether a suspected pair is reported.
      c.suspectedPairs = unresolved.map((o) => ({ files: o.files, key: o.key ?? 'order id, amount and day', shared: o.keyShared ?? o.shared, of: o.keyOf ?? o.of, differing: o.differing ?? [], perKey: o.perKey ?? [] }));
    }
  } else if (c.dedupedLines) {
    // Partly overlapping files that never reach the suspect threshold still drop a repeated line, and that has to be said. This sentence lived in
    // loadFiles until 7a2827e7 moved it here, inside the branch that only runs when a pair is suspected, so on a plain partial overlap the person was
    // told nothing while a line had been counted once. F12c and the upload-order test caught it.
    health.dataQuality.push(`${pl(c.dedupedLines, 'order line', 'order lines')} also ${vb(c.dedupedLines, 'appears', 'appear')} in another file you uploaded (same order, item, description, date and amount) and ${vb(c.dedupedLines, 'was', 'were')} counted once.`);
  }

  { // W2d: runs before deriveFeeLines (the expensive step), classifying with the same dictionary mapping. Refusal, not a cap that drops rows: every distinct unrecognised (amount type, description) pair becomes its own listed line. Amazon's descriptions are a closed set, so a file with thousands of different ones is not a normal report; listing them all would produce a report of hundreds of MB. Nothing is dropped and no number is produced.
    const pairs = new Set(); for (const x of all) if (classify(x.amountType, x.desc) === 'unclassified') { pairs.add(x.amountType + '\u0000' + x.desc); if (pairs.size > MAX_UNCLASSIFIED_DESCRIPTIONS) break; }
    if (pairs.size > MAX_UNCLASSIFIED_DESCRIPTIONS) { const t = `The files have more than ${MAX_UNCLASSIFIED_DESCRIPTIONS} different amount descriptions that are not in our list of values. Findings were not run.`; health.notes.push(t); return { ok: false, findings, explained, unchecked, health, params: p, error: 'TOO_MANY_UNCLASSIFIED_DESCRIPTIONS', message: `${t} A normal settlement report uses a small fixed set of descriptions, so this file may not be an unchanged Amazon report. No line was dropped and no amount was computed. Check that the right file was chosen, or split it and run the parts separately.` }; } }
  Object.assign(c, deriveFeeLines(c));
  Object.assign(c, deriveSteps(c)); for (const sk of c.shortChangeSkus.slice(0, 5)) c.health.notes.push(`SKU ${plainToken(sk, 'one SKU')}: a fee change lasted fewer than ${c.p.minRun} rows and then went back. It is counted in coverage and not listed as a finding.`); Object.assign(c, deriveGlobals(c));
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
  deriveClaimHolds(c); // a claim that needs a report this run does not hold is not claimable: decided here, before the gate sets totals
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
  return { ok: true, partial: filesNotRead.length > 0 || rowsSkipped > 0, rowsSkipped, rowsSkippedByFile, blindSpots: health.blindSpots, encodings: health.encodings ?? [], ingestSummary: health.ingest ?? [], filesAudited, filesNotRead, reliable: badFiles.length === 0 && unverifiedFiles.length === 0, addsUp: badFiles.length === 0, completenessChecked: unverifiedFiles.length === 0, coverage, dataQuality: health.dataQuality, findings, explained, unchecked, health, params: p, totalsByCurrency, totals, totalsNote: 'Totals add findings by currency. Findings can overlap (for example a step and a preview gap on the same SKU), so the sum can double count. Use the list, not the sum, for a case.' };
}
