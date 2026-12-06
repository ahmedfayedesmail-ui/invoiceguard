// Hard-case transforms applied to generated files. Each returns { files, feePreview, regen? }. SYNTHETIC.
import { rng } from '../gen/generate.js';
const colOf = (text, name) => text.split(/\r?\n/, 1)[0].split('\t').indexOf(name);
const splitLines = (t) => { const crlf = t.includes('\r\n'); return { L: t.split(/\r?\n/), crlf }; };
const join = (L, crlf) => L.join(crlf ? '\r\n' : '\n');
export function shuffleRows(files, seed) { const R = rng(seed); return files.map((t) => { const { L, crlf } = splitLines(t); const end = L[L.length - 1] === '' ? 1 : 0; const head = L.slice(0, 2), body = L.slice(2, L.length - end); for (let i = body.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [body[i], body[j]] = [body[j], body[i]]; } return join([...head, ...body, ...(end ? [''] : [])], crlf); }); }
export function mapPreview(prev, fn) { if (!prev) return prev; const L = prev.split('\n'); const h = L[0].split('\t'); return L.map((l, i) => { if (i === 0 || !l) return l; const c = l.split('\t'); fn(c, h); return c.join('\t'); }).join('\n'); }
export function otherStorePreview(prev, store) { const other = store === 'Amazon.de' ? 'Amazon.fr' : 'Amazon.de'; return mapPreview(prev, (c, h) => { c[h.indexOf('amazon-store')] = other; }); }
export function agreesPreview(prev) { return mapPreview(prev, (c, h) => { c[h.indexOf('expected-domestic-fulfilment-fee-per-unit')] = '99999'; }); }
export function skuCaseSplit(files) { return files.map((t, fi) => { if (fi % 2 === 0) return t; const { L, crlf } = splitLines(t); const k = colOf(t, 'sku'); return join(L.map((l, i) => { if (i < 2 || !l) return l; const c = l.split('\t'); if (c[k]) c[k] = c[k].toLowerCase(); return c.join('\t'); }), crlf); }); }
export function dupFeeLines(files, every = 7) { return files.map((t) => { const { L, crlf } = splitLines(t); const out = []; let n = 0; L.forEach((l, i) => { out.push(l); if (i >= 2 && /FBAPerUnitFulfillmentFee/.test(l) && ++n % every === 0) out.push(l); }); return join(out, crlf); }); }
export function truncateLast(files) { const t = files[files.length - 1]; const cut = Math.floor(t.length * 0.6); return [...files.slice(0, -1), t.slice(0, cut)]; }
export function badSummary(files) { const { L, crlf } = splitLines(files[0]); const h = L[0].split('\t'); const k = h.indexOf('total-amount'); const c = L[1].split('\t'); c[k] = '12345.67'; L[1] = c.join('\t'); return [join(L, crlf), ...files.slice(1)]; }
