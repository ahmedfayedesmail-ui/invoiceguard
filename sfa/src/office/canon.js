// Canonical JSON and hashing for the office layer. Pure, no clock, no I/O.
import { sha256Bytes } from '../report/sha256.js';
export const GENESIS = '0'.repeat(64);
const enc = new TextEncoder();
/** Deterministic JSON: sorted keys, no whitespace. Refuses anything that would not round-trip (undefined, NaN, functions, cycles). */
export function canonical(v) {
  const seen = new Set();
  const go = (x) => {
    if (x === null) return 'null';
    const t = typeof x;
    if (t === 'string' || t === 'boolean') return JSON.stringify(x);
    if (t === 'number') { if (!Number.isFinite(x)) throw new TypeError('canonical: number must be finite'); return JSON.stringify(x); }
    if (t === 'undefined') throw new TypeError('canonical: undefined is not allowed');
    if (t !== 'object') throw new TypeError('canonical: unsupported value type ' + t);
    if (seen.has(x)) throw new TypeError('canonical: cycle');
    seen.add(x);
    const out = Array.isArray(x) ? '[' + x.map(go).join(',') + ']' : '{' + Object.keys(x).sort().map((k) => JSON.stringify(k) + ':' + go(x[k])).join(',') + '}';
    seen.delete(x);
    return out;
  };
  return go(v);
}
export const hashText = (s) => sha256Bytes(enc.encode(String(s)));
export const hashValue = (v) => hashText(canonical(v));
