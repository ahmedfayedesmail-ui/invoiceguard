// Shared helpers for the benchmark harness. No product import here: arms import what they need,
// the scorer imports ONLY this file's pure helpers (tsv, fx), never src/ and never an arm.
import { createHash } from 'node:crypto';

export const PERIODS = 6;
export const PERIOD_DAYS = 14;
export const START_DATE = '2026-01-05';
// Declared scoring convention, applied identically to truth and to every arm. Not a market rate.
export const FX_TO_EUR = { EUR: 1, GBP: 1.15 };
export const toEur = (amount, cur) => amount * (FX_TO_EUR[cur] ?? NaN);
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function splitLines(text) {
  const t = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const lines = t.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}
/** Parse a settlement TSV into rows. line is 1-based file line (header = 1), like the product's refs. */
export function readTsv(text) {
  const lines = splitLines(text);
  if (!lines.length) return { header: [], rows: [] };
  const header = lines[0].split('\t');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split('\t'); const o = { line: i + 1, raw: lines[i] };
    header.forEach((h, j) => { o[h] = c[j] ?? ''; });
    rows.push(o);
  }
  return { header, rows };
}
export const num = (s) => { const v = parseFloat(String(s).replace(',', '.')); return Number.isFinite(v) ? v : NaN; };
/** ISO yyyy-mm-dd from either iso or dd.mm.yyyy */
export function isoDay(s) {
  if (!s) return null;
  const m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const n = /^(\d{4}-\d{2}-\d{2})/.exec(s); return n ? n[1] : null;
}
export const dayNo = (iso) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(START_DATE + 'T00:00:00Z')) / 86400000);
export const periodOfDay = (iso) => Math.min(PERIODS - 1, Math.max(0, Math.floor(dayNo(iso) / PERIOD_DAYS)));

export const CLASSES = ['unit_fee_step', 'referral_rate', 'duplicate', 'unexplained_charge', 'other'];
/** Result schema every arm returns for one (client, market) unit. */
export function emptyResult() { return { findings: [], warnings: [], integrityFlag: false, notes: [] }; }

/** RFC4180-ish CSV parser (quotes, doubled quotes, CRLF). Returns array of arrays. */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
export const csvEsc = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/** Plain findings table the two method arms hand to a client: exactly the columns the method produces, nothing added. */
export function methodCsv(findings, cur) {
  const head = ['sku', 'kind', 'first_day', 'currency', 'amount', 'rows_cited', 'formula'];
  return [head, ...findings.map((f) => [f.sku ?? '', f.class, f.firstDay ?? '', f.currency ?? cur, f.money ?? '', f.refs?.length ?? 0, f.formula ?? ''])].map((r) => r.map(csvEsc).join(',')).join('\n') + '\n';
}
export const METHOD_COLMAP = { sku: 'sku', firstDay: 'first_day', currency: 'currency', amount: 'amount', state: null, rowsCited: 'rows_cited', formula: 'formula', limit: null };
