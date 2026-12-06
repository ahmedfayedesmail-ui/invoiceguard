// C3: finds two settlement lines that differ in the SKU field but have the same hash53 (src/ingest/stream-settlement.js). Deterministic, about 10 s.
// The two hashes are FNV-1a (32 bit) and the low 21 bits of djb2. djb2's low bits depend only on low bits, so after an FNV collision the rest of the line cannot undo either equality.
// Method: 14 blocks of 4 letters, each block has two spellings with the same FNV state (birthday search), so 2^14 SKUs share one FNV value; two of them agree on the 21 djb2 bits.
// Prints JSON { prefix, suffix, skuA, skuB } where the line is prefix + sku + suffix.
const hash = (s, a = 0x811c9dc5, b = 5381) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } return [a >>> 0, b | 0]; };
export const hash53 = (s) => { const [a, b] = hash(s); return a * 2097152 + ((b >>> 0) & 0x1fffff); };
export function find(prefix, suffix, blocks = 14) {
  let [a, b] = hash(prefix); const pairs = []; const L = 'abcdefghijklmnopqrstuvwxyz';
  for (let k = 0; k < blocks; k++) {
    const seen = new Map(); let hit = null;
    let r = 12345 + k; const rnd = () => { r = (r + 0x6D2B79F5) | 0; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let x = 0; x < 3_000_000 && !hit; x++) { let s = ''; for (let j = 0; j < 8; j++) s += L[Math.floor(rnd() * 26)]; const [fa] = hash(s, a, b); const p = seen.get(fa); if (p !== undefined && p !== s) hit = [p, s]; else seen.set(fa, s); }
    if (!hit) throw new Error('no block collision at ' + k); pairs.push(hit); [a, b] = hash(hit[0], a, b); // FNV state is the same for both spellings; b differs per spelling (tracked below)
  }
  // enumerate 2^blocks SKUs, find two with equal low-21 djb2 bits (full line hashed, so the suffix is included)
  const seen = new Map();
  for (let m = 0; m < 1 << blocks; m++) { let sku = ''; for (let k = 0; k < blocks; k++) sku += pairs[k][(m >> k) & 1]; const h = hash53(prefix + sku + suffix); const p = seen.get(h); if (p !== undefined) return { prefix, suffix, skuA: p, skuB: sku, hash53: h }; seen.set(h, sku); }
  throw new Error('no full collision');
}
if (process.argv[1] && process.argv[1].endsWith('find-hash53-collision.mjs')) {
  const cols = 24; const cells = Array(cols).fill(''); const idx = 21; // sku
  const base = ['9000000001', '', '', '', '', 'EUR', 'Order', '999-1', '', '', '', 'Amazon.m0', 'ItemPrice', 'Principal', '10.00', '', '2026-09-01', '2026-09-01T10:00:00+00:00', '1', '', '', '', '1', ''];
  const prefix = base.slice(0, idx).join('\t') + '\t'; const suffix = '\t' + base.slice(idx + 1).join('\t');
  console.log(JSON.stringify(find(prefix, suffix)));
}
