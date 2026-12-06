// SHA-256 (FIPS 180-4) over text, incremental, no dependency and no node built-in: this module is also loaded by the page.
// The text is hashed as UTF-8. A high surrogate at the end of a piece waits for the next piece, so the digest does not depend on where pieces were cut.
const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
const rotr = (x, n) => (x >>> n) | (x << (32 - n));
export const sha256Init = () => ({ h: new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), buf: new Uint8Array(64), fill: 0, len: 0, carry: '' });
const w = new Uint32Array(64);
function block(h, b) {
  for (let i = 0; i < 16; i++) w[i] = (b[i * 4] << 24) | (b[i * 4 + 1] << 16) | (b[i * 4 + 2] << 8) | b[i * 4 + 3];
  for (let i = 16; i < 64; i++) { const a = w[i - 15], c = w[i - 2]; w[i] = (w[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rotr(c, 17) ^ rotr(c, 19) ^ (c >>> 10))) | 0; }
  let [a, b2, c, d, e, f, g, hh] = h;
  for (let i = 0; i < 64; i++) {
    const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b2) ^ (a & c) ^ (b2 & c))) | 0;
    hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b2; b2 = a; a = (t1 + t2) | 0;
  }
  h[0] += a; h[1] += b2; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
}
const feed = (s, bytes) => { for (let i = 0; i < bytes.length; i++) { s.buf[s.fill++] = bytes[i]; if (s.fill === 64) { block(s.h, s.buf); s.fill = 0; } } s.len += bytes.length; };
export function sha256Add(s, text) {
  let t = s.carry + text; s.carry = '';
  if (t.length) { const last = t.charCodeAt(t.length - 1); if (last >= 0xd800 && last <= 0xdbff) { s.carry = t.slice(-1); t = t.slice(0, -1); } }
  if (t.length) feed(s, new TextEncoder().encode(t));
}
export function sha256Hex(orig) {
  const s = { h: new Uint32Array(orig.h), buf: new Uint8Array(orig.buf), fill: orig.fill, len: orig.len, carry: orig.carry }; // finishing a copy keeps the running state usable
  if (s.carry) { feed(s, new TextEncoder().encode(s.carry)); s.carry = ''; }
  const bits = s.len * 8; const pad = [0x80]; while ((s.fill + pad.length) % 64 !== 56) pad.push(0);
  const hi = Math.floor(bits / 4294967296), lo = bits >>> 0; for (const v of [hi, lo]) pad.push(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const keep = s.len; feed(s, new Uint8Array(pad)); s.len = keep;
  return [...s.h].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export const sha256Text = (text) => { const s = sha256Init(); sha256Add(s, text); return sha256Hex(s); };
