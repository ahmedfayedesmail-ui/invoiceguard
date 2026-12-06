// Row validation, refusal, deduplication record, reconciliation. Pure: rows in, data out.
export const ORDERING_RULE = 'time, then resource, then activity name, then input row number';
export const DEFAULTS = { timezone: null, currency: null, minYear: 1990, maxYear: 2100, maxListed: 1000 };

const DAYONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TS = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/;
const fmtCache = new Map();
function fmt(zone) {
  let f = fmtCache.get(zone);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); fmtCache.set(zone, f); }
  return f;
}
export function validZone(zone) { try { fmt(zone); return true; } catch { return false; } }
function localFields(ms, zone) { const o = {}; for (const p of fmt(zone).formatToParts(new Date(ms))) o[p.type] = +p.value; return o; }
function offsetAt(ms, zone) { const o = localFields(ms - (((ms % 1000) + 1000) % 1000), zone); return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - (ms - (((ms % 1000) + 1000) % 1000)); }

// Returns { ms } or { reason }. Never defaults.
export function parseTimestamp(v, settings) {
  if (typeof v !== 'string' || v === '') return { reason: 'TIMESTAMP_MISSING' };
  const dm = DAYONLY.exec(v.trim());
  if (dm) { // A date with no time is valid data at precision 'day': the calendar date at 00:00 UTC. It is never compared with a 'time' event.
    const y = +dm[1], mo = +dm[2], d = +dm[3]; const ms = Date.UTC(y, mo - 1, d); const c = new Date(ms);
    if (mo < 1 || mo > 12 || d < 1 || c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return { reason: 'TIMESTAMP_UNPARSEABLE' };
    if (y < settings.minYear || y > settings.maxYear) return { reason: 'TIMESTAMP_OUT_OF_RANGE' };
    return { ms, precision: 'day' };
  }
  const m = TS.exec(v.trim());
  if (!m) return { reason: 'TIMESTAMP_UNPARSEABLE' };
  const [, Y, Mo, D, H, Mi, S = '0', F = '0', Z] = m;
  const y = +Y, mo = +Mo, d = +D, h = +H, mi = +Mi, s = +S, ms3 = +(F + '00').slice(0, 3);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return { reason: 'TIMESTAMP_UNPARSEABLE' };
  const base = Date.UTC(y, mo - 1, d, h, mi, s, ms3);
  const chk = new Date(base);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return { reason: 'TIMESTAMP_UNPARSEABLE' };
  let ms;
  if (Z === 'Z') ms = base;
  else if (Z) {
    const sign = Z[0] === '-' ? -1 : 1; const hh = +Z.slice(1, 3); const mm = +Z.slice(-2);
    if (hh > 14 || mm > 59) return { reason: 'TIMESTAMP_UNPARSEABLE' };
    ms = base - sign * (hh * 60 + mm) * 60000;
  } else {
    if (!settings.timezone) return { reason: 'TIMESTAMP_NO_ZONE' };
    let g = base - offsetAt(base, settings.timezone); g = base - offsetAt(g, settings.timezone);
    const back = localFields(g, settings.timezone);
    if (back.year !== y || back.month !== mo || back.day !== d || back.hour !== h || back.minute !== mi) {
      // Nonexistent local time (clock moved forward). Refuse, never shift.
      return { reason: 'TIMESTAMP_LOCAL_TIME_DOES_NOT_EXIST' };
    }
    // Ambiguous local time (clock moved back): the earlier instant is used, always.
    const g2 = g - 3600000; const b2 = localFields(g2, settings.timezone);
    ms = (b2.year === y && b2.month === mo && b2.day === d && b2.hour === h && b2.minute === mi) ? g2 : g;
  }
  const yr = new Date(ms).getUTCFullYear();
  if (yr < settings.minYear || yr > settings.maxYear) return { reason: 'TIMESTAMP_OUT_OF_RANGE' };
  return { ms, precision: 'time' };
}

export function normalizeSettings(s) {
  const o = { ...DEFAULTS, ...(s ?? {}) };
  if (o.timezone != null && !validZone(o.timezone)) return { error: 'The timezone setting is not a valid zone name.' };
  return { settings: o };
}

export function ingest(rows, settings) {
  const refused = []; const refusedByReason = {}; const used = [];
  const refuse = (idx, reason) => { refusedByReason[reason] = (refusedByReason[reason] ?? 0) + 1; refused.push({ row: idx, reason }); };
  const seen = new Map(); const dupGroups = new Map(); let dupExtra = 0;
  const n = Array.isArray(rows) ? rows.length : 0;
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    if (r == null || typeof r !== 'object') { refuse(i, 'ROW_NOT_AN_OBJECT'); continue; }
    if (typeof r.case_id !== 'string') { refuse(i, 'CASE_ID_NOT_TEXT'); continue; }
    if (r.case_id.trim() === '') { refuse(i, 'CASE_ID_EMPTY'); continue; }
    if (typeof r.activity !== 'string') { refuse(i, 'ACTIVITY_NOT_TEXT'); continue; }
    if (r.activity.trim() === '') { refuse(i, 'ACTIVITY_EMPTY'); continue; }
    if (r.resource != null && typeof r.resource !== 'string') { refuse(i, 'RESOURCE_NOT_TEXT'); continue; }
    const t = parseTimestamp(r.timestamp, settings);
    if (t.reason) { refuse(i, t.reason); continue; }
    let amount = null;
    if (r.amount != null && r.amount !== '') {
      if (!Number.isSafeInteger(r.amount)) { refuse(i, 'AMOUNT_NOT_A_WHOLE_NUMBER_OF_MINOR_UNITS'); continue; }
      if (!settings.currency) { refuse(i, 'AMOUNT_WITHOUT_CURRENCY'); continue; }
      amount = r.amount;
    }
    const resource = r.resource ?? '';
    const key = JSON.stringify([r.case_id, r.activity, t.ms, t.precision, resource, amount]); // an amount that differs makes a different event, never a duplicate
    if (seen.has(key)) {
      dupExtra++; let g = dupGroups.get(key);
      if (!g) { g = { case_id: r.case_id, activity: r.activity, timestamp: new Date(t.ms).toISOString(), resource, copies: 1, rows: [seen.get(key)] }; dupGroups.set(key, g); }
      g.copies++; g.rows.push(i); continue;
    }
    seen.set(key, i);
    used.push({ idx: i, case_id: r.case_id, activity: r.activity, t: t.ms, precision: t.precision, resource, amount });
  }
  const rows_in = n; const rows_refused = refused.length; const rows_used = rows_in - rows_refused;
  if (rows_used !== used.length + dupExtra) throw new Error('reconciliation failed: rows_in is not rows_used plus rows_refused');
  return { used, refused, refusedByReason, duplicates: [...dupGroups.values()], dupExtra, rows_in, rows_used, rows_refused };
}

// ---- Bridge to the existing event log (src/process/event-log.js) ----
// rowsToLog(rows, settings) -> { ok:true, log, counts, refused, refusedByReason, duplicates } | { ok:false, reason, counts }
// settings.origin is required ('uploaded' or 'synthetic'); synthetic logs carry the standard label. The log is what validateLog accepts, so variants and analysis can run on it.
// Mapping: resource -> actor (null when absent); source = { file: 0, line: input row number (1-based), settlementId: '' } because a generic table has no settlement.
// A row with no amount becomes amountCents 0 with currency null. The existing analysis counts a null currency apart and never adds it to money, so 0 here means "no amount", not zero money. Flagged to the owner of the schema: amountCents should allow null.
import { SYNTHETIC_LABEL } from './event-log.js';
export function rowsToLog(rows, settings) {
  const ns = normalizeSettings(settings ?? {});
  if (ns.error) return { ok: false, reason: ns.error, counts: { rows_in: Array.isArray(rows) ? rows.length : 0 } };
  const st = ns.settings;
  if (st.origin !== 'uploaded' && st.origin !== 'synthetic') return { ok: false, reason: 'The settings must say whether the rows are uploaded or synthetic (origin).', counts: { rows_in: Array.isArray(rows) ? rows.length : 0 } };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, reason: 'The input has no rows.', counts: { rows_in: 0, rows_used: 0, rows_refused: 0 } };
  const r = ingest(rows, st);
  const counts = { rows_in: r.rows_in, rows_used: r.rows_used, rows_refused: r.rows_refused, duplicates_counted_once: r.dupExtra, events: r.used.length };
  if (r.used.length === 0) return { ok: false, reason: 'No row could be used, so there is nothing to report.', counts, refused: r.refused, refusedByReason: r.refusedByReason };
  const syn = st.origin === 'synthetic';
  const events = r.used.map((e) => ({ caseId: e.case_id, activity: e.activity, timestamp: e.t, precision: e.precision, actor: e.resource === '' ? null : e.resource, amountCents: e.amount ?? 0, currency: e.amount == null ? null : st.currency, source: { file: 0, line: e.idx + 1, settlementId: '' }, synthetic: syn }));
  return { ok: true, log: { meta: syn ? { origin: 'synthetic', label: SYNTHETIC_LABEL } : { origin: 'uploaded' }, events }, counts, refused: r.refused, refusedByReason: r.refusedByReason, duplicates: r.duplicates };
}
