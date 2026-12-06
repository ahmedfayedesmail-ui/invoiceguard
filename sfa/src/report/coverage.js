// "What was read": the engine's coverage block, printed. Counts and dictionary strings only.
//  - A file is an index and a row count, named by its neutral name (settlement-N.ext), never by the upload name.
//  - A fee type prints only when it is a key of the tool's own dictionary (printed as that key). Anything else is
//    counted as "not in the dictionary" and never echoed: a fee description is seller text.
//  - A null count prints as "not counted for this rule" and never as zero. A missing block prints that the report
//    does not state what was read.
import { KNOWN } from '../dictionary.js';
import { mdText } from './text.js';
import { normCurrency } from './money.js';
// Coverage keys are written by the engine already folded to upper case; a key that is not canonical is malformed here, not repaired.
const canonicalCurrency = (c) => normCurrency(c) === c;
import { neutralFileName } from './sources.js';
import { count, agree } from '../contracts/plural.js';
import { ruleWords } from '../engine/derive/coverage.js';

const isInt = (v) => Number.isInteger(v) && v >= 0;
const CLASS_KEY = /^[a-z][a-z_]{0,30}$/;

const DISPOSITIONS = ['selected', 'valid_not_used', 'out_of_period', 'held', 'not_selected']; // the engine's enum: used to group tables, never to word them
const ID = /^[A-Za-z0-9][A-Za-z0-9._:\-]{0,79}$/;
const DATE = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
const list = (a) => (Array.isArray(a) ? a.map(String).filter((x) => /^[A-Za-z0-9_\-]{1,12}$/.test(x)).slice(0, 20) : []);
/** coverage.run: a plain structure. bundledFeeTablesConsulted is read only as a boolean; anything else is "not stated". */
function runOf(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    marketplaces: list(r.marketplaces), currencies: list(r.currencies),
    dateRange: r.dateRange && DATE(r.dateRange.first) && DATE(r.dateRange.last) ? { first: DATE(r.dateRange.first), last: DATE(r.dateRange.last) } : null,
    packSelection: typeof r.packSelection === 'string' && /^[a-z_]{1,40}$/.test(r.packSelection) ? r.packSelection : null,
    bundledFeeTablesConsulted: typeof r.bundledFeeTablesConsulted === 'boolean' ? r.bundledFeeTablesConsulted : null,
  };
}
function packOf(p) {
  const d = typeof p?.disposition === 'string' && DISPOSITIONS.includes(p.disposition) ? p.disposition : null;
  return {
    id: typeof p?.id === 'string' && ID.test(p.id) ? p.id : null, label: typeof p?.label === 'string' && p.label.trim() ? mdText(p.label, 80) : null, disposition: d, usedBy: list(p?.usedBy),
    validFrom: DATE(p?.validFrom), validTo: DATE(p?.validTo), reason: typeof p?.reason === 'string' ? p.reason.replace(/[\u0000-\u001f]+/g, ' ').trim() : '',
  };
}

export function coverageOf(report) {
  const c = report?.coverage;
  return c && typeof c === 'object' ? c : null;
}

/**
 * The ONE place a name can survive. Returns a sanitised structure, or null when the engine sent no block:
 *  { filesRead, files:[{label,rows}], rowsRead, dateRange:{first,last}|null, rulesPeriod:{from,to}|null, distinctSkus, skusWithEnoughData,
 *    distinctFeeTypes, feeTypesKnown:[dictionary keys], feeTypesOther:n, rowsByClass:{key:n},
 *    perRule:[{rule,name,ran,examined,unit,flagged,flaggedByState:{key:n},engineState,reasonNotRun}] }
 * Every count is an integer or null (null means "not stated", never zero). Files carry a neutral label, fee types are
 * dictionary keys or a count, and nothing else from the seller's file is carried. Renderers print this and sanitise nothing.
 */
const SKIP_REASON = { badAmount: 'amount could not be read', badDate: 'date could not be read', ambiguousDate: 'date could be read two ways', shortLine: 'line had too few cells', longLine: 'line had too many cells' };
function belowOf(b) {
  if (!b || typeof b !== 'object') return null;
  const byCurrency = Object.entries(b.byCurrency && typeof b.byCurrency === 'object' ? b.byCurrency : {}).filter(([cur, v]) => canonicalCurrency(cur) && isInt(v?.series)).map(([cur, v]) => ({ currency: cur, series: v.series }));
  const unknown = isInt(b.unknownCurrencySeries) ? b.unknownCurrencySeries : 0;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 20).filter((x) => x && typeof x.sku === 'string' && num(x.from) !== null && num(x.to) !== null).map((x) => ({ sku: mdText(x.sku, 60), currency: canonicalCurrency(x.currency) ? x.currency : '', from: num(x.from), to: num(x.to) }));
  const itemsTotal = isInt(b.itemsTotal) ? b.itemsTotal : items.length;
  return { items, itemsTotal, byCurrency, unknownCurrencySeries: unknown, percent: num(b.thresholds?.percent), amount: num(b.thresholds?.amount), note: typeof b.note === 'string' ? mdText(b.note, 300) : '' };
}
function shortOf(b) {
  if (!b || typeof b !== 'object' || !isInt(b.series) || b.series <= 0) return null;
  return { series: b.series, minRows: isInt(b.minRows) ? b.minRows : 0, renameDetected: false, note: typeof b.note === 'string' ? mdText(b.note, 400) : '' };
}
export function coverageStructure(report, book) {
  const c = coverageOf(report);
  if (!c) return null;
  const settle = book?.entries?.filter((e) => e.source === 'settlement') ?? [];
  const nm = (i) => neutralFileName('settlement', i, settle[i]?.fileName ?? '');
  const n = (v) => (isInt(v) ? v : null);
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
  const dr = c.dateRange && date(c.dateRange.first) && date(c.dateRange.last) ? { first: date(c.dateRange.first), last: date(c.dateRange.last) } : null;
  const rp = (v) => (v && typeof v === 'object' && (date(v.from) || date(v.to)) ? { from: date(v.from), to: date(v.to) } : null);
  const ft = Array.isArray(c.feeTypes) ? c.feeTypes.map(String) : [];
  const isKnown = (x) => Object.prototype.hasOwnProperty.call(KNOWN, x.toLowerCase());
  const keyed = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => CLASS_KEY.test(k) && isInt(v)));
  return {
    filesRead: Array.isArray(c.filesRead) ? c.filesRead.length : n(c.filesRead),
    files: (Array.isArray(c.rowsReadByFile) ? c.rowsReadByFile : []).filter((x) => Number.isInteger(x?.file) && x.file >= 0).map((x) => ({ label: nm(x.file), rows: n(x.rows) })),
    rowsRead: n(c.rowsRead),
    rowsSkipped: n(c.rowsSkipped),
    skippedByFile: (Array.isArray(c.rowsSkippedByFile) ? c.rowsSkippedByFile : []).filter((x) => Number.isInteger(x?.file) && x.file >= 0 && isInt(x.total)).map((x) => ({ label: nm(x.file), total: x.total, reasons: Object.fromEntries(Object.keys(SKIP_REASON).filter((k) => isInt(x[k]) && x[k] > 0).map((k) => [k, x[k]])) })),
    dateRange: dr,
    // The engine's sentences about limits that apply across every check (what its same-charge guard can and cannot see). Printed as given.
    gateLimits: Array.isArray(c.gateLimits) ? c.gateLimits.filter((x) => typeof x === 'string' && x.trim()).map((x) => mdText(x, 400)) : [],
    // Counted, never a finding and no money: series whose per-unit fee moved by less than the step threshold.
    belowThreshold: belowOf(c.belowThreshold),
    // Counted, never a finding and no money: fee changes that went back before the minimum run.
    shortChanges: shortOf(c.shortChanges),
    rulesPeriod: rp(c.rulesPeriod),
    distinctSkus: n(c.distinctSkus),
    skusWithEnoughData: n(c.skusWithEnoughData),
    distinctFeeTypes: n(c.distinctFeeTypes),
    feeTypesKnown: [...new Set(ft.filter(isKnown).map((x) => x.toLowerCase()))].sort(),
    feeTypesOther: ft.filter((x) => !isKnown(x)).length,
    rowsByClass: keyed(c.rowsByClass),
    run: runOf(c.run),
    packs: (Array.isArray(c.packs) ? c.packs : []).slice(0, 40).map(packOf),
    perRule: (Array.isArray(c.perRule) ? c.perRule : []).filter((r) => /^D[1-9]$/.test(String(r?.rule))).map((r) => ({
      rule: r.rule, name: typeof r.label === 'string' && r.label.trim() ? mdText(r.label, 80) : r.rule, ran: r.ran === true,
      examined: n(r.examined), unit: r.ran ? mdText(r.unit ?? '', 40) : '', flagged: n(r.flagged), flaggedByState: keyed(r.flaggedByState),
      // The engine's own state string, printed as given (sanitised), beside the numbers. This report composes no state sentence from a boolean, and carries no `clean` flag.
      engineState: typeof r.cleanOrEmpty === 'string' ? mdText(r.cleanOrEmpty, 160) : (typeof r.state === 'string' ? mdText(r.state, 160) : ''),
      // The engine's own sentences about what this check looked at and cannot see, in order. Printed as given, one after another; none is dropped or reworded here.
      limits: Array.isArray(r.limits) ? r.limits.filter((x) => typeof x === 'string' && x.trim()).map((x) => mdText(x, 400)) : [],
      reasonNotRun: r.ran ? '' : mdText(r.reasonNotRun ?? '', 240),
    })),
  };
}

export function coverageLines(report, book) {
  const c = coverageStructure(report, book);
  if (!c) return ['This run did not say which fee tables or checks it used. Do not read the list of findings as covering everything.'];
  const L = [];
  const st = (v) => (v == null ? 'not stated' : v);
  L.push(`- Files read: ${st(c.filesRead)}${c.files.length ? ` (${c.files.map((x) => `${x.label}: ${x.rows == null ? 'rows not stated' : x.rows}`).join('; ')})` : ''}.`);
  L.push(`- Rows read: ${st(c.rowsRead)}.`);
  if (c.rowsSkipped != null && c.rowsSkipped > 0) {
    const fmt = (x) => { const why = Object.keys(x.reasons).map((k) => `${x.reasons[k]} ${SKIP_REASON[k]}`).join(', '); return `${x.label}: ${x.total} not read${why ? ` (${why})` : ''}`; };
    L.push(`- Rows not read: ${c.rowsSkipped}${c.skippedByFile.length ? ` (${c.skippedByFile.map(fmt).join('; ')})` : ''}. These rows are in none of the figures; the run is partial.`);
  }
  L.push(`- Posted dates on the rows read: ${c.dateRange ? `${c.dateRange.first} to ${c.dateRange.last}` : 'no posted date was read'}.`);
  if (c.rulesPeriod) {
    const { from, to } = c.rulesPeriod;
    L.push(`- This tool holds fee rules for ${from ?? 'a start date that was not stated'} to ${to ?? 'an end date that was not stated'}.`);
    if (c.dateRange && from && c.dateRange.first < from) L.push(`- Part of this file is dated before ${from}, the earliest date we hold rules for. Lines before that date have no rules to be checked against here. That is a limit of this tool, not a sign that those fees were right, and it is different from a line type we have not seen.`);
    if (c.dateRange && to && c.dateRange.last > to) L.push(`- Part of this file is dated after ${to}, the latest date we hold rules for. Lines after that date have no rules to be checked against here. That is a limit of this tool, not a sign that those fees were right.`);
  } else L.push('- This report does not state which period the tool holds rules for, so whether every date in your file had rules to be checked against is not known here.');
  L.push(`- SKUs seen: ${st(c.distinctSkus)}; with enough data to compare: ${st(c.skusWithEnoughData)}.`);
  L.push(`- Fee types seen: ${st(c.distinctFeeTypes)}. In the tool's dictionary: ${c.feeTypesKnown.length ? c.feeTypesKnown.join(', ') : 'none listed'}.${c.feeTypesOther > 0 ? ` ${count(c.feeTypesOther, 'other fee type name')} ${agree(c.feeTypesOther, 'is', 'are')} not in the dictionary and ${agree(c.feeTypesOther, 'is', 'are')} not shown.` : ''}`);
  const parts = Object.entries(c.rowsByClass).map(([k, v]) => `${k}: ${v}`);
  if (parts.length) L.push(`- Rows by class: ${parts.join(', ')}.`);
  // Fee tables, then checks, in the order the page shows them: tables used, tables not used with their reasons, checks that ran, checks that did not.
  if (!c.run) L.push('- This run did not say which fee tables it used. Do not read the list of findings as covering everything.');
  else if (c.run.bundledFeeTablesConsulted === false) L.push(`- No bundled fee table was consulted in this run${c.run.packSelection === 'seller_supplied_only' ? ': only a table you supplied could be used' : ''}.`);
  else if (c.run.bundledFeeTablesConsulted === null) L.push('- This run did not say whether any bundled fee table was consulted.');
  const pk = (p) => `${p.label ?? p.id ?? 'a table whose id is not printed'}${p.validFrom || p.validTo ? ` (valid ${p.validFrom ?? '?'} to ${p.validTo ?? '?'})` : ''}`;
  // Decision 2: the check that used the table is named in words, from RULE_LABELS, not by its code.
  for (const p of c.packs.filter((x) => x.disposition === 'selected')) L.push(`- Fee table used: ${pk(p)}${p.usedBy.length ? `, by ${p.usedBy.map(ruleWords).join(', ')}` : ''}.`);
  for (const p of c.packs.filter((x) => x.disposition !== 'selected')) L.push(`- Fee table not used: ${pk(p)}.${p.reason ? ` ${p.reason}` : ' No reason was given.'}`);
  const ran = c.perRule.filter((r) => r.ran); const skipped = c.perRule.filter((r) => !r.ran);
  if (ran.some((r) => r.flagged != null)) L.push('- A check that flagged nothing does not show that the charges it looked at were correct.');
  for (const r of ran) {
    const ex = r.examined != null ? `${r.examined} ${r.unit}`.trim() + ' examined' : 'not counted for this rule';
    const fl = r.flagged != null ? `${r.flagged} flagged.` : 'flagged count not stated.';
    // A check with limits never reads as clean on a zero count: its limits are printed on the same line, after the count.
    L.push(`- Check ran: ${r.name && r.name !== r.rule ? r.name : 'a check'}: ${ex}; ${fl}${r.engineState ? ` ${r.engineState.replace(/[.]+$/, '')}.` : ''}${r.limits.length ? ` Limits of this check: ${r.limits.join(' ')}` : ''}`);
  }
  if (c.belowThreshold && (c.belowThreshold.byCurrency.length || c.belowThreshold.unknownCurrencySeries)) {
    const b = c.belowThreshold; const total = b.byCurrency.reduce((a, x) => a + x.series, 0) + b.unknownCurrencySeries;
    const per = b.byCurrency.map((x) => `${x.currency} ${x.series}`).concat(b.unknownCurrencySeries ? [`currency not readable ${b.unknownCurrencySeries}`] : []).join(', ');
    L.push(`- Fee changes below the step threshold: ${total} ${total === 1 ? 'series' : 'series'} (${per}). They are counted here only. They are not findings and carry no money.${b.note ? ` ${b.note}` : ''}${b.items?.length ? ` Seen, below your threshold: ${b.items.map((x) => `${x.sku} ${x.from} to ${x.to}${x.currency ? ' ' + x.currency : ''}`).join('; ')}${b.itemsTotal > b.items.length ? `; and ${b.itemsTotal - b.items.length} more` : ''}.` : ''}`);
  }
  if (c.shortChanges) L.push(`- Short fee changes that went back: ${c.shortChanges.series} ${c.shortChanges.series === 1 ? 'series' : 'series'} shorter than the minimum run${c.shortChanges.minRows ? ` of ${c.shortChanges.minRows} rows` : ''}. They are counted here only. They are not findings and carry no money.${c.shortChanges.note ? ` ${c.shortChanges.note}` : ''}`);
  if (c.gateLimits.length) L.push(`- Limits that apply across the checks: ${c.gateLimits.join(' ')}`);
  for (const r of skipped) L.push(`- Check did not run: ${r.name && r.name !== r.rule ? r.name : 'a check'}: ${r.reasonNotRun || 'The audit gave no reason.'}`);
  return L;
}
