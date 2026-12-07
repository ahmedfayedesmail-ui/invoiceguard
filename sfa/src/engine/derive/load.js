// derive/load: parse each settlement text, reconcile against its own summary rows, collect rows (file index added).
import { parseSettlement, describeSettlement } from '../../ingest/index.js';
import { plainToken, pl, vb } from '../shared.js';
// Text written by the ingest layer is printed through this: a value quoted from the seller's file (a column name, an encoding label) is shown only when it is a
// plain token, a list of ignored column names the same, and a "(s)" plural is written out from the number in front of it.
export function ingestText(v) {
  let t = String(v ?? '');
  t = t.replace(/Columns not in the known list were ignored: ([^]*?)\.$/, (m, list) => `Columns not in the known list were ignored: ${list.split(', ').map((c, i) => plainToken(c, `column ${i + 1}`)).join(', ')}.`);
  t = t.replace(/"([^"]*)"/g, (m, inner) => `"${plainToken(inner, 'a value from your file')}"`);
  t = t.replace(/(\d+) ((?:\w+ ){0,2}\w+)\(s\)/g, (m, n, w) => `${n} ${Number(n) === 1 ? w : w + 's'}`);
  return t;
}

export const AGGREGATE_MAX_BYTES = 60e6;
/** UTF-8 size of a string in bytes (the unit the page counts), without allocating a copy. Lone surrogates count 3 like TextEncoder's replacement. */
export function utf8Bytes(t) { const s = String(t ?? ''); let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; } else n += 3; } return n; }
const cents = (n) => Math.round(n * 100);
// A line can be matched across files when it has an order id, or (reversals and shipment-level fee lines) a SKU and a day. Without an order id the key is weaker, so such a line is never dropped, only counted and held.
export const hasIdentity = (x) => Boolean(x.orderId || (x.sku && x.day));
export const sig = (x) => [x.orderId, x.orderItemCode, x.sku, x.type, x.amountType, x.desc, cents(x.amount), x.day].join('|');

/** A settlement can be split across files (same settlement id). Reconcile per settlement id over ALL files, and flag files that repeat each other's rows. */
function crossFile(parsed) {
  const effective = parsed.map((r) => (r.ok ? r.reconcile.map((e) => ({ ...e })) : null));
  const byId = new Map(); // settlement id -> [{ fi, rec, sum }]
  parsed.forEach((r, fi) => {
    if (!r.ok) return;
    const sums = new Map(); for (const x of r.rows) sums.set(x.settlementId, (sums.get(x.settlementId) ?? 0) + cents(x.amount));
    for (const rec of effective[fi]) { if (!byId.has(rec.settlementId)) byId.set(rec.settlementId, []); byId.get(rec.settlementId).push({ fi, rec, sum: sums.get(rec.settlementId) ?? 0 }); }
  });
  for (const [id, parts] of byId) {
    if (parts.length < 2) continue;
    const exp = parts.find((q) => q.rec.expected != null)?.rec.expected;
    const total = parts.reduce((a, q) => a + q.sum, 0);
    const ok = exp != null && Math.abs(total - cents(exp)) <= 1;
    const where = parts.map((q) => q.fi + 1).join(' and ');
    for (const q of parts) {
      for (const k of Object.keys(q.rec)) delete q.rec[k];
      Object.assign(q.rec, ok ? { settlementId: id, status: 'ok', expected: exp, actual: total / 100, splitAcrossFiles: where }
        : exp != null ? { settlementId: id, status: 'mismatch', expected: exp, actual: total / 100, diff: (total - cents(exp)) / 100, splitAcrossFiles: where }
          : { settlementId: id, status: 'no_summary', splitAcrossFiles: where });
    }
  }
  // Files that repeat each other's order lines (same lines, same or another settlement id) are a duplicate upload, not a split.
  const sets = parsed.map((r) => (r.ok ? new Set(r.rows.filter(hasIdentity).map(sig)) : new Set()));
  const overlap = [];
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
    const small = sets[i].size <= sets[j].size ? sets[i] : sets[j], big = small === sets[i] ? sets[j] : sets[i];
    if (small.size < 3) continue;
    let hit = 0; for (const k of small) if (big.has(k)) hit++;
    if (hit / small.size >= 0.5) overlap.push({ files: [i, j], shared: hit, of: small.size, orderless: [...small].some((k) => big.has(k) && k.startsWith('|')) });
  }
  return { effective, overlap };
}

export function loadFiles(c) {
  const { p, input, health } = c;
  const badFiles = []; const unverifiedFiles = []; // P2-4: files whose completeness could not be checked
  // Each input is the file text, or { name?, text, decode? } where decode is what decodeBytes returned. The name is never read: no engine string can carry an upload name.
  const rawInputs = Array.isArray(input.settlements) ? input.settlements : input.settlement ? [input.settlement] : [];
  const files = rawInputs.map((x) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? x.text : x));
  const decodes = rawInputs.map((x) => (x !== null && typeof x === 'object' && !Array.isArray(x) && x.decode && typeof x.decode === 'object' ? x.decode : null));
  const all = []; // rows with file index
  const seenBefore = new Map(), usedFromBefore = new Map(), dropped = {}, orderlessRepeat = new Map(); let skuLessRepeat = 0;
  // One limit for a seller, counted in UTF-8 bytes like the page: the summed size of all files is capped like a single file (60 MB is about 330k rows and about 440 MB of heap), with the same refusal.
  if (files.reduce((n, t) => n + utf8Bytes(t), 0) > AGGREGATE_MAX_BYTES || files.some((t) => utf8Bytes(t) > AGGREGATE_MAX_BYTES)) { health.rejected.push({ file: null, error: 'TOO_LARGE', message: `${files.length > 1 ? 'Your files add up' : 'This file is'} ${(files.reduce((n, t) => n + utf8Bytes(t), 0) / 1e6).toFixed(1)} MB. The limit is ${AGGREGATE_MAX_BYTES / 1e6} MB. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.` }); return { files: [], all, badFiles, unverifiedFiles, overlap: [] }; }
  const parsed = files.map((text, fi) => parseSettlement(text, { maxRows: p.maxRows, ...(decodes[fi] ? { decode: decodes[fi] } : {}) }));
  const { effective, overlap } = crossFile(parsed);
  files.forEach((text, fi) => {
    const r = parsed[fi];
    if (!r.ok) { health.rejected.push({ file: fi, error: r.error, message: ingestText(r.message) }); const t = `file ${fi + 1} was not read, so it is in none of the figures in this report. ${ingestText(r.message)}`.trim(); health.dataQuality.push(t); health.blindSpots.push(t); return; }
    health.files.push({ file: fi, rows: r.stats.used, summaryRows: r.stats.summaryRows, skipped: { badAmount: r.stats.badAmount, badDate: r.stats.badDate, ambiguousDate: r.stats.ambiguousDate, shortLine: r.stats.shortLine, longLine: r.stats.longLine }, convention: r.convention, truncated: r.stats.truncated, settlementIds: [...new Set(r.rows.map((x) => x.settlementId))] });
    for (const n of r.notes) health.notes.push(`file ${fi + 1}: ${ingestText(n)}`);
    { const d = decodes[fi]; const enc = { file: fi, encoding: d?.encoding ?? null, guessed: d ? !!d.guessed : null, bom: d ? !!d.bom : null, issues: d && Array.isArray(d.issues) ? d.issues.map((i) => ({ code: String(i.code), message: ingestText(i.message) })) : [] };
      (health.encodings ??= []).push(enc);
      for (const i of enc.issues) health.dataQuality.push(`file ${fi + 1}: ${i.message}`.trim());
      if (d && enc.encoding && !/^utf-?8$/i.test(enc.encoding)) health.dataQuality.push(`file ${fi + 1} was read as ${enc.encoding}${enc.guessed ? ' (detected from the bytes, not stated by the file)' : ''}.`);
      (health.ingest ??= []).push({ file: fi, items: describeSettlement(r).map((it) => (it && typeof it.text === 'string' ? { ...it, text: ingestText(it.text) } : it)) }); }
    { const st = r.stats, hf = health.files[health.files.length - 1]; hf.reconcile = effective[fi] ?? r.reconcile; hf.collapsedDuplicates = st.collapsedDuplicates; const dq = health.dataQuality; const F = `file ${fi + 1}`;
      const sk = st.badAmount + st.badDate + st.ambiguousDate + st.shortLine;
      if (sk) dq.push(`${F}: ${sk} of ${pl(st.dataLines - st.blank - st.summaryRows, 'data line', 'data lines')} could not be fully read (unreadable amount: ${st.badAmount}, unreadable date: ${st.badDate}, ambiguous day/month date: ${st.ambiguousDate}, line too short: ${st.shortLine}). Unreadable amounts are left out of every check, so money figures may be understated.`);
      if (st.replacementChars) dq.push(`${F}: ${pl(st.replacementChars, 'character', 'characters')} could not be decoded (the file may not be UTF-8 text). Text such as SKUs or descriptions may be wrong, so matches can be missed.`);
      if (st.truncated) dq.push(`${F}: the file looks cut off or too large. Only the part that was read is checked.`);
      const rec = effective[fi] ?? r.reconcile; const bad = rec.filter((x) => x.status === 'mismatch');
      if (bad.length) { badFiles.push(fi); dq.push(`${F}: ${pl(bad.length, 'settlement', 'settlements')} ${vb(bad.length, 'does', 'do')} NOT add up to the total written in the file itself (${bad.slice(0, 5).map((x, i) => `${plainToken(x.settlementId, 'settlement ' + (i + 1))}: lines add to ${x.actual ?? '?'}, file says ${x.expected ?? '?'}`).join('; ')}). The file may be cut off, missing rows, changed, or partly unreadable. Findings from this file are marked not reliable and are left out of the totals.`); }
      const col = rec.filter((x) => x.status === 'ok_after_duplicate_collapse'); if (col.length) dq.push(`${F}: ${pl(st.collapsedDuplicates, 'exact duplicate line', 'exact duplicate lines')} ${vb(st.collapsedDuplicates, 'was', 'were')} removed because the settlement only adds up to its stated total without them.`);
      const ns = rec.filter((x) => x.status === 'no_summary' || x.status === 'unreadable_total'); if (ns.length) dq.push(`${F}: ${pl(ns.length, 'settlement', 'settlements')} ${vb(ns.length, 'has', 'have')} no readable summary total, so completeness could not be checked.`);
      const covered = rec.length > 0 && rec.every((x) => x.splitAcrossFiles && x.status === 'ok'); // summary row lives in another file of the same settlement
      if (ns.length || (!r.summaries.length && !covered)) unverifiedFiles.push(fi);
      if (!r.summaries.length && !ns.length && !covered) dq.push(`${F}: no settlement summary row found, so completeness could not be checked.`); }
    if (r.missingOptional.includes('quantity-purchased')) health.blindSpots.push(`file ${fi + 1}: no quantity-purchased column, per-unit fees cannot be computed`);
    // F12c: partly overlapping files (under the 50% refusal) count each repeated order line once. The key is order identity
    // (order id, item code, sku, type, amount type, description, date and the line's own amount), never an amount or sku+date alone,
    // so two different orders with equal amounts stay separate (F12d). Rows with no order id are never merged.
    const mine = new Map();
    for (const x of r.rows) {
      x.file = fi;
      if (!x.orderId && (hasIdentity(x) || x.day)) { const k = sig(x); mine.set(k, (mine.get(k) ?? 0) + 1); if ((seenBefore.get(k) ?? 0) > 0) { if (x.sku) orderlessRepeat.set(x.sku, (orderlessRepeat.get(x.sku) ?? 0) + 1); else skuLessRepeat++; x.repeatedElsewhere = true; } }
      if (x.orderId) { const k = sig(x); const have = (seenBefore.get(k) ?? 0) - (usedFromBefore.get(k) ?? 0); mine.set(k, (mine.get(k) ?? 0) + 1); if (have > 0) { usedFromBefore.set(k, (usedFromBefore.get(k) ?? 0) + 1); dropped[fi] = (dropped[fi] ?? 0) + 1; continue; } }
      all.push(x);
    }
    for (const [k, n] of mine) seenBefore.set(k, (seenBefore.get(k) ?? 0) + n);
    usedFromBefore.clear();
  });
  { const nDup = Object.values(dropped).reduce((s, n) => s + (n || 0), 0); if (nDup) health.dataQuality.push(`${pl(nDup, 'order line', 'order lines')} also ${vb(nDup, 'appears', 'appear')} in another file you uploaded (same order, item, description, date and amount) and ${vb(nDup, 'was', 'were')} counted once.`); }
  if (overlap.length) { orderlessRepeat.clear(); skuLessRepeat = 0; }
  if (skuLessRepeat) health.dataQuality.push(`${pl(skuLessRepeat, 'line with no order id and no SKU', 'lines with no order id and no SKU')} also ${vb(skuLessRepeat, 'appears', 'appear')} in another file you uploaded (same description, date and amount). ${skuLessRepeat === 1 ? 'It was' : 'They were'} counted in each file, so the amount listed for such lines may include ${skuLessRepeat === 1 ? 'it' : 'them'} twice.`);
  { const n = [...orderlessRepeat.values()].reduce((s, v) => s + v, 0); if (n) health.dataQuality.push(`${pl(n, 'line with no order id', 'lines with no order id')} also ${vb(n, 'appears', 'appear')} in another file you uploaded (same SKU, description, date and amount). ${n === 1 ? 'It was' : 'They were'} counted in each file, so figures for ${n === 1 ? 'that SKU are' : 'those SKUs are'} held for review.`); }
  return { files, all, badFiles, unverifiedFiles, overlap, orderlessRepeat };
}
