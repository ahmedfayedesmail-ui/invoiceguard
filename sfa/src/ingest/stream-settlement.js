// Chunked settlement parse. Same result as parseSettlement(decodeBytes(bytes).text) on every file the string path accepts, with memory O(chunk + rows).
// Two passes over a re-readable source (src/ingest/stream-source.js). Design and the known differences: docs/b1/CHUNKED-INGEST-DESIGN.md.
// Never returns a partial result: any failure is { ok:false, error } and no rows.
import { shown, shownList } from './plain.js';
import { sha256Init, sha256Add, sha256Hex } from './sha256.js';
import { createRecordStream } from './stream-reader.js';
import { SETTLEMENT_COLUMNS, CONTEXT_COLUMNS } from './settlement.js';
import { parseAmount, amountParts, hasExcessPrecision, classifyAmountShape, conventionRefusal } from './numbers.js';
import { exponentOf } from '../contracts/currency.js';
import { isKnownCurrency } from '../data/iso4217.js';
import { pickPosted, parseDate } from './dates.js';
import { classifyPairDetailed, isKnownTransactionType } from './dictionary.js';
import { STREAM_LIMITS, estimateHeapBytes, heapOver } from './stream-limits.js';
import { count, agree } from '../contracts/plural.js';

const NEEDED = ['amount-type', 'amount-description', 'amount'];
const V1_MARKERS = ['price-type', 'item-related-fee-type', 'item-related-fee-amount', 'price-amount', 'order-fee-type'];
/** Copies a string out of its parent buffer. V8 keeps a slice of a long string pointing at the whole parent, which would keep every chunk alive. */
const own = (s) => (s.length < 13 ? s : (' ' + s).slice(1));
const mkIntern = () => { const m = new Map(); return (v) => { if (v === '') return ''; const h = m.get(v); if (h !== undefined) return h; if (m.size < 200000) { const o = own(v); m.set(o, o); return o; } return own(v); }; };
// 53-bit key of a raw record: two independent 32-bit hashes. See the design doc for why a collision is bounded by the settlement's own total check.
const hash53 = (s) => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } return (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff); };

/** Running SHA-256 of the decoded text (as UTF-8) plus its length. Pass 1 and pass 2 must agree, or the file changed between the reads; the engine also compares it to tell the same file sent twice. */
const digestInit = () => ({ s: sha256Init(), n: 0 });
const digestAdd = (d, t) => { sha256Add(d.s, t); d.n += t.length; };
const digestKey = (d) => sha256Hex(d.s) + ':' + d.n;
const td = (label, fatal, ignoreBOM = false) => { try { return new TextDecoder(label, { fatal, ignoreBOM }); } catch { return null; } };
function utf16Guess(u) { const n = Math.min(u.length, 4000); if (n < 8) return null; let even = 0, odd = 0; for (let i = 0; i < n; i++) if (u[i] === 0) { if (i % 2) odd++; else even++; } const half = n / 2; if (odd > half * 0.3 && even < half * 0.02) return 'utf-16le'; if (even > half * 0.3 && odd < half * 0.02) return 'utf-16be'; return null; }
function sjisPairs(u) { let p = 0; const n = Math.min(u.length, 20000); for (let i = 0; i < n - 1; i++) { const a = u[i]; if (a === 0x82 || a === 0x83 || (a >= 0x88 && a <= 0x9f)) { const b = u[i + 1]; if ((b >= 0x40 && b <= 0x7e) || (b >= 0x80 && b <= 0xfc)) { p++; i++; } } } return p; }

/** UTF-8 size of a decoded string: the unit load.js counts for TOO_LARGE (decoded text, not file bytes). */
export function utf8Bytes(t) { let n = 0; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xd800 && c <= 0xdbff && i + 1 < t.length && (t.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; } else n += 3; } return n; }
const refuse = (error, message, extra = {}) => ({ ok: false, error, message, ...extra });
/** A failure that is not about the file's content: a source that threw, a decoder that failed, a cancel. Always a refusal. */
class Stop extends Error { constructor(result) { super(result.message); this.result = result; } }

const HEAD_BYTES = 20003; // the Shift_JIS window is the first 20000 bytes AFTER a BOM (3 bytes at most), as decodeBytes counts it
// Bytes of the first chunks (up to 20000) decide the encoding the way decodeBytes decides it.
async function readHeadBytes(source) {
  const parts = []; let n = 0;
  for await (const c of source.chunks()) { parts.push(c); n += c.length; if (n >= HEAD_BYTES) break; }
  const u = new Uint8Array(Math.min(n, HEAD_BYTES)); let o = 0; for (const p of parts) { const take = Math.min(p.length, u.length - o); u.set(p.subarray(0, take), o); o += take; if (o >= u.length) break; }
  return u;
}

/** Decides the encoding plan from the head bytes. Mirrors decodeBytes. The UTF-8 validity check needs the whole file, so utf-8 is tried first and a decoder failure restarts the pass as Windows-1252. */
function planEncoding(head, optEncoding, fileIsShorter) {
  const issues = []; let bom = null; let skip = 0; let encoding = 'utf-8'; let guessed = false; let explicit = false;
  if (optEncoding) {
    const d = td(optEncoding, false);
    if (d) return { encoding: String(optEncoding).toLowerCase(), guessed: false, issues, bom: null, skip: 0, explicit: true, fatal: false, label: optEncoding };
    issues.push({ code: 'ENCODING_LABEL_UNSUPPORTED', message: 'The encoding "' + (/^[A-Za-z0-9][A-Za-z0-9._:-]{0,39}$/.test(String(optEncoding)) ? String(optEncoding) : 'the one chosen') + '" is not supported by this browser. The file was decoded automatically instead.' });
  }
  if (head.length >= 3 && head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) { bom = 'utf-8'; skip = 3; }
  else if (head.length >= 2 && head[0] === 0xff && head[1] === 0xfe) { bom = 'utf-16le'; skip = 2; encoding = 'utf-16le'; }
  else if (head.length >= 2 && head[0] === 0xfe && head[1] === 0xff) { bom = 'utf-16be'; skip = 2; encoding = 'utf-16be'; }
  else { const g = utf16Guess(head); if (g) { encoding = g; guessed = true; issues.push({ code: 'UTF16_NO_BOM', message: 'The file has no byte order mark but looks like UTF-16 (' + g + '). It was decoded as UTF-16. Open the original download without re-saving it if the text looks wrong.' }); } }
  return { encoding, guessed, issues, bom, skip, explicit, fatal: !encoding.startsWith('utf-16'), label: encoding };
}

/** Yields decoded text pieces. For bytes: a streaming TextDecoder; BOM bytes skipped (or, for an explicit label, a leading U+FEFF removed). */
async function* textPieces(source, plan, stats) {
  stats.digest = digestInit(); stats.headSeen = 0; stats.headParts = [];
  for await (const t of textPieces0(source, plan, stats)) { digestAdd(stats.digest, t); yield t; }
}
async function* textPieces0(source, plan, stats) {
  if (source.kind === 'text') { let first = true; for await (const c of source.chunks()) { stats.bytes += c.length; stats.chunks++; yield first && c.charCodeAt(0) === 0xfeff ? c.slice(1) : c; first = false; } return; }
  const dec = td(plan.label, plan.fatal, plan.explicit); let skip = plan.skip; let first = true;
  for await (const c of source.chunks()) {
    stats.bytes += c.length; stats.chunks++;
    if (stats.headSeen < HEAD_BYTES) { const take = c.subarray(0, HEAD_BYTES - stats.headSeen); (stats.headParts ??= []).push(take.slice()); stats.headSeen += take.length; } // F5: the bytes this pass sees at the start of the file
    let b = c; if (skip) { const k = Math.min(skip, b.length); b = b.subarray(k); skip -= k; }
    let t = dec.decode(b, { stream: true });
    if (first && t.length) { if (plan.explicit && t.charCodeAt(0) === 0xfeff) { t = t.slice(1); plan.bomSeen = true; } first = false; }
    if (t.length) yield t;
  }
  const t = dec.decode(); if (t.length) yield t;
}

/** One pass over the source: yields record batches. */
async function* recordBatches(source, plan, lim, st, check) {
  const rs = createRecordStream({ delimiter: '\t' });
  for await (const piece of textPieces(source, plan, st)) {
    check();
    const recs = rs.push(piece); if (recs.length) yield recs;
  }
  const last = rs.finish(); if (last.length) yield last;
  st.counts = rs.counts;
}

export async function parseSettlementStream(source, opts = {}) {
  try { return await run(source, opts); }
  catch (e) {
    if (e instanceof Stop) return e.result;
    if (e && e.code === 'RECORD_TOO_LARGE') return refuse('RECORD_TOO_LARGE', 'One line of this file is far longer than any settlement line. The file was not read, and nothing was cut off silently.');
    return refuse('CHUNK_FAILED', 'The file could not be read to the end (' + String(e?.message ?? e).slice(0, 120) + '). Nothing was checked, and no partial result was kept. Add the file again.');
  }
}

async function run(source, opts) {
  if (typeof source === 'string') { const t = source; source = { kind: 'text', byteLength: t.length, chunks: function* () { for (let i = 0; i < t.length; i += 1 << 20) yield t.slice(i, i + (1 << 20)); } }; }
  else if (source instanceof Uint8Array || source instanceof ArrayBuffer) { const u = source instanceof Uint8Array ? source : new Uint8Array(source); source = { kind: 'bytes', byteLength: u.length, chunks: function* () { for (let i = 0; i < u.length; i += 1 << 20) yield u.subarray(i, Math.min(u.length, i + (1 << 20))); } }; }
  if (!source || typeof source.chunks !== 'function') return refuse('NOT_RE_READABLE', 'This input cannot be read twice, so it was not read. Nothing was checked.');
  const lim = { ...STREAM_LIMITS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  for (const k of ['maxRows', 'maxBytes']) if (!(Number.isInteger(lim[k]) && lim[k] >= 1 && lim[k] <= STREAM_LIMITS[k])) lim[k] = STREAM_LIMITS[k];
  const check = () => { if (typeof opts.isCancelled === 'function' && opts.isCancelled()) throw new Stop(refuse('CANCELLED', 'Cancelled.')); };
  const progress = (o) => { try { if (typeof opts.onProgress === 'function') opts.onProgress(o); } catch { /* advisory */ } };
  const fileIx = Number.isInteger(opts.file) ? opts.file : 0; const fileName = typeof opts.fileName === 'string' ? opts.fileName.slice(0, 200) : '';
  const notes = [];
  if (!(source.byteLength > 0)) return refuse('EMPTY', 'The file is empty.');
  if (source.byteLength / 2 > lim.maxBytes) return refuse('TOO_LARGE', `This file is ${(source.byteLength / 1e6).toFixed(1)} MB. The limit is ${lim.maxBytes / 1e6} MB. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`, { bytes: source.byteLength });

  // ---------- encoding plan (decodeBytes rules) ----------
  let plan, headBytes = null;
  if (source.kind === 'bytes') { headBytes = await readHeadBytes(source); plan = planEncoding(headBytes, opts.encoding, false); }
  else plan = { encoding: 'utf-8', guessed: false, issues: [], bom: null, skip: 0, explicit: false, fatal: false, label: 'utf-8' };
  const userDecode = opts.decode && typeof opts.decode === 'object' ? opts.decode : null;

  // ---------- pass 1: scan ----------
  let scan = null;
  for (let attempt = 0; attempt < 2 && !scan; attempt++) {
    try { scan = await scanPass(source, plan, lim, check, progress, headBytes); }
    catch (e) {
      if (source.kind === 'bytes' && plan.fatal && plan.encoding === 'utf-8' && !plan.explicit && e instanceof TypeError) { // invalid UTF-8 somewhere in the file: the whole file is read as Windows-1252, as decodeBytes does
        const issues = plan.issues.slice(); issues.push({ code: 'ENCODING_FALLBACK_1252', message: 'The file is not valid UTF-8. It was decoded as Windows-1252, which is a guess. Accented letters in SKUs and names may be wrong. Matching on SKUs with non-ASCII characters is not trusted unless the encoding is confirmed.' });
        if (sjisPairs(headBytes.subarray(plan.skip)) >= 10) issues.push({ code: 'ENCODING_MAYBE_SHIFT_JIS', message: 'The bytes also look like Shift_JIS (Japanese marketplaces). Windows-1252 may be the wrong guess. Choose the encoding explicitly.' });
        plan = { ...plan, encoding: 'windows-1252', label: 'windows-1252', guessed: true, issues, fatal: false };
        continue;
      }
      throw e;
    }
  }
  if (scan.refusal) return scan.refusal;
  // decode result, same shape and order of issues as decodeBytes (without the text)
  const issues = plan.issues.slice(); if (!userDecode && plan.bom && !plan.explicit) issues.push({ code: 'BOM_STRIPPED', message: 'A ' + plan.bom + ' byte order mark was removed.' });
  if (plan.explicit && plan.bomSeen) plan.bom = 'bom';
  if (scan.mojibake) issues.push({ code: 'MOJIBAKE_SUSPECT', message: 'The text contains sequences such as "Ã©", which usually mean a UTF-8 file was read as Windows-1252 and saved again. SKUs with accents may not match other files.' });
  if (scan.replacementChars) issues.push({ code: 'REPLACEMENT_CHARS', message: count(scan.replacementChars, 'character') + ' ' + agree(scan.replacementChars, 'could', 'could') + ' not be decoded.' });
  const decode = source.kind === 'bytes' ? { encoding: plan.encoding, guessed: plan.guessed, issues, replacementChars: scan.replacementChars, bom: plan.bom } : null;
  const dec = userDecode ?? decode;
  if (dec && Array.isArray(dec.issues) && dec.issues.some((i) => i.code === 'ENCODING_MAYBE_SHIFT_JIS') && dec.guessed) return refuse('ENCODING_JAPANESE', 'This file looks like a Japanese settlement report saved as Shift_JIS (Windows-31J). Japanese files are not read automatically, because guessing the encoding would turn SKUs and descriptions into wrong characters. Open the report as downloaded, save it as UTF-8 text without changing anything else, and add it again.');
  if (scan.late) return scan.late; // refusals the reference raises after the encoding check

  const { header, idx, missingContext, missingOptional, unknownColumns, legacyColumnsIgnored, gaps, conv, end, cutLast, blankMid, trailingBlank, counts } = scan;
  const g = (cells, c) => { const i = idx[c]; if (i < 0) return ''; const v = cells[i] ?? ''; return v.length > lim.maxFieldLen ? v.slice(0, lim.maxFieldLen) : v; };
  const needIx = Math.max(idx['amount'], idx['amount-description'], idx['amount-type']) + 1;

  // ---------- pass 2: rows ----------
  const rows = []; const I = mkIntern(); const pcache = new Map();
  // A currency that is three capitals but not an assigned ISO 4217 code is refused here, at the entrance, never passed on to
  // exponentOf: exponentOf defaults an unassigned code to two decimals, so an unknown code would silently read the amount at a
  // scale nobody declared. A refused code leaves the row's currency null, which keeps it out of every total by currency.
  // A BLANK currency is a different case and keeps its old behaviour (sub-precision read at two decimals): the row is already
  // held as unknown currency and enters no total by currency, so no total can be wrong because of it.
  const badCur = { row: 0, summary: 0 }; const curOf = (v, kind) => { const x = String(v ?? '').trim(); if (x === '') return null; if (/^[A-Z]{3}$/.test(x) && isKnownCurrency(x)) return I(x); badCur[kind]++; return null; };
  const stats = { dataLines: Math.max(0, end - 1), summaryRows: 0, blank: 0, badAmount: 0, badDate: 0, badDateTime: 0, dayPrecisionRows: 0, dayFromBadDateTime: 0, ambiguousDate: 0, shortLine: 0, longLine: 0, shiftedLines: [], used: 0, truncated: cutLast, convention: conv, replacementChars: scan.replacementChars,
    oddLineEnd: counts.oddLineEnd, quotedFields: counts.quotedFields, quotedMultiline: counts.quotedMultiline, strayQuote: counts.strayQuote, unterminatedQuote: counts.unterminatedQuote, badCurrencyRows: 0, badCurrencySummaryRows: 0, unknownColumns, legacyColumnsIgnored, missingColumns: missingOptional, encoding: dec?.encoding ?? null, encodingGuessed: !!dec?.guessed, encodingIssueCodes: (dec?.issues ?? []).map((i) => i.code) };
  const candRec = [], candFirst = [], candIx = [], candC = [], candB = [], firstSet = new Set(); const summaries = []; const by = new Map(); const curNonBlank = new Set(); const chUnreadable = { n: 0 };
  let recIx = 0, processed = 0; const p2 = { bytes: 0, chunks: 0 };
  if (cutLast) notes.push('The last line of the file was cut off and was ignored.');
  const minorOf = (v, cur) => Math.round(v * 10 ** exponentOf(cur)); const hashFn = typeof opts.__hash === 'function' ? opts.__hash : hash53; // __hash: test seam to force collisions
  for await (const batch of recordBatches(source, plan, lim, p2, check)) {
    for (const rec of batch) {
      const i = recIx++; if (i === 0 || i >= end) continue;
      processed++;
      const raw = rec.raw; if (raw.trim() === '') { stats.blank++; continue; }
      const cells = rec.cells;
      if (cells.length > header.length) { stats.longLine++; if (stats.shiftedLines.length < 50) stats.shiftedLines.push(rec.line); continue; }
      if (cells.length < needIx) { stats.shortLine++; continue; }
      const amountType = g(cells, 'amount-type').trim(), desc = g(cells, 'amount-description').trim(), amountRaw = g(cells, 'amount').trim();
      if (!amountType && !desc && !amountRaw) { stats.summaryRows++; summaries.push({ line: rec.line, file: fileIx, settlementId: I(g(cells, 'settlement-id')), totalRaw: own(g(cells, 'total-amount')), currency: curOf(g(cells, 'currency'), 'summary'), startDay: parseDate(g(cells, 'settlement-start-date')).day, endDay: parseDate(g(cells, 'settlement-end-date')).day }); continue; }
      const aParts = amountParts(amountRaw, conv); if (aParts === null) { stats.badAmount++; continue; }
      let amount = aParts.value;
      const rowCur = curOf(g(cells, 'currency'), 'row');
      // Sub-precision money (wave 2): exact on the normalized string, at the currency's own minor-unit
      // exponent (KWD 3, JPY 0, default 2), identical to the whole-file reader. Only an amount that LOSES
      // value past the exponent is counted and rounded; the original string stays on the row.
      let subCent = false;
      { const e = exponentOf(rowCur); if (hasExcessPrecision(aParts, e)) { stats.subCentAmounts = (stats.subCentAmounts ?? 0) + 1; const p = 10 ** e; amount = Math.round(amount * p) / p; subCent = true; } }
      const pdt = g(cells, 'posted-date-time'), pd = g(cells, 'posted-date'); const pk = pdt + '\u0001' + pd; let pp = pcache.get(pk); if (pp === undefined) { pp = pickPosted(pdt, pd); if (pcache.size < 50000) pcache.set(pk, pp); }
      if (pp.problem === 'ambiguous') stats.ambiguousDate++;
      else if (pp.problem === 'datetime_unreadable_day_used') { stats.badDateTime++; stats.dayPrecisionRows++; stats.dayFromBadDateTime++; }
      else if (pp.problem === 'datetime_unreadable' || pp.problem === 'date_unreadable') { stats.badDate++; if (pp.problem === 'datetime_unreadable') stats.badDateTime++; }
      else if (pp.precision === 'day') stats.dayPrecisionRows++;
      const qRaw = g(cells, 'quantity-purchased').trim(); const q = /^\d+$/.test(qRaw) ? Number(qRaw) : null; if (qRaw !== '' && q === null) stats.oddQuantity = (stats.oddQuantity ?? 0) + 1;
      const curCell = g(cells, 'currency');
      const row = { file: fileIx, fileName, source: 'settlement', line: rec.line, settlementId: I(g(cells, 'settlement-id')), type: I(g(cells, 'transaction-type').trim()), orderId: own(g(cells, 'order-id').trim()), orderItemCode: own(g(cells, 'order-item-code').trim()), shipmentId: own(g(cells, 'shipment-id').trim()), adjustmentItemId: own(g(cells, 'merchant-adjustment-item-id').trim()), sku: I(g(cells, 'sku').trim()), amountType: I(amountType), desc: I(desc), amount, qty: q && q > 0 && q < 100000 ? q : null, day: pp.day, t: pp.t, datePrecision: pp.precision, currency: rowCur, marketplace: I(g(cells, 'marketplace-name').trim()), ...(subCent ? { subCent: true, amountRaw } : {}) };
      const ch = String(g(cells, 'fulfillment-id') ?? '').trim(); row.channel = null; if (ch !== '') { if (/^[A-Za-z]{2,12}$/.test(ch)) row.channel = I(ch.toUpperCase()); else chUnreadable.n++; }
      if (row.currency === null && String(curCell ?? '').trim() !== '') curNonBlank.add(rows.length);
      // per settlement: raw sum and duplicate lines (same raw record text twice), what the reference builds from recs afterwards
      let b = by.get(row.settlementId); if (!b) by.set(row.settlementId, b = { raw: 0, seen: new Map(), dupIdx: [], dupSum: 0 }); const c = minorOf(amount, rowCur); b.raw += c; const h = hashFn(raw); if (b.seen.has(h)) { b.dupIdx.push(rows.length); b.dupSum += c; const f0 = b.seen.get(h); candRec.push(i); candFirst.push(f0); candIx.push(rows.length); candC.push(c); candB.push(b); firstSet.add(f0); } else b.seen.set(h, i);
      rows.push(row);
      if (rows.length % 20000 === 0 && heapOver(STREAM_LIMITS.guardParseFraction, lim.memoryBytes ?? undefined, lim.heapUsedFn ?? undefined)) throw new Stop(refuse('MEMORY_EXHAUSTED', `The file is too large for the memory this computer has: after ${rows.length} lines the memory in use was already above ${Math.round(STREAM_LIMITS.guardParseFraction * 100)}% of what is available. The file was not used. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`, { memoryLimit: true, runtimeGuard: true, afterLines: rows.length }));
    }
    progress({ stage: 'rows', rows: rows.length, bytes: p2.bytes, bytesTotal: source.byteLength });
  }
  if (p2.digest && digestKey(p2.digest) !== scan.digest) return refuse('SOURCE_CHANGED', 'The file gave different content on the second read than on the first, so it was not used. Nothing was checked. Add the file again.');
  if (recIx < end) return refuse('SOURCE_CHANGED', 'The file gave a different number of lines on the second read than on the first, so it was not used. Nothing was checked. Add the file again.');
  // F1 (C1 red team): the hash only NARROWS the rows that might repeat. Re-read the source once; per group (first record of a hash) keep only the DISTINCT raw texts, and decide each candidate on the exact text, as the reference does.
  // Memory: five int arrays per candidate and one string per distinct text, never one string per duplicate (F7: a file of identical lines must not double the parse peak).
  if (candRec.length) {
    const verdict = new Uint8Array(candRec.length); const groups = new Map(); const p3 = { bytes: 0, chunks: 0 }; let k = 0, ci = 0;
    for await (const batch of recordBatches(source, plan, lim, p3, check)) for (const rec of batch) {
      const i = k++; if (firstSet.has(i)) groups.set(i, new Set([rec.raw]));
      if (ci < candRec.length && candRec[ci] === i) { const g = groups.get(candFirst[ci]); if (g.has(rec.raw)) verdict[ci] = 1; else g.add(rec.raw); ci++; }
    }
    if (k !== recIx || ci !== candRec.length) return refuse('SOURCE_CHANGED', 'The file gave a different number of lines on the third read than on the first, so it was not used. Nothing was checked. Add the file again.');
    for (const b of new Set(candB)) { b.dupIdx = []; b.dupSum = 0; }
    for (let j2 = 0; j2 < candRec.length; j2++) if (verdict[j2]) { const b = candB[j2]; b.dupIdx.push(candIx[j2]); b.dupSum += candC[j2]; }
  }
  { const c2 = p2.counts; if (!c2 || ['oddLineEnd', 'quotedFields', 'quotedMultiline', 'strayQuote', 'unterminatedQuote', 'records'].some((k) => c2[k] !== counts[k])) return refuse('SOURCE_CHANGED', 'The two reads of the file disagreed, so it was not used. Nothing was checked. Add the file again.'); }
  stats.badCurrencyRows = badCur.row; stats.badCurrencySummaryRows = badCur.summary;
  const keptBeforeCollapse = rows.length;
  // period check (W2). Same code as the reference; the channel was read per record above.
  { const per = new Map(); const bad = new Set();
    for (const sm of summaries) { const a = { day: sm.startDay }, bb = { day: sm.endDay }; if (!a.day || !bb.day || a.day > bb.day) { bad.add(sm.settlementId); continue; } const q = per.get(sm.settlementId); if (q && (q.start !== a.day || q.end !== bb.day)) bad.add(sm.settlementId); else per.set(sm.settlementId, { start: a.day, end: bb.day }); }
    const lims = new Map(); stats.periodUnreadableSettlements = bad.size; stats.channelUnreadableRows = chUnreadable.n; stats.rowsOutsidePeriod = 0;
    const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    for (const r of rows) { const q = per.get(r.settlementId); let lm; if (q && !bad.has(r.settlementId) && r.day) { lm = lims.get(r.settlementId); if (!lm) lims.set(r.settlementId, lm = { lo: shift(q.start, -1), hi: shift(q.end, 1) }); } if (lm && (r.day < lm.lo || r.day > lm.hi)) { r.outsidePeriod = true; stats.rowsOutsidePeriod++; } } }
  // currency carry (W1)
  { const codes = new Map(); const add1 = (id, c) => { if (!c) return; let t = codes.get(id); if (!t) codes.set(id, t = new Set()); t.add(c); };
    for (const r of rows) add1(r.settlementId, r.currency); for (const sm of summaries) add1(sm.settlementId, sm.currency);
    stats.currencyCarriedRows = 0; stats.currencyCarryConflictRows = 0; stats.currencyCarryNoSourceRows = 0;
    rows.forEach((r, ix) => { if (r.currency) return; if (curNonBlank.has(ix)) return; const t = codes.get(r.settlementId);
      if (!t) stats.currencyCarryNoSourceRows++; else if (t.size === 1) { r.currency = [...t][0]; r.currencyAssumed = true; stats.currencyCarriedRows++; } else stats.currencyCarryConflictRows++; }); }
  stats.rowsNotRead = stats.longLine + stats.shortLine + stats.badAmount; stats.rowsWithoutDate = stats.badDate + stats.ambiguousDate;
  { let n = 0, tx = 0; const seen = new Map(); const parts = new Map(); const txSeen = new Map(); for (const r of rows) { if (!classifyPairDetailed(r.amountType, r.desc).known) { n++; const k = r.amountType + ' | ' + r.desc; seen.set(k, (seen.get(k) ?? 0) + 1); parts.set(k, [r.amountType, r.desc]); } if (r.type && !isKnownTransactionType(r.type)) { tx++; txSeen.set(r.type, (txSeen.get(r.type) ?? 0) + 1); } }
    stats.unknownValueRows = n; stats.unknownPairs = [...seen].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([pair, count]) => ({ pair, amountType: parts.get(pair)[0], desc: parts.get(pair)[1], count })); stats.unknownPairKinds = seen.size; stats.unknownTransactionTypeRows = tx; stats.unknownTransactionTypeKinds = txSeen.size; stats.unknownTransactionTypes = [...txSeen].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([value, count]) => ({ value, count })); }
  if (stats.longLine) notes.push(`${count(stats.longLine, 'line')} had more columns than the header (a tab inside a field or a damaged line). ${agree(stats.longLine, 'It was', 'They were')} NOT read, because every column after the extra one would be shifted. First lines: ${stats.shiftedLines.slice(0, 10).join(', ')}.`);
  if (stats.badDateTime) notes.push(`${count(stats.badDateTime, 'row')} had a posted-date-time that could not be read. ${stats.dayPrecisionRows ? 'The posted-date (day only) was used for ' + stats.dayPrecisionRows + ' of them, so their time of day is unknown.' : ''}`.trim());
  if (stats.unterminatedQuote || stats.strayQuote) notes.push(`${count(stats.unterminatedQuote + stats.strayQuote, 'field')} contained a quote mark that did not close properly. ${agree(stats.unterminatedQuote + stats.strayQuote, 'It was', 'They were')} read as plain text.`);
  if (stats.oddLineEnd) notes.push(`${count(stats.oddLineEnd, 'line end')} had more than one carriage return before the line feed (CR CR LF). Each was read as ONE line end, so line numbers match the lines a spreadsheet shows.`);
  if (stats.quotedMultiline) notes.push(`${count(stats.quotedMultiline, 'record')} ${agree(stats.quotedMultiline, 'contains', 'contain')} a line break inside a quoted field. Line numbers are the physical line where each record starts.`);
  if (stats.encodingIssueCodes.includes('UTF16_NO_BOM')) notes.push('The file has no byte order mark. It was detected as ' + stats.encoding + ' and decoded that way; the encoding was detected, not declared by the file.');
  if (stats.encodingGuessed) notes.push(`The text encoding was guessed (${stats.encoding}). SKUs with non-ASCII characters are not trusted for matching.`);
  if (unknownColumns.length) notes.push(count(unknownColumns.length, 'column') + ' not in the known list ' + agree(unknownColumns.length, 'was', 'were') + ' ignored: ' + shownList(unknownColumns, 'column', 10) + (unknownColumns.length > 10 ? ', and more' : '') + '. A name with spaces or unusual characters is shown by position only; the names are in your own file.');
  // reconcile
  const sumById = new Map(); for (const sm of summaries) { const arr = sumById.get(sm.settlementId) ?? []; arr.push(sm); sumById.set(sm.settlementId, arr); }
  const curById = new Map(); for (const r of rows) if (r.currency) { let s = curById.get(r.settlementId); if (!s) curById.set(r.settlementId, s = new Set()); s.add(r.currency); }
  const reconcile = []; const drop = new Set(); stats.collapsedDuplicates = 0;
  for (const [id, arr] of sumById) {
    const b = by.get(id) ?? { raw: 0, dupIdx: [], dupSum: 0 }; const totals = arr.map((x) => parseAmount(x.totalRaw, conv));
    if (totals.some((t) => t === null)) { reconcile.push({ settlementId: id, status: 'unreadable_total', line: arr[0].line }); continue; }
    if (new Set(totals.map((t) => minorOf(t, arr[0].currency))).size > 1) { reconcile.push({ settlementId: id, status: 'mismatch', reason: 'the file gives more than one different total for this settlement', line: arr[0].line }); continue; }
    if (arr.some((x) => x.startDay && x.endDay && x.endDay < x.startDay)) { reconcile.push({ settlementId: id, status: 'mismatch', reason: 'the period ends before it starts, so the lines cannot be placed in a period', line: arr[0].line }); continue; }
    { const sc = arr[0].currency; if (sc) { const cs = curById.get(id); if (cs && [...cs].some((c) => c !== sc)) { reconcile.push({ settlementId: id, status: 'mismatch', reason: `the summary row gives the currency ${sc} but the lines of this settlement are in another currency, so the total cannot be checked`, line: arr[0].line }); continue; } } }
    const exp = minorOf(totals[0], arr[0].currency); const div = 10 ** exponentOf(arr[0].currency);
    if (Math.abs(b.raw - exp) <= 1) reconcile.push({ settlementId: id, status: 'ok', expected: exp / div, actual: b.raw / div, line: arr[0].line });
    else if (b.dupIdx.length && Math.abs(b.raw - b.dupSum - exp) <= 1) { for (const ix of b.dupIdx) drop.add(ix); stats.collapsedDuplicates += b.dupIdx.length; reconcile.push({ settlementId: id, status: 'ok_after_duplicate_collapse', expected: exp / div, actual: (b.raw - b.dupSum) / div, collapsed: b.dupIdx.length, line: arr[0].line }); }
    else reconcile.push({ settlementId: id, status: 'mismatch', expected: exp / div, actual: b.raw / div, diff: (b.raw - exp) / div, line: arr[0].line });
  }
  for (const id of by.keys()) if (!sumById.has(id)) reconcile.push({ settlementId: id, status: 'no_summary' });
  if (drop.size) { const kept = rows.filter((_, ix) => !drop.has(ix)); rows.length = 0; for (const k of kept) rows.push(k); }
  stats.used = rows.length;
  if (!rows.length) return refuse('NO_ROWS', 'The file has a header but no readable fee or price lines.');
  // ---------- row accounting: every record is in exactly one bucket ----------
  const accounting = { records: counts.records, header: 1, blank: stats.blank, trailingBlank: trailingBlank, cutLast: cutLast ? 1 : 0, summaryRows: stats.summaryRows, longLine: stats.longLine, shortLine: stats.shortLine, badAmount: stats.badAmount, rowsRead: keptBeforeCollapse, collapsedDuplicates: stats.collapsedDuplicates, rowsUsed: rows.length, processedInRowPass: processed, passes: 2, bytes: source.byteLength, chunks: p2.chunks };
  const sum = accounting.header + accounting.blank + accounting.trailingBlank + accounting.cutLast + accounting.summaryRows + accounting.longLine + accounting.shortLine + accounting.badAmount + accounting.rowsRead;
  if (sum !== accounting.records || accounting.rowsUsed !== accounting.rowsRead - accounting.collapsedDuplicates || processed !== end - 1) return refuse('ROW_ACCOUNTING_MISMATCH', 'The number of lines read does not add up to the number of lines in the file, so the result was not used. Nothing was checked.', { accounting });
  return { ok: true, rows, stats, summaries, reconcile, notes, missingOptional, gaps, convention: conv, streaming: { accounting, decode, textBytes: scan.textBytes, digest: scan.digest } };
}

async function scanPass(source, plan, lim, check, progress, headBytes) {
  const st = { bytes: 0, chunks: 0, counts: null }; const head = []; let headLen = 0; let headDone = false; let replacementChars = 0; let mojHead = ''; let mojibake = false;
  let recIx = 0, capped = false; const maxRec = lim.maxRows + 2;
  let header = null, idx = null, pendingRefusal = null, late = null, tooLarge = false, nulRef = null, gateRef = null, trailingBlankIx = -1, deferredRefusal = null;
  let needIxScan = 0, hasTotal = false;
  // convention accumulator: the same counts and examples as analyzeConvention, fed value by value in file order
  const A = { decisiveComma: 0, decisiveDot: 0, ambiguous: 0, invalid: 0, commaExample: '', dotExample: '', ambiguousExamples: [], invalidExamples: [], n: 0 };
  const display = (v, n) => { const s = String(v).trim(); return /^[0-9.,+-]+$/.test(s) && s.length <= 64 ? s : `amount ${n}`; };
  const feed = (v) => { A.n++; const c = classifyAmountShape(v);
    if (c === 'comma') { A.decisiveComma++; if (!A.commaExample) A.commaExample = display(v, A.n); }
    else if (c === 'dot') { A.decisiveDot++; if (!A.dotExample) A.dotExample = display(v, A.n); }
    else if (c === 'ambiguous') { A.ambiguous++; const d = display(v, A.n); if (A.ambiguousExamples.length < 3 && !A.ambiguousExamples.includes(d)) A.ambiguousExamples.push(d); }
    else if (c === 'invalid') { A.invalid++; const d = display(v, A.n); if (A.invalidExamples.length < 3 && !A.invalidExamples.includes(d)) A.invalidExamples.push(d); } };
  const shapeOk = (cells) => !(cells.length > header.length || cells.length < needIxScan);
  const flush = (p) => { if (!p.ok) return; if (p.a) feed(p.a); if (hasTotal && p.t) feed(p.t); };
  let pend = null; let blanksPending = 0, blankMid = 0, nonBlank = 0;
  const headCheck = (text) => {
    if (text.length === 0) return refuse('EMPTY', 'The file is empty.');
    if (text.slice(0, 4000).includes('\u0000')) return refuse('ENCODING', 'The file looks like it was saved in a different text encoding (it contains null characters). Open the file you downloaded from Amazon without re-saving it, or save it as UTF-8 text.');
    return null;
  };
  const gate = async (text) => { // checks that need the first line (the empty and null-character checks are done by the caller, see nulRef)
    // the Japanese check needs the whole decode result, so it runs after pass 1 (it was refused after these checks in the reference; the order only matters for a file that is both)
    const h = text.slice(0, 2000).trimStart();
    if (h.startsWith('<?xml') || h.startsWith('<')) return refuse('OLD_FORMAT_XML', 'This looks like the old XML settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.');
    const firstLine = text.slice(0, Math.max(0, text.search(/\r\n|\n|\r/)) || 4000); const tabs = (firstLine.match(/\t/g) || []).length;
    if (tabs < 2) { const commas = (firstLine.match(/,/g) || []).length, semis = (firstLine.match(/;/g) || []).length; if (commas >= 2 || semis >= 2) return refuse('NOT_TSV', 'The first line is separated by ' + (commas >= semis ? 'commas' : 'semicolons') + ', not tabs. Use the original tab-delimited Flat File V2 settlement report as downloaded. A file re-saved from a spreadsheet is not read, because splitting it would shift columns.'); }
    return null;
  };
  const rs = createRecordStream({ delimiter: '\t' });
  const onRecords = (recs) => {
    for (const rec of recs) {
      const i = recIx++;
      if (i >= maxRec) { capped = true; return; }
      if (i === 0) {
        header = rec.cells.map((h) => h.trim().toLowerCase());
        if (header.length < 3) { pendingRefusal = refuse('NOT_TSV', 'The first line has ' + (header.length <= 1 ? 'a single column' : header.length + ' columns') + ' separated by tabs. A Flat File V2 settlement report has 24 named columns on its first line. Check that the column names are on the first line, then download the report from Seller Central and add it without opening it in a spreadsheet.'); continue; }
        const legacy = V1_MARKERS.filter((m) => header.includes(m));
        if (legacy.length && !NEEDED.every((c) => header.includes(c))) { pendingRefusal = refuse('OLD_FORMAT_V1', 'This looks like the old flat-file settlement report (it has separate price and fee columns). Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.'); continue; }
        const dupCols = header.filter((h, k) => h && header.indexOf(h) !== k);
        if (dupCols.some((h) => SETTLEMENT_COLUMNS.includes(h))) { pendingRefusal = refuse('DUPLICATE_COLUMN', 'The header repeats the column "' + shown(dupCols.find((h) => SETTLEMENT_COLUMNS.includes(h)), 1, 'column') + '", so it is not clear which one holds the data. The file is not read.', { missing: [] }); continue; }
        // A blank label between two named columns means the header was edited; a blank label at the end is a trailing tab in a real export.
        const blankAt = header.findIndex((h) => h === '');
        const where = blankAt === 0 ? 'at the start of the header row' : 'between two named columns';
        if (blankAt >= 0 && header.slice(blankAt).some((h) => h !== '')) { pendingRefusal = refuse('BLANK_HEADER', 'The header has an empty column label in column ' + (blankAt + 1) + ', ' + where + ', so it is not clear what that column holds. The file is not read. Use the settlement report as downloaded, with all 24 columns named.', { missing: NEEDED.filter((c) => !header.includes(c)) }); continue; }
        // A trailing blank label is a trailing tab only while nothing sits under it; a value under an unnamed column holds the file (C1 D1).
        trailingBlankIx = blankAt;
        idx = Object.fromEntries(SETTLEMENT_COLUMNS.map((c) => [c, header.indexOf(c)]));
        const missingNeeded = NEEDED.filter((c) => idx[c] < 0);
        if (missingNeeded.length) { (trailingBlankIx >= 0 ? (deferredRefusal = refuse('MISSING_COLUMNS', 'Missing required columns: ' + missingNeeded.join(', ') + '. This does not look like a Flat File V2 settlement report.', { missing: missingNeeded })) : (pendingRefusal = refuse('MISSING_COLUMNS', 'Missing required columns: ' + missingNeeded.join(', ') + '. This does not look like a Flat File V2 settlement report.', { missing: missingNeeded }))); continue; }
        const mc = CONTEXT_COLUMNS.filter((c) => idx[c] < 0);
        if (mc.length && !lim.allowMissingContext) { const r0 = refuse('MISSING_CONTEXT_COLUMNS', 'The settlement file has no ' + mc.join(' and no ') + ' column. Without ' + (mc.includes('transaction-type') ? 'transaction-type, refunds cannot be told apart from orders' : 'order-id, lines cannot be grouped by order') + ', so the amounts cannot be checked reliably. The file was not read. Use the settlement report as downloaded, with all 24 columns.', { missing: mc }); if (trailingBlankIx >= 0) deferredRefusal = r0; else pendingRefusal = r0; continue; }
        needIxScan = Math.max(idx['amount'], idx['amount-description'], idx['amount-type']) + 1; hasTotal = idx['total-amount'] >= 0;
        continue;
      }
      if (pendingRefusal) continue;
      if (trailingBlankIx >= 0 && String(rec.cells[trailingBlankIx] ?? '').trim() !== '') { pendingRefusal = refuse('BLANK_HEADER', 'The header has an empty column label in column ' + (trailingBlankIx + 1) + ', at the end of the header row, and that column holds a value on some lines, so it is not clear what those values are. The file is not read. Use the settlement report as downloaded, with all 24 columns named.', {}); continue; }
      if (rec.raw.trim() === '') { blanksPending++; continue; }
      if (pend) { flush(pend); blankMid += blanksPending; }
      else blankMid += blanksPending; // blank records before the first non-blank record are inside the data range too
      blanksPending = 0; nonBlank++;
      const c = rec.cells; pend = { ok: shapeOk(c), len: c.length, a: shapeOk(c) ? own(c[idx['amount']] ?? '') : '', t: shapeOk(c) && hasTotal ? own(c[idx['total-amount']] ?? '') : '' };
    }
  };
    const queue = []; let gated = false;
  for await (const piece of textPieces(source, plan, st)) {
    check();
    st.textBytes = (st.textBytes ?? 0) + utf8Bytes(piece);
    if (st.textBytes > lim.maxBytes) tooLarge = true; // D1: the unit is decoded UTF-8 bytes. Keep counting to the end so the message gives the whole size, as the reference does; nothing else is done for this file.
    if (tooLarge) continue;
    for (let k = 0; k < piece.length; k++) { if (piece.charCodeAt(k) === 0xfffd) replacementChars++; }
    if (mojHead.length < 200000) mojHead += piece.slice(0, 200000 - mojHead.length);
    if (!gated) {
      head.push(piece); headLen += piece.length; const joined = head.length === 1 ? head[0] : head.join(''); head.length = 0; head.push(joined);
      if (!(headLen >= 4000 && /[\r\n]/.test(joined)) && headLen < 2e6) continue;
      gated = true; nulRef = headCheck(joined); const refusal = nulRef ? null : await gate(joined); if (nulRef || refusal) { if (refusal) gateRef = refusal; head.length = 0; continue; }
      onRecords(rs.push(joined)); head.length = 0;
    } else if (!nulRef && !gateRef) { onRecords(rs.push(piece)); }
    if (capped) break;
    progress({ stage: 'scan', bytes: st.bytes, bytesTotal: source.byteLength });
  }
  if (!gated && !capped && !tooLarge) { const joined = head.join(''); nulRef = headCheck(joined); const refusal = nulRef ? null : await gate(joined); if (refusal) gateRef = refusal; gated = true; if (!nulRef && !gateRef) onRecords(rs.push(joined)); }
  if (headBytes && source.kind === 'bytes') { const seen = new Uint8Array(st.headSeen); let o = 0; for (const q of st.headParts) { seen.set(q, o); o += q.length; } const m = Math.min(seen.length, headBytes.length); if (m < headBytes.length && !capped) throw new Stop(refuse('SOURCE_CHANGED', 'The file was shorter on the second read than on the first, so it was not used. Nothing was checked. Add the file again.')); if (seen.subarray(0, m).some((v, k) => v !== headBytes[k])) throw new Stop(refuse('SOURCE_CHANGED', 'The start of the file was different on the first read than on the second, so it was not used. Nothing was checked. Add the file again.')); }
  if (tooLarge) return { refusal: refuse('TOO_LARGE', `This file is ${(st.textBytes / 1e6).toFixed(1)} MB. The limit is ${lim.maxBytes / 1e6} MB. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`) };
  if (nulRef) return { refusal: nulRef };
  if (!capped && !gateRef) onRecords(rs.finish());
  if (!capped && !gateRef) st.counts = rs.counts;
  mojibake = /Ã[\u0080-\u00bf]|â€[\u0080-\u00bf™œ“]/.test(mojHead);
  if (gateRef) return { late: gateRef, mojibake, replacementChars }; // refusals the reference raises after the Japanese-encoding check (XML, not TSV): decided at the end so the order is the same
  if (capped) return { refusal: refuse('TOO_MANY_ROWS', `The file has more than ${lim.maxRows} data lines (a summary line counts as one). The supported maximum is ${lim.maxRows} per file. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`) };
  if (pendingRefusal) return { refusal: pendingRefusal };
  // A header-only refusal is held until the rows are read, so a value under an unnamed trailing column is reported as the blank header it is.
  if (deferredRefusal) return { refusal: deferredRefusal };
  if (!header) return { refusal: refuse('EMPTY', 'The file is empty.') };
  const missingContext = CONTEXT_COLUMNS.filter((c) => idx[c] < 0);
  const gaps = missingContext.map((c) => ({ code: 'MISSING_COLUMN_' + c.toUpperCase().replace(/-/g, '_'), column: c, effect: c === 'transaction-type' ? 'refunds_not_distinguishable' : 'orders_not_groupable', severity: 'needs_review' }));
  const missingOptional = SETTLEMENT_COLUMNS.filter((c) => idx[c] < 0);
  const unknownColumns = header.filter((h) => h && !SETTLEMENT_COLUMNS.includes(h));
  const legacyColumnsIgnored = V1_MARKERS.filter((m) => header.includes(m));
  const end0 = 1 + nonBlank + blankMid; const trailingBlank = blanksPending;
  const dataLines = end0 - 1;
  if (dataLines > lim.maxRows) return { refusal: refuse('TOO_MANY_ROWS', `The file has ${dataLines} data lines (a summary line counts as one). The supported maximum is ${lim.maxRows} per file. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`, { dataLines, maxRows: lim.maxRows }) };
  { const budget = typeof lim.heapBudget === 'number' ? lim.heapBudget : Infinity; const need = estimateHeapBytes(dataLines, st.textBytes ?? 0); // standalone parse has no budget; runAuditStream / ingestStreams pass one
    if (need > budget) return { refusal: refuse('TOO_MANY_ROWS', `The file has ${dataLines} data lines (a summary line counts as one) and ${((st.textBytes ?? 0) / 1e6).toFixed(1)} MB of text. A full check needs about ${Math.ceil(need / 1e6)} MB of memory and this computer can give about ${Math.max(0, Math.floor(budget / 1e6))} MB, so the file was not read. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.`, { memoryLimit: true, dataLines, estimateMb: Math.ceil(need / 1e6), budgetMb: Math.max(0, Math.floor(budget / 1e6)) }) }; }
  let end = end0; let cutLast = false;
  if (pend) { if (end > 1 && pend.len < header.length - 1 && pend.len > 0) { cutLast = true; end--; } else flush(pend); }
  const status = A.decisiveComma > 0 && A.decisiveDot > 0 ? 'mixed' : (A.decisiveComma === 0 && A.decisiveDot === 0 && A.ambiguous > 0 ? 'ambiguous' : 'consistent');
  const analysis = { status, convention: A.decisiveComma > 0 ? 'comma' : 'dot', ...A };
  const convRefusal = conventionRefusal(analysis, 'settlement report'); if (convRefusal) return { refusal: convRefusal };
  return { digest: digestKey(st.digest), textBytes: st.textBytes, header, idx, missingContext, missingOptional, unknownColumns, legacyColumnsIgnored, gaps, conv: analysis.convention, end, cutLast, blankMid, trailingBlank, counts: st.counts, replacementChars, mojibake, late };
}
