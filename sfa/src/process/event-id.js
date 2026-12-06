// Event identity for a process log. The id digests the MEANING of an event: case, step, time, and an occurrence index among
// the events of that case that are identical in all three. Row position is provenance, kept beside the id, never inside it.
// Same event in a re-export (other row order, other timestamp format) gives the same id. Log identity is also never inside the id.
// What a change does: a changed step name, time or case is a different event with a different id, not a corrected one.
// If a re-export drops one of two identical events, the survivor keeps index 0 and the pair collapses to one id.
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export function sha256Hex(text) {
  const b = new TextEncoder().encode(text), l = b.length, n = (((l + 9 + 63) >> 6) << 6), m = new Uint8Array(n); m.set(b); m[l] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(n - 8, Math.floor((l * 8) / 4294967296)); dv.setUint32(n - 4, (l * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), w = new Uint32Array(64);
  const rr = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < n; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3), c = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + a + w[i - 7] + c) >>> 0; }
    let [a, b2, c2, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) { const t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0, t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & b2) ^ (a & c2) ^ (b2 & c2))) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c2; c2 = b2; b2 = a; a = (t1 + t2) >>> 0; }
    H[0] += a; H[1] += b2; H[2] += c2; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
}
/** eventIds(events) -> Map(event -> { id, occurrence }). The id is 'ev-' and all 64 hex digits of the SHA-256 of [case, step, time, occurrence]. It prints in full wherever it leaves the building: a shortened digest still looks like a digest and cannot be joined exactly. */
export function eventIds(events) {
  const seen = new Map(), out = new Map();
  for (const e of [...events].sort((x, y) => (x.source.line - y.source.line))) {
    const k = JSON.stringify([e.caseId, e.activity, e.timestamp]); const occ = seen.get(k) ?? 0; seen.set(k, occ + 1);
    out.set(e, { id: 'ev-' + sha256Hex(JSON.stringify([e.caseId, e.activity, e.timestamp, occ])), occurrence: occ });
  }
  return out;
}
