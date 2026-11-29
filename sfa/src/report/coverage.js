// "What was read": the engine's coverage block, printed. Counts and dictionary strings only.
//  - A file is an index and a row count, named by its neutral name (settlement-N.ext), never by the upload name.
//  - A fee type prints only when it is a key of the tool's own dictionary (printed as that key). Anything else is
//    counted as "not in the dictionary" and never echoed: a fee description is seller text.
//  - A null count prints as "not counted for this rule" and never as zero. A missing block prints that the report
//    does not state what was read.
import { KNOWN } from '../dictionary.js';
import { mdText } from './text.js';
import { neutralFileName } from './sources.js';

const RULE_NAME = { D1: 'fulfilment fee step', D2: 'account-wide fee change', D3: 'dimension or weight mismatch', D4: 'charge against the Fee Preview', D5: 'referral rate step', D6: 'surcharge', D7: 'unclassified lines', D8: 'identical lines', D9: 'size tier' }; // display only
const isInt = (v) => Number.isInteger(v) && v >= 0;
const CLASS_KEY = /^[a-z][a-z_]{0,30}$/;

export function coverageOf(report) {
  const c = report?.coverage;
  return c && typeof c === 'object' ? c : null;
}

export function coverageLines(report, book) {
  const c = coverageOf(report);
  if (!c) return ['This report does not state what was read: the audit sent no coverage block, so the number of rows, files and SKUs checked is not known here.'];
  const L = [];
  const settle = book?.entries?.filter((e) => e.source === 'settlement') ?? [];
  const nm = (i) => neutralFileName('settlement', i, settle[i]?.fileName ?? '');
  const files = Array.isArray(c.rowsReadByFile) ? c.rowsReadByFile.filter((x) => Number.isInteger(x?.file)) : [];
  const nFiles = Array.isArray(c.filesRead) ? c.filesRead.length : isInt(c.filesRead) ? c.filesRead : null;
  L.push(`- Files read: ${nFiles == null ? 'not stated' : nFiles}${files.length ? ` (${files.map((x) => `${nm(x.file)}: ${isInt(x.rows) ? x.rows : 'rows not stated'}`).join('; ')})` : ''}.`);
  L.push(`- Rows read: ${isInt(c.rowsRead) ? c.rowsRead : 'not stated'}.`);
  if (isInt(c.rowsSkipped) && c.rowsSkipped > 0) {
    const REASON = { badAmount: 'amount could not be read', badDate: 'date could not be read', ambiguousDate: 'date could be read two ways', shortLine: 'line had too few cells', longLine: 'line had too many cells' };
    const perFile = (Array.isArray(c.rowsSkippedByFile) ? c.rowsSkippedByFile : []).filter((x) => Number.isInteger(x?.file) && isInt(x.total));
    const fmt = (x) => { const reasons = Object.keys(REASON).filter((k) => isInt(x[k]) && x[k] > 0).map((k) => `${x[k]} ${REASON[k]}`).join(', '); return `${nm(x.file)}: ${x.total} not read${reasons ? ` (${reasons})` : ''}`; };
    L.push(`- Rows not read: ${c.rowsSkipped}${perFile.length ? ` (${perFile.map(fmt).join('; ')})` : ''}. These rows are in none of the figures; the run is partial.`);
  }
  const dr = c.dateRange;
  L.push(`- Posted dates on the rows read: ${dr && /^\d{4}-\d{2}-\d{2}$/.test(String(dr.first)) && /^\d{4}-\d{2}-\d{2}$/.test(String(dr.last)) ? `${dr.first} to ${dr.last}` : 'no posted date was read'}.`);
  L.push(`- SKUs seen: ${isInt(c.distinctSkus) ? c.distinctSkus : 'not stated'}; with enough data to compare: ${isInt(c.skusWithEnoughData) ? c.skusWithEnoughData : 'not stated'}.`);
  const ft = Array.isArray(c.feeTypes) ? c.feeTypes.map(String) : [];
  const known = [...new Set(ft.map((x) => x.toLowerCase()).filter((k) => Object.prototype.hasOwnProperty.call(KNOWN, k)))].sort();
  const other = ft.length - ft.filter((x) => Object.prototype.hasOwnProperty.call(KNOWN, x.toLowerCase())).length;
  L.push(`- Fee types seen: ${isInt(c.distinctFeeTypes) ? c.distinctFeeTypes : 'not stated'}. In the tool's dictionary: ${known.length ? known.join(', ') : 'none listed'}.${other > 0 ? ` ${other} other fee type name(s) are not in the dictionary and are not shown here; they are treated as unclassified.` : ''}`);
  if (c.rowsByClass && typeof c.rowsByClass === 'object') {
    const parts = Object.entries(c.rowsByClass).filter(([k, v]) => CLASS_KEY.test(k) && isInt(v)).map(([k, v]) => `${k}: ${v}`);
    if (parts.length) L.push(`- Rows by class: ${parts.join(', ')}.`);
  }
  for (const r of Array.isArray(c.perRule) ? c.perRule : []) {
    const rule = /^D[1-9]$/.test(String(r?.rule)) ? r.rule : null;
    if (!rule) continue;
    if (!r.ran) { L.push(`- ${rule} (${RULE_NAME[rule]}): did not run. ${r.reasonNotRun ? mdText(r.reasonNotRun, 240) : 'The audit gave no reason.'}`); continue; }
    const ex = isInt(r.examined) ? `${r.examined} ${mdText(r.unit ?? '', 40)}`.trim() + ' examined' : 'not counted for this rule';
    const fl = isInt(r.flagged) ? `${r.flagged} flagged` : 'flagged count not stated';
    const verdict = r.cleanOrEmpty === true ? 'checked, nothing flagged' : r.flagged === 0 ? 'ran, but this does not show that nothing is wrong' : '';
    L.push(`- ${rule} (${RULE_NAME[rule]}): ran. ${ex}; ${fl}.${verdict ? ` ${verdict}.` : ''}`);
  }
  return L;
}
