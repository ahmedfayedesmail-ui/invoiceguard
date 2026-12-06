// Settlement Check Card: the per-settlement result of "what did this file let us check, and what needs a person".
// Pure data. No DOM, no storage, no network, no clock. Built on parseSettlement (not a second reader) and on the engine report when one is given.
//
// Pain records this answers (inference where not sourced): R1#1, R1#7, R2#1, R3 B1, B2, B7.
//
// What it does NOT do: it changes no detection threshold and no money reducer, it adds no verdict, and it never says a file is safe to post.
// The only new arithmetic is an integer sum of each category's lines in minor units (needs numeric review, see docs/CHECK-CARD-NOTES.md);
// a sum that cannot be held exactly keeps no number at all ({ minor: null, count, unsafe: true }).
//
// SettlementCheck (schema 'sfa-settlement-check.v1'), one per settlement id per file; a refused file gives one 'not_read' entry:
//   { schema, id, fileIndex, fileSha256, settlementId|null, currency|null, period:{start,end}|null,
//     status: 'nothing_found' | 'needs_review' | 'not_read',
//     headline: { checksPassed, checksTotal, linesNeedingHuman, text },
//     checks: [{ id, status: 'passed'|'needs_human'|'not_checked'|'info', lines, text }],
//     needsHumanLines: [{ file, line, why }] (capped), needsHumanLinesTotal, fileLevel: { linesNotRead },
//     ties: { status: 'yes'|'no'|'unknown', reason|null, statedMinor|null, computedMinor|null, diffMinor|null, summaryLine|null },
//     categories: [{ key, label, currency, minor|null, unsafe?, count, lines:[{file,line}] (capped; never named rows: a stored "rows" array is how a parsed-row leak is detected), linesTotal }],
//     findings: null | { claimable:{count,lines}, needsReview:{count,lines}, estimate:{count,lines} },
//     cannotTell: [{ code, text }],
//     fingerprint: { fileSha256, normSha256, engineVersion, id },
//     intake: { duplicate: null | { kind, clientLabel, periodLabel } } }
import { parseSettlement } from '../ingest/index.js';
import { classifyPairDetailed } from '../ingest/dictionary.js';
import { toMinor as toMinorRounding, sumMinor, exponentOf } from './money.js';
/**
 * Converts a file amount to integer minor units of its currency (JPY 0 decimals, KWD 3, default 2) ONLY when that is exact.
 * money.js toMinor rounds to the exponent (1000.50 JPY -> 1001), which would show a number the file never stated; here such an
 * amount gives null, and the caller keeps the fail-closed form {minor:null, count, unsafe:true}. money.js itself is not changed.
 */
const toMinor = (amount, currency) => { const x = Number(amount); if (!Number.isFinite(x)) return null; if (Number(x.toFixed(exponentOf(currency))) !== x) return null; return toMinorRounding(x, currency); };
import { sha256Hex, sha256Bytes } from './sha256.js';
import { clean } from './text.js';
import { reconcileStatusOf } from './reconcile-status.js';
import { claimStateOf } from './state.js';

// WHO CONFIRMED A SET, said the way the card reads: the display name as it was at the time, with the account id kept beside it so the
// record still points at a person after a rename or a removed account.
const whoConfirmed = (rec) => {
  const name = typeof rec?.byName === 'string' && rec.byName.trim() ? clean(rec.byName, 80) : null;
  const account = typeof rec?.by === 'string' && rec.by.trim() ? clean(rec.by, 80) : null;
  if (name && account) return `${name} (account ${account})`;
  if (name) return name;
  if (account) return `the account ${account}`;
  return 'a person';
};
// The day the confirmation was recorded, as the office writes a date. A record with no usable time says so instead of guessing one.
// Read by slicing, not by a pattern: the record writes an ISO instant, and a value that is not one says so rather than being matched loosely.
const dayOf = (at) => {
  const s = String(at ?? '');
  return s.length >= 10 && s[4] === '-' && s[7] === '-' ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : 'a date the record does not state';
};
import { TOOL } from './version.js';

export const CHECK_SCHEMA = 'sfa-settlement-check.v1';
export const LIST_CAP = 200;
const enc = new TextEncoder();
/** For duplicate detection only: BOM, CRLF and trailing newlines do not make a different file. Same rule the workspace uses. */
export const dupText = (t) => String(t).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');

/** Fixed sentences for the "what this file cannot tell you" panel. They state limits of this check, not facts about Amazon. */
export const CANNOT_TELL = Object.freeze({
  NOT_COMPARED_TO_BANK: 'This page compares the file with the total the file itself states. It does not see your bank statement, so whether the money arrived is not checked.',
  NO_STATED_TOTAL: 'The file holds no usable total for this settlement, so whether its lines add up to a stated figure is unknown. It was not guessed.',
  RATES_NOT_JUDGED: 'These checks say nothing about whether Amazon\'s fee rates or charges were right. They check the rows in your file against each other and whether each line could be read.',
  OTHER_SETTLEMENTS_NOT_SEEN: 'Other settlements of the same period are not in this file, so whether every settlement for the period was uploaded is not checked.',
  NAMES_LIST_INCOMPLETE: 'Fee and amount names are matched against our own list, which is incomplete. A name outside it is listed as not in our list and is not judged.',
  FILE_AS_GIVEN: 'The file is read as given. Whether it was changed after download is not known; the hash only shows whether it changes later.',
  CURRENCY_ASSUMED: 'Some lines had no currency and took the one their settlement shows. That is an assumption, not something the file states for those lines.',
});

/** A settlement id is data, not prose: it is kept only as one short plain token with a digit and no long word, else null (never sanitised, never truncated). Real ids are digits. */
const ID_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,39}$/;
const plainId = (raw) => { const t = String(raw ?? ''); if (!ID_TOKEN.test(t) || !/\d/.test(t)) return null; return t.split(/[._:-]+/).every((w) => !/^[A-Za-z]+$/.test(w) || w.length <= 4) ? t : null; };
const normType = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const CATEGORY = {
  itemprice: ['item_price', 'Item prices (ItemPrice)'], itemfees: ['item_fees', 'Amazon fees (ItemFees)'], promotion: ['promotion', 'Promotions (Promotion)'],
  itemwithheldtax: ['withheld_tax', 'Tax withheld by Amazon (ItemWithheldTax)'],
};
const OTHER_LISTED = ['other_listed', 'Other amount types in our list'];
const UNLISTED = ['not_in_list', 'Lines not in our list (a person needs to look)'];
const categoryOf = (r) => {
  if (!classifyPairDetailed(r.amountType, r.desc).known) return UNLISTED;
  return CATEGORY[normType(r.amountType)] ?? OTHER_LISTED;
};
const pl = (n, one, many) => (n === 1 ? one : many);
const check = (id, status, lines, text) => ({ id, status, lines, text });

async function shaOf(text) { return sha256Hex(enc.encode(String(text))); }
/**
 * Re-run fingerprint: 16 hex of SHA-256 over ['sfa-rerun-v1', engine version, file SHA-256]. Same id later = same file bytes and the same engine version.
 * It does NOT cover the settings or reference files used for a run, so the same id with different settings can give different results.
 */
export const rerunFingerprint = (fileSha256, engineVersion) => sha256Bytes(enc.encode(JSON.stringify(['sfa-rerun-v1', String(engineVersion), String(fileSha256)]))).slice(0, 16);
async function fingerprintOf(text, sha256, engineVersion) {
  const normSha256 = await shaOf(dupText(text));
  return { fileSha256: sha256, normSha256, engineVersion: String(engineVersion), id: rerunFingerprint(sha256, engineVersion) };
}

/** Findings of an engine report, mapped onto settlements: claim states are kept in separate fields and never added. */
function findingsIndex(report, fileIndex, lineToSettlement) {
  const out = new Map(); // settlement key -> { claimable, needsReview, estimate } each { ids:Set, lines:Set }
  const bucketOf = (st) => (st === 'claimable' ? 'claimable' : st === 'needs_review' ? 'needsReview' : st === 'estimate_only' ? 'estimate' : 'other');
  for (const f of report?.findings ?? []) {
    const b = bucketOf(claimStateOf(f)); if (!b) continue;
    for (const r of f.refs ?? []) {
      if (String(r?.source ?? 'settlement') !== 'settlement') continue;
      if ((Number.isInteger(r.file) ? r.file : 0) !== fileIndex) continue;
      const sk = lineToSettlement.get(Number(r.line)); if (sk === undefined) continue;
      let e = out.get(sk); if (!e) out.set(sk, e = { claimable: { ids: new Set(), lines: new Set() }, needsReview: { ids: new Set(), lines: new Set() }, estimate: { ids: new Set(), lines: new Set() }, other: { ids: new Set(), lines: new Set() } });
      e[b].ids.add(String(f.id ?? ''));
      e[b].lines.add(Number(r.line));
    }
  }
  return out;
}

function notReadCard(index, sha256, fp, r) {
  const code = 'REFUSED_' + String(r?.error ?? 'UNKNOWN').replace(/[^A-Z0-9_]/g, '').slice(0, 40);
  return {
    schema: CHECK_SCHEMA, id: `${sha256.slice(0, 12)}:${index}:not-read`, fileIndex: index, fileSha256: sha256, settlementId: null, currency: null, period: null,
    status: 'not_read',
    headline: { checksPassed: 0, checksTotal: 0, linesNeedingHuman: 0, text: 'File not read. Nothing in it was checked.' },
    checks: [check('file_read', 'needs_human', 0, `This file was not read, so nothing in it was checked (${code}).`)],
    needsHumanLines: [], needsHumanLinesTotal: 0, fileLevel: { linesNotRead: 0 },
    ties: { status: 'unknown', reason: 'The file was not read.', statedMinor: null, computedMinor: null, diffMinor: null, summaryLine: null },
    categories: [], findings: null,
    cannotTell: [{ code: 'NOT_COMPARED_TO_BANK', text: CANNOT_TELL.NOT_COMPARED_TO_BANK }, { code: 'RATES_NOT_JUDGED', text: CANNOT_TELL.RATES_NOT_JUDGED }],
    fingerprint: fp, intake: { duplicate: null },
  };
}

/**
 * settlementChecks({ files:[{ index?, text, sha256? }], report?, engineVersion? }) -> Promise<SettlementCheck[]>
 * `index` is the 0-based settlement-file index the engine used (refs[].file). `report` is optional: with it the card also counts the
 * lines cited by findings, in separate fields per claim state; without it the card says nothing about findings.
 */
export async function settlementChecks({ files = [], report = null, engineVersion = TOOL.version } = {}) {
  const out = [];
  for (let pos = 0; pos < files.length; pos++) {
    const f = files[pos]; const index = Number.isInteger(f?.index) ? f.index : pos;
    const text = String(f?.text ?? '');
    const sha256 = typeof f?.sha256 === 'string' && /^[0-9a-f]{64}$/.test(f.sha256) ? f.sha256 : await shaOf(text);
    const fp = await fingerprintOf(text, sha256, engineVersion);
    const p = parseSettlement(text, { file: index });
    if (!p.ok) { out.push(notReadCard(index, sha256, fp, p)); continue; }
    out.push(...cardsOfFile({ index, sha256, fp, p, report }));
  }
  return resolveDuplicates(out).map((c) => ({ ...c, cannotTell: c.cannotTell.map((x) => ({ ...x, standing: STANDING_CAVEATS.has(x.code) })) }));
}

/** Caveats that are on every card; the rest are specific to the card they appear on. `standing` lets a consumer skip the first kind. */
const STANDING_CAVEATS = new Set(['NOT_COMPARED_TO_BANK', 'RATES_NOT_JUDGED', 'OTHER_SETTLEMENTS_NOT_SEEN', 'NAMES_LIST_INCOMPLETE', 'FILE_AS_GIVEN']);

/** The same file twice is counted once; the same settlement id in files with different contents is not guessed at: neither is counted, both need a human. */
function resolveDuplicates(cards) {
  const firstOf = new Map(); const kept = [];
  for (const c of cards) {
    if (c.status === 'not_read') { kept.push(c); continue; }
    const nk = c.fingerprint?.normSha256 ?? c.fileSha256; // same file = same bytes after BOM, line-end and trailing-newline normalisation (the dupText rule)
    const first = firstOf.get(nk);
    if (first === undefined) { firstOf.set(nk, c.fileIndex); kept.push(c); continue; }
    if (first === c.fileIndex) { kept.push(c); continue; }
    if (kept.some((k) => k.status === 'duplicate_file' && k.fileIndex === c.fileIndex)) continue;
    kept.push({ schema: CHECK_SCHEMA, id: `${c.fileSha256.slice(0, 12)}:${c.fileIndex}:duplicate`, fileIndex: c.fileIndex, fileSha256: c.fileSha256, settlementId: null, currency: null, period: null,
      status: 'duplicate_file', countInTotals: false,
      headline: { checksPassed: 0, checksTotal: 0, linesNeedingHuman: 0, text: `Same contents as file ${first + 1}. This copy is left out of the totals and counted once.`, detail: 'not checked again' },
      checks: [], needsHumanLines: [], needsHumanLinesTotal: 0, fileLevel: { linesNotRead: 0 },
      ties: { status: 'unknown', reason: 'This copy was not checked again.', statedMinor: null, computedMinor: null, diffMinor: null, summaryLine: null },
      categories: [], findings: null, cannotTell: [{ code: 'NOT_COMPARED_TO_BANK', text: CANNOT_TELL.NOT_COMPARED_TO_BANK }], fingerprint: c.fingerprint, intake: { duplicate: { kind: 'same_file', ofFileIndex: first } } });
  }
  const byId = new Map();
  for (const c of kept) if (c.status !== 'duplicate_file' && c.status !== 'not_read' && c.settlementId) byId.set(c.settlementId, [...(byId.get(c.settlementId) ?? []), c]);
  for (const group of byId.values()) {
    if (new Set(group.map((c) => c.fingerprint?.normSha256 ?? c.fileSha256)).size < 2) continue;
    for (const c of group) {
      const anchor = c.ties.summaryLine ?? c.categories[0]?.lines?.[0]?.line;
      const msg = 'Another file holds a settlement with the same id and different contents. This page does not pick one: neither is counted in the totals.';
      c.checks.push({ id: 'duplicate_settlement_id', status: 'needs_human', lines: 0, text: msg });
      if (anchor !== undefined && anchor !== null && !c.needsHumanLines.some((l) => l.line === anchor)) { c.needsHumanLines.push({ file: c.fileIndex, line: anchor, why: 'same settlement id as a different file' }); c.needsHumanLines.sort((a, b) => a.line - b.line); c.needsHumanLinesTotal++; }
      const n = c.needsHumanLinesTotal + (c.fileLevel?.linesNotRead ?? 0);
      const ran = c.checks.filter((k) => k.status === 'passed' || k.status === 'needs_human'); const notRun = c.checks.filter((k) => k.status === 'not_checked').length;
      c.headline = headlineOf(ran.filter((k) => k.status === 'passed').length, ran.length, Math.max(n, 1), notRun);
      c.status = 'needs_review'; c.countInTotals = false; c.intake = { duplicate: { kind: 'same_settlement_id' } };
    }
  }
  return kept;
}

/** The headline is exactly "checks passed" or "N lines need a human". The M-of-checks count is a separate, secondary field. */
const headlineOf = (passed, ranN, n, notRun) => ({ checksPassed: passed, checksTotal: ranN, linesNeedingHuman: n,
  text: n === 0 && passed === ranN ? 'checks passed' : `${n} ${pl(n, 'line needs', 'lines need')} a human`,
  detail: `${passed} of ${ranN} ${pl(ranN, 'check', 'checks')} passed` + (notRun ? `, ${notRun} ${pl(notRun, 'check was', 'checks were')} not run` : '') });

/** The reason a record's own state gives for not comparing the lines with the stated total, read from the one status map
 *  (report/reconcile-status.js); null means the card goes on to compare them. Exported so a state no producer writes yet can be
 *  tested here without forging a parse: an unknown state must never come back null and reach the comparison. */
export function tieHoldReason(rec, ctx = {}) { return reconcileStatusOf(rec ? rec.status : 'no_summary').card({ rec, ...ctx }); }

function cardsOfFile({ index, sha256, fp, p, report }) {
  const st = p.stats; const rows = p.rows;
  const ids = new Map(); // raw settlement id -> { first line }
  const seeIt = (id, line) => { const q = ids.get(id); if (!q || line < q.first) ids.set(id, { first: line }); };
  for (const s of p.summaries) seeIt(s.settlementId, s.line);
  for (const r of rows) seeIt(r.settlementId, r.line);
  const order = [...ids].sort((a, b) => a[1].first - b[1].first).map(([id]) => id);
  const lineToSettlement = new Map(); for (const r of rows) lineToSettlement.set(r.line, r.settlementId);
  const fx = report ? findingsIndex(report, index, lineToSettlement) : null;
  const subCent = st.subCentAmounts || 0; // the reader rounds an amount that loses value past its currency's smallest unit (the original string stays on the row); this module sees the rounded value
  const linesNotRead = (st.longLine || 0) + (st.shortLine || 0) + (st.badAmount || 0);
  const cards = [];
  order.forEach((rawId, ordinal) => {
    const mine = rows.filter((r) => r.settlementId === rawId);
    const sums = p.summaries.filter((s) => s.settlementId === rawId);
    const rec = p.reconcile.find((r) => r.settlementId === rawId) ?? null;
    // DECISION 6: more than one file carries this settlement, so no file states the whole of it and no settlement total was checked. Only the
    // engine report can know this (a card of one file cannot), so the hold is read from it and never guessed.
    const splitRec = report ? ((report.health?.files ?? []).find((h) => h.file === index)?.reconcile ?? []).find((r) => r.settlementId === rawId && r.status === 'split_unverified') ?? null : null;
    // A set a person confirmed is a third case: the files are known to be all of it, so the card says who confirmed it and when, in
    // place of the hold sentence. The identity is the account id and the name as it was at that moment, so a rename later reads right.
    const confirmedRec = report ? ((report.health?.files ?? []).find((h) => h.file === index)?.reconcile ?? []).find((r) => r.settlementId === rawId && r.status === 'split_confirmed') ?? null : null;
    const sid = plainId(rawId);
    const curs = [...new Set(mine.map((r) => r.currency).filter(Boolean))];
    const sumCur = sums.map((s) => s.currency).find(Boolean) ?? null;
    const currency = sumCur ?? (curs.length === 1 ? curs[0] : null);
    const period = sums[0]?.startDay && sums[0]?.endDay ? { start: sums[0].startDay, end: sums[0].endDay } : null;
    const why = new Map(); // line -> first reason
    const flag = (line, reason) => { if (!why.has(line)) why.set(line, reason); };
    // ---- category totals: integer minor units per category and currency, never across currencies; unsafe stays unsafe ----
    const bucket = new Map();
    for (const r of mine) {
      const [key, label] = categoryOf(r); const cur = r.currency ?? null; const k = key + '|' + (cur ?? '');
      let b = bucket.get(k); if (!b) bucket.set(k, b = { key, label, currency: cur, parts: [], lines: [], linesTotal: 0 });
      b.parts.push(cur ? toMinor(r.amount, cur) : null); b.linesTotal++;
      if (b.lines.length < LIST_CAP) b.lines.push({ file: index, line: r.line });
      if (key === UNLISTED[0]) flag(r.line, 'amount type and description are not in our list');
    }
    const categories = [...bucket.values()].map((b) => {
      const minor = b.currency ? sumMinor(b.parts) : null;
      const base = { key: b.key, label: b.label, currency: b.currency, count: b.linesTotal, lines: b.lines, linesTotal: b.linesTotal };
      return minor === null || subCent ? { ...base, minor: null, unsafe: true } : { ...base, minor };
    }).sort((a, b) => (a.currency ?? '~').localeCompare(b.currency ?? '~') || a.key.localeCompare(b.key));
    // ---- ties to the file's own stated total ----
    let computedMinor = null;
    if (currency && curs.every((c) => c === currency) && categories.length && categories.every((c) => c.currency === currency && c.minor !== null)) computedMinor = sumMinor(categories.map((c) => c.minor));
    let ties = { status: 'unknown', reason: null, statedMinor: null, computedMinor: null, diffMinor: null, summaryLine: rec?.line ?? sums[0]?.line ?? null };
    // The state decides, in one place (report/reconcile-status.js), whether the lines are compared with the total at all: a set a person
    // confirmed, a part of a set, a file with no summary row, a total that could not be read, or a mismatch the file itself explains. A
    // record with no state at all is the no_summary case (the file states no total for this settlement), and a state this build does not
    // know says so instead of falling through to the comparison and being reported as a file that does not add up.
    const st = confirmedRec ? reconcileStatusOf('split_confirmed') : splitRec ? reconcileStatusOf('split_unverified') : reconcileStatusOf(rec ? rec.status : 'no_summary');
    const notCompared = st.card({ rec, sums, splitRec, confirmedRec, whoConfirmed, dayOf });
    if (notCompared) ties.reason = notCompared;
    else if (subCent) ties.reason = `${subCent} ${pl(subCent, 'amount in this file has', 'amounts in this file have')} more decimal places than their currency's smallest unit, so no exact sum exists and nothing was compared. The original amounts stay on their rows.`;
    else if (linesNotRead) ties.reason = `${linesNotRead} ${pl(linesNotRead, 'line in this file was', 'lines in this file were')} not read, so the sum of the lines may be missing amounts. It was not compared with the stated total.`;
    else if (computedMinor === null) ties.reason = 'The sum is outside the range this page holds exactly, an amount has more decimals than its currency holds, or the lines are not in one currency, so it was not compared.';
    else {
      const statedMinor = toMinor(rec.expected, currency);
      if (statedMinor === null) ties.reason = 'The stated total is outside the range this page holds exactly, or has more decimals than this currency holds, so it was not compared.';
      else if (toMinor(rec.actual, currency) !== computedMinor) ties.reason = 'The two ways of adding the lines disagree, so no result is given.';
      else ties = { status: computedMinor === statedMinor ? 'yes' : 'no', reason: null, statedMinor, computedMinor, diffMinor: computedMinor - statedMinor, summaryLine: rec.line };
    }
    // ---- checks ----
    const checks = [];
    // Lines not read belong to the file, not to one settlement: they are counted on the first settlement card only, so the cards of one file never add the same line twice.
    const nr = ordinal === 0 ? linesNotRead : 0;
    if (linesNotRead && ordinal > 0) checks.push(check('lines_read', 'info', 0, `${linesNotRead} ${pl(linesNotRead, 'line in this file was', 'lines in this file were')} not read. They are counted once, on the first settlement of this file.`));
    else checks.push(linesNotRead
      ? check('lines_read', 'needs_human', linesNotRead, `${linesNotRead} ${pl(linesNotRead, 'line in this file was', 'lines in this file were')} not read (too few or too many cells, or an amount that is not a number). This is counted for the whole file, not for one settlement.`)
      : check('lines_read', 'passed', 0, 'Every line of the file could be read.'));
    if (subCent) checks.push(check('amount_precision', ordinal === 0 ? 'needs_human' : 'info', 0, `${subCent} ${pl(subCent, 'amount in this file has', 'amounts in this file have')} more decimal places than their currency's smallest unit, so the totals of this file are not shown as numbers. The original amounts stay on their rows.`));
    checks.push(ties.status === 'yes' ? check('ties_to_stated_total', 'passed', 0, 'The lines add up to the total this file states for the settlement.')
      : ties.status === 'no' ? check('ties_to_stated_total', 'needs_human', 0, 'The lines do not add up to the total this file states for the settlement.')
        : check('ties_to_stated_total', 'not_checked', 0, ties.reason ?? 'Not compared.'));
    const unlisted = mine.filter((r) => categoryOf(r) === UNLISTED);
    checks.push(unlisted.length ? check('value_names_known', 'needs_human', unlisted.length, `${unlisted.length} ${pl(unlisted.length, 'line has', 'lines have')} an amount type and description that are not in our list. They are counted in the totals and not judged.`) : check('value_names_known', 'passed', 0, 'Every line\'s amount type and description is in our list.'));
    const outside = mine.filter((r) => r.outsidePeriod);
    for (const r of outside) flag(r.line, 'posted outside the settlement period the file states');
    if (period) checks.push(outside.length ? check('posted_in_period', 'needs_human', outside.length, `${outside.length} ${pl(outside.length, 'line was', 'lines were')} posted outside the period this settlement states.`) : check('posted_in_period', 'passed', 0, 'Every line is dated inside the period this settlement states.'));
    const undated = mine.filter((r) => !r.day);
    for (const r of undated) flag(r.line, 'no readable date');
    checks.push(undated.length ? check('dates_readable', 'needs_human', undated.length, `${undated.length} ${pl(undated.length, 'line has', 'lines have')} no readable date, so ${pl(undated.length, 'it', 'they')} cannot be placed in time.`) : check('dates_readable', 'passed', 0, 'Every line has a readable date.'));
    const noCur = mine.filter((r) => !r.currency || r.currencyAssumed);
    for (const r of noCur) flag(r.line, r.currency ? 'currency was assumed from the settlement' : 'no readable currency');
    checks.push(noCur.length ? check('currency_known', 'needs_human', noCur.length, `${noCur.length} ${pl(noCur.length, 'line has', 'lines have')} no currency of ${pl(noCur.length, 'its', 'their')} own (assumed from the settlement, or unreadable).`) : check('currency_known', 'passed', 0, 'Every line states its currency.'));
    checks.push(curs.length > 1 ? check('single_currency', 'needs_human', 0, `The lines of this settlement are in ${curs.length} currencies (${curs.join(', ')}). Each is totalled on its own and never added to another.`) : check('single_currency', 'passed', 0, 'The lines are in one currency.'));
    const collapsed = rec?.collapsed ?? 0;
    if (collapsed) checks.push(check('repeated_lines', 'info', collapsed, `${collapsed} exact repeated ${pl(collapsed, 'line was', 'lines were')} counted once, because only then do the lines add up to the stated total.`));
    // ---- findings (only when an engine report was given) ----
    let findings = null;
    if (fx) {
      const e = fx.get(rawId); const sh = (x) => ({ count: x ? x.ids.size : 0, lines: x ? x.lines.size : 0 });
      findings = { claimable: sh(e?.claimable), needsReview: sh(e?.needsReview), estimate: sh(e?.estimate), other: sh(e?.other) };
      for (const l of e?.other.lines ?? []) flag(l, 'cited by a finding that lists lines only or comes from a file that does not add up');
      if (findings.other.count) checks.push(check('finding_other', 'needs_human', findings.other.lines, `${findings.other.count} ${pl(findings.other.count, 'finding lists', 'findings list')} lines for a person to look at (no amount, or the file did not add up or was not fully checked).`));
      for (const l of e?.needsReview.lines ?? []) flag(l, 'cited by a finding that needs review');
      if (findings.needsReview.count) checks.push(check('finding_needs_review', 'needs_human', findings.needsReview.lines, `${findings.needsReview.count} ${pl(findings.needsReview.count, 'finding needs', 'findings need')} a person to decide (${findings.needsReview.lines} cited ${pl(findings.needsReview.lines, 'line', 'lines')}).`));
      if (findings.claimable.count) checks.push(check('finding_arithmetic', 'info', findings.claimable.lines, `${findings.claimable.count} ${pl(findings.claimable.count, 'finding is', 'findings are')} checked against the rows in this file (${findings.claimable.lines} cited ${pl(findings.claimable.lines, 'line', 'lines')}). See Findings. Kept apart from the review count.`));
      if (findings.estimate.count) checks.push(check('finding_estimate', 'info', findings.estimate.lines, `${findings.estimate.count} ${pl(findings.estimate.count, 'estimate', 'estimates')} (${findings.estimate.lines} cited ${pl(findings.estimate.lines, 'line', 'lines')}). Estimates are not added to anything.`));
    }
    // A failing check that cites no line of its own (the sum does not tie, several currencies) is pinned to the settlement's total line, so N is never 0 beside a failing check.
    const anchor = ties.summaryLine ?? sums[0]?.line ?? mine[0]?.line;
    for (const c of checks) if (c.status === 'needs_human' && c.lines === 0 && c.id !== 'lines_read' && anchor !== undefined && anchor !== null) flag(anchor, clean(c.text, 160).replace(/\.$/, ''));
    const needsHumanLines = [...why].sort((a, b) => a[0] - b[0]).slice(0, LIST_CAP).map(([line, reason]) => ({ file: index, line, why: reason }));
    const needsHumanLinesTotal = why.size;
    const ran = checks.filter((c) => c.status === 'passed' || c.status === 'needs_human');
    const passed = ran.filter((c) => c.status === 'passed').length; const notRun = checks.filter((c) => c.status === 'not_checked').length;
    const linesNeedingHuman = needsHumanLinesTotal + nr;
    const failing = ran.some((c) => c.status === 'needs_human');
    const found = findings ? (findings.claimable.count + findings.needsReview.count + findings.estimate.count + findings.other.count) > 0 : false;
    const headline = headlineOf(passed, ran.length, linesNeedingHuman, notRun);
    const cannotTell = [{ code: 'NOT_COMPARED_TO_BANK', text: CANNOT_TELL.NOT_COMPARED_TO_BANK }];
    if (ties.status === 'unknown') cannotTell.push({ code: 'NO_STATED_TOTAL', text: CANNOT_TELL.NO_STATED_TOTAL + (ties.reason ? ' (' + ties.reason + ')' : '') });
    cannotTell.push({ code: 'RATES_NOT_JUDGED', text: CANNOT_TELL.RATES_NOT_JUDGED }, { code: 'OTHER_SETTLEMENTS_NOT_SEEN', text: CANNOT_TELL.OTHER_SETTLEMENTS_NOT_SEEN }, { code: 'NAMES_LIST_INCOMPLETE', text: CANNOT_TELL.NAMES_LIST_INCOMPLETE }, { code: 'FILE_AS_GIVEN', text: CANNOT_TELL.FILE_AS_GIVEN });
    if (noCur.some((r) => r.currency && r.currencyAssumed)) cannotTell.push({ code: 'CURRENCY_ASSUMED', text: CANNOT_TELL.CURRENCY_ASSUMED });
    cards.push({
      schema: CHECK_SCHEMA, id: `${sha256.slice(0, 12)}:${index}:${sid ?? 'n' + ordinal}`, fileIndex: index, fileSha256: sha256, settlementId: sid, currency, period,
      status: failing || found || linesNeedingHuman > 0 ? 'needs_review' : ties.status === 'unknown' ? 'could_not_tie' : 'nothing_found', countInTotals: true,
      headline,
      checks, needsHumanLines, needsHumanLinesTotal, fileLevel: { linesNotRead }, ties, categories, findings, cannotTell,
      fingerprint: fp, intake: { duplicate: null },
    });
  });
  return cards;
}

/**
 * Per client: files checked / nothing found / needs review. `periods` is a list with one entry per stored period: its SettlementCheck[]
 * (or undefined for a period stored before this check existed, which is counted in neither bucket). A file counts once.
 */
export function checkRollup(periods) {
  const r = { files: 0, nothingFound: 0, couldNotTie: 0, needsReview: 0, notRead: 0, recorded: 0 };
  const RANK = { not_read: 3, needs_review: 2, could_not_tie: 1, nothing_found: 0 };
  for (const checks of periods ?? []) {
    if (!Array.isArray(checks)) continue; r.recorded++;
    const byFile = new Map();
    for (const c of checks) { if (c.status === 'duplicate_file') continue; const k = c.fileSha256 + ':' + c.fileIndex; const v = RANK[c.status] === undefined ? 2 : RANK[c.status]; byFile.set(k, Math.max(byFile.get(k) ?? 0, v)); }
    for (const v of byFile.values()) { r.files++; if (v === 3) r.notRead++; else if (v === 2) r.needsReview++; else if (v === 1) r.couldNotTie++; else r.nothingFound++; }
  }
  return r;
}

/**
 * Notices for the intake screen. `stored` is [{ clientLabel, periodLabel, checks:[{ settlementId, fileSha256, fingerprint? }] }].
 * Same contents: kind 'same_file'. Same settlement id in a file with other contents: kind 'same_settlement_id'. Nothing is refused here.
 */
export function intakeNotice(newChecks, stored) {
  const out = []; const seen = new Set();
  for (const c of newChecks ?? []) {
    if (c.status === 'not_read') continue;
    let hit = null;
    for (const s of stored ?? []) for (const o of s.checks ?? []) {
      if (o.fileSha256 === c.fileSha256 || (o.fingerprint?.normSha256 && o.fingerprint.normSha256 === c.fingerprint?.normSha256)) { hit = { kind: 'same_file', s }; break; }
      if (!hit && c.settlementId && o.settlementId === c.settlementId) hit = { kind: 'same_settlement_id', s };
    }
    if (!hit) continue;
    const key = [hit.kind, c.fileIndex, hit.kind === 'same_file' ? '' : c.settlementId, hit.s.clientLabel, hit.s.periodLabel].join('|'); if (seen.has(key)) continue; seen.add(key);
    const who = `${clean(hit.s.clientLabel, 80)}, period ${clean(hit.s.periodLabel, 40)}`;
    out.push({ kind: hit.kind, fileIndex: c.fileIndex, settlementId: c.settlementId, clientLabel: clean(hit.s.clientLabel, 80), periodLabel: clean(hit.s.periodLabel, 40),
      text: hit.kind === 'same_file' ? `This file has the same contents as one already stored for ${who}.`
        : `This file has the same settlement id as one already stored for ${who}, but different contents. A settlement can be issued again, and a file can be edited after download; this page cannot tell which. Compare the two before you store it.` });
  }
  return out;
}
