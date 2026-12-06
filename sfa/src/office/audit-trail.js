// Compliance audit-trail export (Pick B). READ-ONLY over the office modules: it reads the workspace entries, the hash-chained log, the
// decision and sign-off records and (optionally) workspace seals, and writes ONE UTF-8 text file:
//   a human-readable cover, then the log as JSONL between two marker lines.
// It changes no finding, money figure, decision, sign-off or log entry, and it calls no network.
// What it shows: whether the chain, as read at export time, links and hashes without a break; and what the cover says about each entry.
// What it does not show: who wrote an entry, that a clock reading is right, or that a whole-chain rewrite did not happen (no signing key, no trusted clock).
import { verifyChain, parseJsonl, toJsonl } from './log.js';
import { hashValue, GENESIS } from './canon.js';
import { sealText } from './seal.js';
import { count, agree } from '../contracts/plural.js';

export const AUDIT_TRAIL_FORMAT = 'sfa-audit-trail.v1';
export const BEGIN = '===== BEGIN CHAIN (JSONL: one log entry per line, hash-chained) =====';
export const END = '===== END CHAIN =====';
const TL_BEGIN = '----- TIMELINE (derived from the chain below, entry by entry) -----';
const TL_END = '----- END TIMELINE -----';
export const FILE_NAME = 'sfa-audit-trail.txt';
export const SHOWN_MAX = 2000;
export class AuditTrailRefusal extends Error { constructor(code, text) { super(text); this.name = 'AuditTrailRefusal'; this.code = code; } }
const refuse = (c, t) => { throw new AuditTrailRefusal(c, t); };

// Text from the log is shown on the cover with every control, invisible, direction and line-break character written out as <U+XXXX>, so it cannot add lines, markers or hidden text.
const ODD = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;
export function shown(v, max = SHOWN_MAX) {
  const full = typeof v === 'string' ? v : v === undefined ? '' : (() => { try { return JSON.stringify(v); } catch { return String(v); } })();
  const cut = full.length > max ? full.slice(0, max) : full;
  const esc = cut.replace(ODD, (c) => '<U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + '>');
  return full.length > max ? `${esc}  [CUT OFF: shows ${max} of ${full.length} characters; the whole text is in the chain below]` : esc;
}
const one = (v, n = 200) => shown(v, n);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function timelineLines(entries) {
  const L = [];
  if (!entries.length) { L.push('The log has no entries.'); return L; }
  for (const e0 of entries) {
    const e = obj(e0); const d = obj(e.detail);
    const what = [d.action, d.state].filter((x) => x !== undefined).map((x) => one(x, 60)).join(' / ');
    const id = d.decisionId ?? d.signoffId;
    L.push(`[${one(e.seq, 20)}] ${one(e.at, 80)}  ${one(e.event, 40)}  by ${one(e.actor, 100)}`);
    if (what || id !== undefined) L.push(`    what: ${what || 'not stated'}${id !== undefined ? `   record: ${one(id, 40)}` : ''}`);
    const scope = ['clientId', 'periodId', 'runId', 'ruleVersion', 'findingKey'].filter((k) => e[k] !== undefined).map((k) => `${k.replace('Id', '')}=${one(e[k], 120)}`);
    if (scope.length) L.push(`    scope: ${scope.join('  ')}`);
    if (d.reason !== undefined) L.push(`    reason (typed by the office, not checked here): "${shown(d.reason)}"`);
    L.push(`    entry_hash: ${one(e.hash, 80)}`);
  }
  return L;
}

function readRecords(entries) {
  const dec = [], sig = []; const unreadable = [];
  for (const [path, text] of Object.entries(obj(entries))) {
    const m = /^clients\/([A-Za-z0-9_-]{1,64})\/(decisions|signoffs)\.jsonl$/.exec(path); if (!m) continue;
    try { for (const r of parseJsonl(text)) (m[2] === 'decisions' ? dec : sig).push({ ...r, __folder: m[1] }); } catch { unreadable.push(path); }
  }
  return { dec, sig, unreadable };
}
const safeHash = (r) => { try { const { __folder, ...rest } = r; return hashValue(rest); } catch { return null; } };

function crossCheck(log, entries) {
  const { dec, sig, unreadable } = readRecords(entries);
  const logOf = (event, key) => { const m = new Map(); for (const e of log) { const o = obj(e); const d = obj(o.detail); if (o.event === event && d[key] !== undefined) m.set(JSON.stringify([o.clientId ?? null, d[key]]), o); } return m; };
  const dm = logOf('decision', 'decisionId'), sm = logOf('signoff', 'signoffId');
  const bad = []; let matched = 0;
  const check = (recs, m, hashKey, label) => {
    const seen = new Set();
    for (const r of recs) {
      const k = JSON.stringify([r.clientId ?? null, r.id]); seen.add(k); const e = m.get(k);
      if (!e) { bad.push(`${label} ${one(r.id, 40)} (client ${one(r.clientId, 80)}): no chain entry`); continue; }
      if (r.__folder !== r.clientId || obj(e.detail)[hashKey] !== safeHash(r)) { bad.push(`${label} ${one(r.id, 40)} (client ${one(r.clientId, 80)}): the stored record does not match the chain entry`); continue; }
      matched += 1;
    }
    let without = 0; for (const k of m.keys()) if (!seen.has(k)) without += 1; return without;
  };
  const without = check(dec, dm, 'decisionHash', 'decision') + check(sig, sm, 'signoffHash', 'sign-off');
  return { checked: dec.length + sig.length, matched, mismatched: bad.length, withoutRecord: without, unreadable, problems: bad };
}

function chainState(log) {
  if (!log.length) return { status: 'empty', ok: true };
  const v = verifyChain(log); return v.ok ? { status: 'passed', ok: true, length: v.length } : { status: 'FAILED', ok: false, brokenAt: v.brokenAt, reason: v.reason };
}
const REASON_TEXT = { sequence: 'the entry numbers do not run 0, 1, 2 ...', link: 'the entry does not link to the one before it', hash: 'the entry text does not match its own hash', unreadable: 'the entry could not be read' };

/**
 * entries: the office workspace entries as text ({ 'log.jsonl', 'clients/<id>/decisions.jsonl', 'clients/<id>/signoffs.jsonl' }). Missing = none recorded.
 * seals: optional [{ clientId, periodId, status: 'sealed'|'pruned'|'refused', seal?, selfCheck?, message? }], gathered by the caller.
 * generatedAt: ISO string supplied by the caller (this module has no clock).
 */
export function buildAuditTrail({ entries = {}, seals = [], generatedAt } = {}) {
  if (typeof generatedAt !== 'string' || Number.isNaN(Date.parse(generatedAt)) || new Date(Date.parse(generatedAt)).toISOString() !== generatedAt) refuse('NO_GENERATED_AT', 'An export needs an ISO generatedAt supplied by the caller. This module has no clock.');
  let log = [];
  try { if (typeof obj(entries)['log.jsonl'] === 'string') log = parseJsonl(entries['log.jsonl']); } catch (e) { refuse('LOG_UNREADABLE', 'The log could not be read as one JSON object per line (' + e.message + '). No file was written, because a file that hid this would look whole.'); }
  let body; try { body = toJsonl(log); } catch { refuse('LOG_UNREADABLE', 'The log holds a value that cannot be written back exactly. No file was written.'); }
  const chain = chainState(log); const records = crossCheck(log, entries);
  const head = log.length ? obj(log.at(-1)).hash : null;
  const byEvent = {}; for (const e of log) { const k = String(obj(e).event); byEvent[k] = (byEvent[k] ?? 0) + 1; }
  const C = [];
  C.push(`SFA AUDIT TRAIL (${AUDIT_TRAIL_FORMAT})`, 'A copy of the office log of this workspace, with a plain-language cover. It is a record for review. It is not a claim, a filing or a certificate.', '');
  C.push(`format: ${AUDIT_TRAIL_FORMAT}`, `generated_at: ${generatedAt} (supplied by the exporting page; the clock of the machine that exported)`, `chain_entries: ${log.length}`, `chain_head: ${head ?? 'none'}`);
  C.push(`chain_check_at_export: ${chain.status}`);
  if (!chain.ok) C.push(`chain_broken_at: ${chain.brokenAt} (${chain.reason})`);
  C.push(`records_disagree_with_chain: ${records.mismatched}`, `chain_entries_without_record: ${records.withoutRecord}`, `record_files_unreadable: ${records.unreadable.length}`, '');
  C.push('CHAIN CHECK AT EXPORT');
  if (chain.status === 'empty') C.push('The log has no entries, so there was nothing to check. Nothing was recorded in this workspace log. That is not a record that nothing happened elsewhere, and it is not a pass.');
  else if (chain.ok) C.push(`All ${log.length} entries link to the one before and match their own hash. This shows no entry in this file was changed, removed or reordered after it was written, as far as the chain itself can tell.`);
  else C.push(`The chain check FAILED at entry ${chain.brokenAt}: ${REASON_TEXT[chain.reason] ?? chain.reason}. An entry was changed, removed, reordered or damaged at or before that point. Do not rely on this file as a record until the cause is found. The entries are listed as they are held, so a person can look.`);
  C.push('');
  C.push('ENTRIES BY KIND');
  if (!log.length) C.push('none'); else for (const k of Object.keys(byEvent).sort()) C.push(`${one(k, 40)}: ${byEvent[k]}`);
  C.push('', TL_BEGIN, ...timelineLines(log), TL_END, '');
  C.push('RECORDS CHECK (decision and sign-off files against the chain)');
  C.push(`${count(records.checked, 'stored record')} read; ${records.matched} match their chain entry; ${records.mismatched} do not; ${records.withoutRecord} chain entr${records.withoutRecord === 1 ? 'y has' : 'ies have'} no stored record.`);
  for (const p of records.problems.slice(0, 50)) C.push('  ' + p);
  if (records.problems.length > 50) C.push(`  ... and ${records.problems.length - 50} more`);
  for (const u of records.unreadable) C.push(`  record file could not be read: ${one(u, 120)}`);
  C.push('');
  C.push('WORKSPACE SEALS');
  const sl = Array.isArray(seals) ? seals : [];
  if (!sl.length) C.push('None were supplied with this export.');
  C.push('Each seal below was rebuilt at export time from the stored period (file hashes, tool version, report). It is not the seal shown on the day the audit ran. It ties a report to one set of bytes.');
  for (const s of sl) {
    const o = obj(s); C.push(`client ${one(o.clientId, 80)}, period ${one(o.periodId, 80)}:`);
    if (o.status === 'sealed') { for (const l of sealText(o.seal)) C.push('  ' + one(l, 400)); if (o.selfCheck) C.push('  seal self-check: ' + one(o.selfCheck, 200)); }
    else if (o.status === 'pruned') C.push('  stored as a summary only (retention removed the detail), so no seal can be rebuilt.');
    else C.push('  no seal: ' + one(o.message ?? 'not stated', 300));
  }
  C.push('');
  C.push('WHAT THIS FILE DOES NOT SHOW');
  C.push('- Who wrote an entry. Names are labels typed by the office. This tool has no login.');
  C.push('- That a timestamp is right. Each is a machine-clock reading supplied when the entry was written.');
  C.push('- That nobody rewrites the whole chain. Anyone who rewrites the whole chain, or the file and its cover together, can make them agree. There is no signing key and no trusted clock.');
  C.push('- That a reason is true, or that any figure in the audit is right. Reasons are the office\'s own words.');
  C.push('- Anything about Amazon, a payment, or what a claim will do.');
  C.push('', 'HOW TO CHECK THIS FILE AGAIN');
  C.push(`Read the lines between the two marker lines below as JSONL and run the log chain check on them, or use verifyAuditTrail in src/office/audit-trail.js. It re-reads the whole file: the chain, the entry count and head hash on this cover, and the timeline above. Any difference is reported.`, '');
  const text = C.join('\n') + '\n' + BEGIN + '\n' + body + END + '\n';
  return { ok: true, text, fileName: FILE_NAME, chain, records, summary: { format: AUDIT_TRAIL_FORMAT, generatedAt, entries: log.length, head, chain: chain.status, records: { checked: records.checked, matched: records.matched, mismatched: records.mismatched, withoutRecord: records.withoutRecord } } };
}

/** Re-read an exported file. Never trusts the cover: it recomputes everything it can from the chain and compares. */
export function verifyAuditTrail(text) {
  const problems = []; const fail = (m) => { problems.push(m); };
  const out = (extra = {}) => ({ ok: problems.length === 0, problems, count: 0, head: null, coverAgrees: false, chain: null, entries: [], ...extra });
  if (typeof text !== 'string' || !text) { fail('the file is empty'); return out(); }
  if (text.charCodeAt(0) === 0xFEFF) { fail('the file starts with a byte-order mark; it was changed after export'); return out(); }
  if (text.includes('\r')) { fail('the file holds carriage returns; it was changed after export'); return out(); }
  const ls = text.split('\n'); const bi = ls.indexOf(BEGIN), ei = ls.indexOf(END);
  if (ls.filter((l) => l === BEGIN).length !== 1 || ls.filter((l) => l === END).length !== 1 || bi < 0 || ei < bi) { fail('the chain markers are missing, repeated or out of order'); return out(); }
  if (ls.slice(ei + 1).join('\n') !== '') { fail('there is text after the chain end marker'); return out(); }
  const cover = ls.slice(0, bi); const bodyText = ls.slice(bi + 1, ei).map((l) => l + '\n').join('');
  let entries; try { entries = parseJsonl(bodyText); } catch (e) { fail('the chain is not readable JSONL: ' + e.message); return out(); }
  let canonicalBody; try { canonicalBody = toJsonl(entries); } catch { fail('the chain holds a value that is not canonical JSON'); return out({ entries }); }
  if (canonicalBody !== bodyText) fail('the chain text is not in the exact form the export writes (whitespace or key order was changed)');
  const state = chainState(entries); if (!state.ok) fail(`the chain check fails at entry ${state.brokenAt} (${state.reason})`);
  const claim = (k) => { const m = cover.filter((l) => l.startsWith(k + ': ')); return m.length === 1 ? m[0].slice(k.length + 2) : null; };
  let agrees = true; const bad = (m) => { agrees = false; fail(m); };
  if (claim('format') !== AUDIT_TRAIL_FORMAT) bad('the cover does not name this format');
  if (claim('chain_entries') !== String(entries.length)) bad('the cover entry count does not match the chain');
  const head = entries.length ? obj(entries.at(-1)).hash : null;
  if (claim('chain_head') !== (head ?? 'none')) bad('the cover head hash does not match the chain');
  if (claim('chain_check_at_export') !== state.status) bad('the cover states a chain check result that differs from the chain as it reads now');
  if (!state.ok && claim('chain_broken_at') !== `${state.brokenAt} (${state.reason})`) bad('the cover does not state where the chain breaks');
  const a = cover.indexOf(TL_BEGIN), b = cover.indexOf(TL_END);
  if (a < 0 || b < a) bad('the cover timeline is missing'); else if (cover.slice(a + 1, b).join('\n') !== timelineLines(entries).join('\n')) bad('the cover timeline differs from the chain (an entry, reason, actor or timestamp on the cover was changed)');
  // Fixed cover wording and the entries-by-kind block are derivable from the chain or constant: re-check them, so a cover that drops a limit or inflates a count does not pass.
  const FIXED = [
    `SFA AUDIT TRAIL (${AUDIT_TRAIL_FORMAT})`,
    'CHAIN CHECK AT EXPORT',
    'RECORDS CHECK (decision and sign-off files against the chain)',
    'WORKSPACE SEALS',
    'WHAT THIS FILE DOES NOT SHOW',
    '- Who wrote an entry. Names are labels typed by the office. This tool has no login.',
    '- That a timestamp is right. Each is a machine-clock reading supplied when the entry was written.',
    '- That nobody rewrites the whole chain. Anyone who rewrites the whole chain, or the file and its cover together, can make them agree. There is no signing key and no trusted clock.',
    '- That a reason is true, or that any figure in the audit is right. Reasons are the office\'s own words.',
    '- Anything about Amazon, a payment, or what a claim will do.',
    'HOW TO CHECK THIS FILE AGAIN',
  ];
  for (const f of FIXED) if (!cover.includes(f)) bad('a fixed cover section is missing or was changed: "' + f.slice(0, 60) + '"');
  const byEvent = {}; for (const e of entries) { const k = String(obj(e).event); byEvent[k] = (byEvent[k] ?? 0) + 1; }
  const ekLines = !entries.length ? ['none'] : Object.keys(byEvent).sort().map((k) => `${one(k, 40)}: ${byEvent[k]}`);
  const ek = cover.indexOf('ENTRIES BY KIND');
  if (ek < 0) bad('the cover entries-by-kind block is missing');
  else if (a <= ek || cover.slice(ek + 1, a).join('\n') !== [...ekLines, ''].join('\n')) bad('the cover entries-by-kind counts do not match the chain');
  return out({ count: entries.length, head, coverAgrees: agrees, chain: state, entries });
}

/** Workspace adapter: reads the raw office entries (no verification, so a broken chain is exported and stated, not refused) and the stored periods' seals. Read-only. */
export async function buildAuditTrailFromWorkspace(ws, { generatedAt, buildSeal, checkSealSelf } = {}) {
  let entries; try { entries = await ws.officeEntries(); } catch (e) { refuse('OFFICE_ENTRIES_UNREADABLE', 'The saved office entries could not be read from this workspace (' + one(e?.message, 160) + '). No file was written.'); }
  const seals = [];
  for (const rec of ws.list()) {
    let periods = []; try { periods = await ws.periods(rec.id); } catch { seals.push({ clientId: rec.id, periodId: '(all)', status: 'refused', message: 'the periods of this client could not be read' }); continue; }
    for (const per of periods) {
      let data; try { data = await ws.period(rec.id, per.id); } catch (e) { seals.push({ clientId: rec.id, periodId: per.id, status: 'refused', message: 'the stored period could not be read: ' + one(e?.message, 120) }); continue; }
      if (data.pruned) { seals.push({ clientId: rec.id, periodId: per.id, status: 'pruned' }); continue; }
      const snap = data.snapshot; const inputs = (snap.inputs ?? []).map((i) => ({ source: i.source, file: i.index, sha256: i.sha256, bytes: i.bytes, lines: i.lines }));
      const r = await buildSeal({ inputs, rulePacks: [], report: snap.report, ranAt: snap.ranAt });
      if (!r.ok) { seals.push({ clientId: rec.id, periodId: per.id, status: 'refused', message: r.message }); continue; }
      seals.push({ clientId: rec.id, periodId: per.id, status: 'sealed', seal: r.seal, selfCheck: (await checkSealSelf(r.seal)).line });
    }
  }
  return buildAuditTrail({ entries, seals, generatedAt });
}
