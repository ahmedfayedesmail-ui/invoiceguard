// File validation before analysis. Pure functions over text. Every rejection says what the file is, what is wrong, and what to do next.
import { plural } from './plural.js';
import { num } from './dom.js';
import { parseSettlement, parseFeePreview } from '../../src/parse.js';
import { parseVidr } from '../../src/ingest/vidr.js';
import { sniffKind, KIND_NAME } from './model.js';
import { proseToken, proseTokens } from './token.js';

export const MAX_BYTES = 150e6;
const reject = (title, why, next) => ({ ok: false, title, why, next });
const wrongSlot = (slot, kind) => {
  const into = { settlement: 'the Settlement report box', feepreview: 'the Fee Preview box', declared: 'the "your own dimensions" box' }[kind];
  return reject(`This is ${KIND_NAME[kind]}, not ${slot}`, `The first line of the file matches ${KIND_NAME[kind]}.`, into ? `Put it in ${into} instead, and choose ${slot} here.` : `Choose ${slot} here.`);
};

// One next step per refusal the settlement validator can receive. Every code parseSettlement can return needs a line here: a
// refusal the person is staring at must say what to do, and a code with no line silently falls to the generic sentence.
// test/e-web/refusal-next-steps.test.js holds this map and settlement.js's codes in step.
export const SETTLEMENT_NEXT_STEP = {
  EMPTY: 'Download the report again. A file with nothing in it cannot be checked.',
  OLD_FORMAT_XML: 'Download the Flat File V2 settlement report instead.',
  OLD_FORMAT_V1: 'Download the Flat File V2 settlement report instead.',
  NOT_TSV: 'Open the file you downloaded without re-saving it. Do not save it from a spreadsheet as CSV.',
  MISSING_COLUMNS: 'Check that you downloaded the Flat File V2 settlement report. If you edited the file, download it again.',
  DUPLICATE_COLUMN: 'Check that you downloaded the Flat File V2 settlement report. If you edited the file, download it again.',
  BLANK_HEADER: 'Check that you downloaded the Flat File V2 settlement report. If you edited the header row, download it again.',
  MISSING_CONTEXT_COLUMNS: 'Use the settlement report as downloaded, with all 24 columns.',
  TOO_MANY_ROWS: 'Split the report into smaller date ranges (by month, or by marketplace) and check each one.',
  MEMORY_ESTIMATE_TOO_HIGH: 'Split the report into smaller date ranges (by month, or by marketplace) and check each one. Reading this file in one go needs more memory than this computer has free.',
  MEMORY_EXHAUSTED: 'Add a smaller date range, or close other tabs and try again. This file ran out of memory while it was being read, so nothing was checked.',
  ENCODING: 'Use the file exactly as Amazon gave it, or save it as UTF-8 text.',
  NO_ROWS: 'Pick a settlement that has fee or price lines. A settlement with no sales has nothing to check.',
  TOO_LARGE: 'Download a shorter date range.',
};

export function validateSettlement(text) {
  const kind = sniffKind(text);
  if (kind === 'feepreview' || kind === 'declared') return wrongSlot('a settlement report', kind);
  if (kind === 'json') return reject('This is a JSON file, not a settlement report', 'A settlement report is a tab-delimited text file.', 'Download the Flat File V2 settlement report from your Amazon seller account.');
  const r = parseSettlement(text);
  if (!r.ok) {
    const next = SETTLEMENT_NEXT_STEP[r.error] ?? 'Download the report again from your Amazon seller account.';
    return reject('This file cannot be used as a settlement report', r.message, next);
  }
  const days = r.rows.map((x) => x.day).filter(Boolean).sort();
  const cur = [...new Set(r.rows.map((x) => x.currency).filter(Boolean))], mk = [...new Set(r.rows.map((x) => x.marketplace).filter(Boolean))];
  const warnings = []; const st = r.stats;
  const sk = st.badAmount + st.badDate + st.ambiguousDate + st.shortLine;
  if (sk) warnings.push(`${plural(sk, 'line')} could not be fully read (unreadable amount ${st.badAmount}, unreadable date ${st.badDate}, ambiguous day/month date ${st.ambiguousDate}, too short ${st.shortLine}). Unreadable amounts are left out of every check.`);
  if (st.truncated) warnings.push('The file looks cut off or very large. Only the part that was read is checked.');
  if (st.replacementChars) warnings.push(`${plural(st.replacementChars, 'character')} could not be decoded. SKUs or descriptions may be wrong.`);
  let sum = 'ok'; const bad = r.reconcile.filter((x) => x.status === 'mismatch'), none = r.reconcile.filter((x) => x.status === 'no_summary' || x.status === 'unreadable_total');
  if (!r.reconcile.length) { sum = 'none'; warnings.push('This file has no summary row with a total, so the page cannot check that no rows are missing. Findings from it will be held and not counted.'); }
  else if (bad.length) { sum = 'mismatch'; warnings.push(...bad.map((b) => `Does NOT add up: ${proseToken(b.settlementId, 'settlement', Math.max(0, r.reconcile.indexOf(b)))} lines add to ${b.actual ?? '?'} but the file states ${b.expected ?? '?'}. Findings from this file will be marked not reliable and left out of every total.`)); }
  else if (r.reconcile.some((x) => x.status === 'split_unverified')) { sum = 'none'; warnings.push('More than one file carries part of this settlement, and nothing in the files says they are the whole settlement. The page cannot check that no rows are missing, so findings from this file are held and not counted.'); }
  else if (r.reconcile.some((x) => x.status === 'ok_after_duplicate_collapse')) { const n = r.reconcile.filter((x) => x.status === 'ok_after_duplicate_collapse').reduce((t, x) => t + (Number.isSafeInteger(x.collapsed) ? x.collapsed : 0), 0); sum = 'collapsed'; warnings.push(`${num(n)} repeated ${n === 1 ? 'line was' : 'lines were'} counted once. The file adds up to its written total only after that, so it may contain a copied block. Check the file.`); }
  else if (none.length) { sum = 'none'; warnings.push('This file has no summary row with a readable total, so the page cannot check that no rows are missing. Findings from it will be held and not counted.'); }
  return { ok: true, kind: 'settlement', rows: st.used, settlements: [...new Set(r.rows.map((x) => x.settlementId))].length, from: days[0] ?? null, to: days[days.length - 1] ?? null, currencies: cur, marketplaces: mk, currenciesShown: proseTokens(cur, 'currency'), marketplacesShown: proseTokens(mk, 'marketplace'), newestDay: days[days.length - 1] ?? null, sum, warnings, level: warnings.length ? 'warn' : 'ok', ids: [...new Set(r.rows.map((x) => x.settlementId))] };
}

export function validatePreview(text) {
  const kind = sniffKind(text);
  if (kind === 'settlement' || kind === 'declared') return wrongSlot('a Fee Preview report', kind);
  const r = parseFeePreview(text);
  if (!r.ok) return reject('This file cannot be used as a Fee Preview report', r.message, 'Download the FBA Fee Preview report (tab-delimited) again and choose it here.');
  const warnings = [];
  if (!r.columnsPresent.includes('expected-fulfillment-fee-per-unit') && !r.columnsPresent.includes('expected-domestic-fulfilment-fee-per-unit')) warnings.push('No expected-fee column was found, so the charged-fee check cannot run.');
  if (!r.rows.length) return reject('This Fee Preview file has no rows', 'The header was read but no SKU lines follow it.', 'Download the Fee Preview report again.');
  if (r.badRows) warnings.push(`${plural(r.badRows, 'line')} had no SKU and were ignored.`);
  return { ok: true, kind: 'feepreview', rows: r.rows.length, skus: new Set(r.rows.map((x) => x.sku)).size, currencies: [...new Set(r.rows.map((x) => x.currency).filter(Boolean))], currenciesShown: proseTokens([...new Set(r.rows.map((x) => x.currency).filter(Boolean))], 'currency'), warnings, level: warnings.length ? 'warn' : 'ok' };
}

const DECL = ['sku', 'longest', 'median', 'shortest', 'dimUnit', 'weight', 'weightUnit'];
export function validateDeclared(text) {
  const kind = sniffKind(text);
  if (kind === 'settlement' || kind === 'feepreview') return wrongSlot('your own dimensions file', kind);
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  if (!lines.length) return reject('This file is empty', 'There is nothing to read.', 'Make a CSV with these columns: ' + DECL.join(', ') + '.');
  const sep = lines[0].includes('\t') ? '\t' : ','; const head = lines[0].split(sep).map((h) => h.trim());
  const missing = DECL.filter((c) => !head.includes(c));
  if (missing.length) return reject('This file is missing columns', 'Missing: ' + missing.join(', ') + '.', 'Use a CSV or tab file with exactly these column names in the first line: ' + DECL.join(', ') + '.');
  const idx = (n) => head.indexOf(n); const warnings = [];
  const body = lines.slice(1); const used = body.slice(0, 5000);
  if (body.length > 5000) warnings.push(`Only the first 5,000 of ${body.length} SKUs are used.`);
  const rows = used.map((l) => { const c = l.split(sep); const g = (n) => (c[idx(n)] ?? '').trim(); return Object.fromEntries(DECL.map((k) => [k, g(k)])); });
  const blank = rows.filter((r) => !r.sku || DECL.some((k) => r[k] === '')).length;
  if (blank) warnings.push(`${plural(blank, 'row')} have an empty cell. Those SKUs will be listed as not checked.`);
  if (!rows.length) return reject('This file has a header but no rows', 'No SKU lines follow the first line.', 'Add one row per SKU.');
  return { ok: true, kind: 'declared', rows: rows.length, parsed: rows, warnings, level: warnings.length ? 'warn' : 'ok' };
}

export function validateRulePack(text) {
  const kind = sniffKind(text);
  if (kind === 'settlement' || kind === 'feepreview' || kind === 'declared') return wrongSlot('a rule pack', kind);
  let p; try { p = JSON.parse(text); } catch { return reject('This is not a rule pack', 'A rule pack is a JSON file. This one could not be parsed as JSON.', 'Load a JSON file with source, reviewedOn, expiresOn, marketplacePattern and tiers, or leave this box empty.'); }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return reject('This is not a rule pack', 'The JSON is not an object.', 'Load a JSON object with source, reviewedOn, expiresOn, marketplacePattern and tiers.');
  const warnings = []; if (!p.source) warnings.push('It names no source. It will be held.');
  return { ok: true, kind: 'rulepack', source: String(p.source ?? '').slice(0, 200), reviewedOn: p.reviewedOn ?? null, expiresOn: p.expiresOn ?? null, tiers: Array.isArray(p.tiers) ? p.tiers.length : 0, warnings, level: warnings.length ? 'warn' : 'ok' };
}

/** VAT Invoice Data Report (wave 5, Amazon-invoicer watch). Validated by parsing: the file is the report or it is not. */
export function validateVidr(text) {
  const kind = sniffKind(text);
  if (kind !== 'vidr' && kind !== 'unknown') return wrongSlot('a VAT Invoice Data Report', kind);
  const head = String(text ?? '').replace(/^﻿/, '').split(/\r\n|\n|\r/, 1)[0] ?? '';
  const h = head.toLowerCase().split('\t').map((x) => x.trim());
  if (!h.includes('invoice-status') || !h.includes('is-amazon-invoiced')) {
    return reject('This file is missing VAT Invoice Data Report columns', 'The first line has no invoice-status or is-amazon-invoiced column.', 'Download the VAT Invoice Data Report from your Amazon seller account, unedited.');
  }
  const rows = parseVidr(text);
  if (!rows.length) return reject('This VAT Invoice Data Report has no rows', 'The column names are there but no shipment lines follow.', 'Download the report again. A file with nothing in it cannot be checked.');
  return { ok: true, rows: rows.length, shipments: rows.length };
}
