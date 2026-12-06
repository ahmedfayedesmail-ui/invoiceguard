// C2 attack fixtures: hand-built hostile ZIPs. Synthetic data only. Each builder starts from a valid
// store-only zip made by the product's own writer and then damages one thing, so a failing test
// names the exact damage.
import { zipStore } from '../../src/report/zip.js';
export const utf8 = (s) => new TextEncoder().encode(s);
export const good = (entries = [['a.txt', 'alpha'], ['b.txt', 'bravo'], ['c.txt', 'charlie']]) =>
  zipStore(entries.map(([name, t]) => ({ name, bytes: typeof t === 'string' ? utf8(t) : t })), { date: new Date(Date.UTC(2026, 10, 29)) });
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
export function eocdAt(b) { for (let i = b.length - 22; i >= 0; i--) if (dv(b).getUint32(i, true) === 0x06054b50) return i; throw new Error('fixture: no eocd'); }
export function cdEntries(b) {
  const v = dv(b), e = eocdAt(b); let p = v.getUint32(e + 16, true); const out = [];
  for (let i = 0; i < v.getUint16(e + 10, true); i++) { const n = v.getUint16(p + 28, true); out.push(p); p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  return out;
}
export const clone = (b) => Uint8Array.from(b);
export const truncate = (b, n) => b.slice(0, n);
export function setEocdCount(b, n) { const c = clone(b), e = eocdAt(c); dv(c).setUint16(e + 8, n, true); dv(c).setUint16(e + 10, n, true); return c; }
export function setCdOffset(b, off) { const c = clone(b); dv(c).setUint32(eocdAt(c) + 16, off, true); return c; }
export function flipByte(b, i) { const c = clone(b); c[i] ^= 0xff; return c; }
export function renameCentral(b, idx, newName) { // same-length rename in the central directory only
  const c = clone(b), p = cdEntries(c)[idx], n = dv(c).getUint16(p + 28, true);
  const nb = typeof newName === 'string' ? utf8(newName) : newName;
  if (nb.length !== n) throw new Error('fixture: rename must keep the length');
  c.set(nb, p + 46); return c;
}
export function pointEntryAt(b, idx, otherIdx) { // two central entries share one local record
  const c = clone(b), cd = cdEntries(c); const o = dv(c).getUint32(cd[otherIdx] + 42, true);
  const v = dv(c); const q = cd[idx];
  v.setUint32(q + 42, o, true); v.setUint32(q + 16, v.getUint32(cd[otherIdx] + 16, true), true);
  v.setUint32(q + 20, v.getUint32(cd[otherIdx] + 20, true), true); v.setUint32(q + 24, v.getUint32(cd[otherIdx] + 24, true), true);
  return c;
}
export function setMethod(b, idx, m) { const c = clone(b); dv(c).setUint16(cdEntries(c)[idx] + 10, m, true); return c; }
export function setFlags(b, idx, f) { const c = clone(b); dv(c).setUint16(cdEntries(c)[idx] + 8, f, true); return c; }
export const withTrailing = (b, junk = 40) => { const c = new Uint8Array(b.length + junk); c.set(b); c.fill(0x41, b.length); return c; };
export const withPrefix = (b, junk = 40) => { const c = new Uint8Array(b.length + junk); c.fill(0x41); c.set(b, junk); return c; };
