// C1 differential harness. Reference = the current full-file path (decodeBytes + readTable / parseSettlement on the whole text).
// Candidate = an adapter exporting async function candidate(chunks:Uint8Array[], kind:'table'|'settlement', opts) returning the same shape as the reference.
// Adapter path comes from env C1_ADAPTER (a file URL or path). Default adapter = concatenating shim (trivially equal; it proves the harness runs, not that a reader is correct).
import { readTable } from '../../src/ingest/reader.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { parseSettlement } from '../../src/ingest/settlement.js';
export function reference(bytes, kind, opts = {}) {
  const d = decodeBytes(bytes);
  if (kind === 'table') return readTable(d.text, { delimiter: '\t', ...opts });
  return parseSettlement(d.text, { decode: d, ...opts });
}
export const concat = (chunks) => { let n = 0; for (const c of chunks) n += c.length; const o = new Uint8Array(n); let p = 0; for (const c of chunks) { o.set(c, p); p += c.length; } return o; };
export async function loadAdapter() {
  const p = process.env.C1_ADAPTER;
  if (!p) return { name: 'concat-shim', candidate: async (chunks, kind, opts) => reference(concat(chunks), kind, opts) };
  const m = await import(p.startsWith('/') ? 'file://' + p : p); return { name: p, candidate: m.candidate };
}
export function splitEvery(bytes, size) { const out = []; for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, Math.min(bytes.length, i + size))); return out.length ? out : [bytes]; }
export function splitAt(bytes, cuts) { const out = []; let p = 0; for (const c of [...cuts, bytes.length]) { out.push(bytes.subarray(p, c)); p = c; } return out; }
/** Chunks that end after every `k` records (record boundaries by LF count, cheap). */
export function splitByRecords(bytes, k) { const out = []; let p = 0, n = 0; for (let i = 0; i < bytes.length; i++) if (bytes[i] === 10 && ++n % k === 0) { out.push(bytes.subarray(p, i + 1)); p = i + 1; } if (p < bytes.length) out.push(bytes.subarray(p)); return out.length ? out : [bytes]; }
export function canon(r) { return JSON.stringify(r, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v)); }
/** First differing top-level path, for readable failures. */
export function firstDiff(a, b, path = '') {
  if (a === b) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return path + ': ' + JSON.stringify(a)?.slice(0, 120) + ' vs ' + JSON.stringify(b)?.slice(0, 120);
  const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of ks) { const d = firstDiff(a[k], b[k], path + '/' + k); if (d) return d; }
  return null;
}
// Optional streaming entry point: candidateStream(asyncIterable<Uint8Array>, kind, opts). The default shim drains the iterable, so any throw propagates.
export async function loadStream() {
  const p = process.env.C1_ADAPTER;
  if (!p) return { name: 'concat-shim', real: false, candidateStream: async (it, kind, opts) => { const ch = []; for await (const c of it) ch.push(c); return reference(concat(ch), kind, opts); } };
  const m = await import(p.startsWith('/') ? 'file://' + p : p); return { name: p, real: true, candidateStream: m.candidateStream };
}
export async function* failAfter(chunks, k, err = new Error('INJECTED')) { for (let i = 0; i < chunks.length; i++) { if (i === k) throw err; yield chunks[i]; } }
export async function* lazy(chunks) { for (const c of chunks) yield c; }
// seeded PRNG so a failure replays
export function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
