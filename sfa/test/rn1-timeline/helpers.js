// RN1 helpers: SYNTHETIC only. Own row generator (seeded PRNG), own ZIP reader (node:zlib), own manifest repair.
import { inflateRawSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { settlementText } from '../b2-workspace/r1-fp-helper.js';
import { createWorkspace, openWorkspace } from '../../src/workspace/workspace.js';
import { zipStore } from '../../src/report/zip.js';
import { clock } from '../b2-workspace/fixtures.js';
export { settlementText, openWorkspace };
export const okReport = { ok: true, reliable: true, findings: [] };
export const rng = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
export const newWs = () => createWorkspace({ label: 'Office', now: clock(), randomId: (b) => { newWs.n = (newWs.n ?? 0) + 1; return String(newWs.n).padStart(b * 2, '0').slice(-b * 2); } });
const pad = (n) => String(n).padStart(2, '0');
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/** n fee rows for one SKU, one per day starting at `from`, per-unit fee `fee` (major units), qty 1 (or qty given). */
export function feeRows({ sku = 'RN1-A', fee = 3.0, from, n = 8, qty = 1, marketplace = 'Amazon.es', desc = 'FBAPerUnitFulfillmentFee', seed = 1, tag = '', step }) {
  const r = rng(seed); const out = [];
  for (let i = 0; i < n; i++) { const f = step && i >= step.at ? step.fee : fee; out.push({ orderId: `${100 + Math.floor(r() * 800)}-${String(Math.floor(r() * 1e7)).padStart(7, '0')}-${String(i).padStart(7, '0')}`, orderItemCode: `OI${tag}${i}`, shipmentId: `SH${tag}${i}`, sku, marketplace, amountType: 'ItemFees', desc, amount: -(f * qty), qty, day: addDays(from, i) }); }
  return out;
}
export const file = (rows, o = {}) => settlementText({ rows, ...o });
export async function addP(ws, cid, label, text, extra = {}) {
  const texts = Array.isArray(text) ? text : [text];
  return ws.addPeriod(cid, { label, report: structuredClone(okReport), sources: texts.map((t) => ({ source: 'settlement', text: t })), acceptDuplicates: true, ...extra });
}
export const reopen = async (ws) => openWorkspace((await ws.save()).bytes);
// ---- independent ZIP reader: central directory, CRC, names, sizes ----
export function readZipIndep(u8) {
  const b = Buffer.from(u8); let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (b.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('no EOCD'); const n = b.readUInt16LE(e + 10), cdOff = b.readUInt32LE(e + 16), cdSize = b.readUInt32LE(e + 12);
  if (cdOff + cdSize !== e) throw new Error('central directory not contiguous with EOCD');
  const out = []; let p = cdOff;
  for (let i = 0; i < n; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('bad CD sig'); const flags = b.readUInt16LE(p + 8), method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), csize = b.readUInt32LE(p + 20), usize = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lho = b.readUInt32LE(p + 42);
    const name = b.subarray(p + 46, p + 46 + nl).toString('utf8'); p += 46 + nl + xl + cl;
    if (b.readUInt32LE(lho) !== 0x04034b50) throw new Error('bad LH sig'); const lnl = b.readUInt16LE(lho + 26), lxl = b.readUInt16LE(lho + 28); const ds = lho + 30 + lnl + lxl;
    const raw = b.subarray(ds, ds + csize); const data = method === 0 ? raw : inflateRawSync(raw);
    if (data.length !== usize) throw new Error('size mismatch ' + name); if (crc32(data) !== crc) throw new Error('crc mismatch ' + name);
    out.push({ name, flags, method, data, text: data.toString('utf8') });
  }
  return out;
}
export const sha = (x) => createHash('sha256').update(x).digest('hex');
export function safeNames(names) {
  const seen = new Set();
  for (const n of names) { if (/^[\/\\]|\.\.|:|\\|[\u0000-\u001f]/.test(n)) throw new Error('unsafe name ' + n); const k = n.toLowerCase(); if (seen.has(k)) throw new Error('dup name ' + n); seen.add(k); }
}
/** Edit a saved .sfaws entry and (optionally) repair its MANIFEST sha/bytes so only semantic checks can notice. */
export function editWs(bytes, entryRe, fn, { repair = true } = {}) {
  const es = readZipIndep(bytes).map((e) => ({ name: e.name, bytes: new Uint8Array(e.data) }));
  const tgt = es.find((e) => entryRe.test(e.name)); const next = fn(JSON.parse(Buffer.from(tgt.bytes).toString('utf8')));
  tgt.bytes = new Uint8Array(Buffer.from(JSON.stringify(next)));
  if (repair) { const m = es.find((e) => e.name === 'MANIFEST.json'); const mj = JSON.parse(Buffer.from(m.bytes).toString('utf8')); mj.entries[tgt.name] = { ...mj.entries[tgt.name], sha256: sha(tgt.bytes), bytes: tgt.bytes.length }; m.bytes = new Uint8Array(Buffer.from(JSON.stringify(mj))); }
  return zipStore(es, { date: new Date(Date.UTC(2026, 11, 2)) });
}
/** Settlement writer with a chosen number of decimals (settlementText fixes 2). */
export function settlementDp({ id = 'ST', rows, start, end, currency = 'EUR', dp = 2 }) {
  const t = settlementText({ id, rows: rows.map((r) => ({ ...r, amount: 0 })), start, end, currency }).split('\n');
  const COLS = t[0].split('\t'); const ai = COLS.indexOf('amount'), ti = COLS.indexOf('total-amount');
  const body = t.slice(2).filter(Boolean).map((l, i) => { const c = l.split('\t'); c[ai] = Number(rows[i].amount).toFixed(dp); return c.join('\t'); });
  const s = t[1].split('\t'); s[ti] = rows.reduce((a, r) => a + Number(r.amount), 0).toFixed(dp);
  return [t[0], s.join('\t'), ...body].join('\n') + '\n';
}
export const STRICT = process.env.RN1_STRICT === '1';
