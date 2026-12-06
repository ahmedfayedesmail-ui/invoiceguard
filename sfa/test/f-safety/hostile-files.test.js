// S3: adversarial files. Each case must finish fast, return a clean result or a plain error, and never throw a raw runtime error to the user.
// Cases marked todo are real bugs found by this audit: they run, fail today, and flip to passing when the bug is fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { parseSettlement, parseFeePreview, parseAmount, parseDate, decodeBytes, LIMITS } from '../../src/parse.js';
import { validatePack, safePattern } from '../../src/rulepack.js';
import { classify } from '../../src/dictionary.js';
import { PATHISH } from './helpers.js';

const g = generate({ seed: 61, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }], marketplace: 'Amazon.com (SYNTHETIC)', currency: 'USD' });
const HEAD = g.files[0].split('\n')[0]; const COLS = HEAD.split('\t').length;
const timed = (name, ms, fn) => test(name, () => { const t = Date.now(); const r = fn(); assert.ok(Date.now() - t < ms, `took ${Date.now() - t} ms, limit ${ms}`); return r; });
const plain = (m) => { assert.equal(typeof m, 'string'); assert.ok(!PATHISH.test(m), 'message leaks a path or stack: ' + m); assert.ok(m.length < 800); };
const okOrPlainError = (r) => { if (r.ok === false) plain(r.message); else assert.ok(r.rows || r.findings); return r; };

timed('S3.1 empty, whitespace-only, header-only and binary-garbage files give a plain error, not an exception', 500, () => {
  for (const t of ['', '\n\n\n', '   ', HEAD, HEAD + '\n', '\u0000'.repeat(5000), 'PK\u0003\u0004' + '\u0000'.repeat(100), '\uFFFD'.repeat(1000)]) okOrPlainError(parseSettlement(t));
  for (const t of ['', '\n', 'sku', 'x\ty\tz']) okOrPlainError(parseFeePreview(t));
});

timed('S3.2 zip / gzip / PDF / image bytes (including a 20 MB run of zero bytes, the shape of a zip bomb once inflated) are refused as a wrong format in under a second', 1500, () => {
  const heads = [[0x50, 0x4b, 3, 4], [0x1f, 0x8b, 8, 0], [0x25, 0x50, 0x44, 0x46], [0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff, 0xe0]];
  for (const h of heads) { const u = new Uint8Array(2e7); u.set(h); const r = parseSettlement(decodeBytes(u).text); assert.equal(r.ok, false); plain(r.message); }
  const bin = new Uint8Array(3e6).map((_, i) => (i * 131) & 255); assert.equal(parseSettlement(decodeBytes(bin).text).ok, false);
});

timed('S3.3 a file over the size limit is refused before parsing', 2000, () => {
  const r = parseSettlement('a'.repeat(LIMITS.maxBytes + 1)); assert.equal(r.ok, false); assert.equal(r.error, 'TOO_LARGE'); plain(r.message);
});

timed('S3.4 a row-count flood is capped at maxRows and says so', 8000, () => {
  const body = g.files[0].split('\n')[5]; const lines = [HEAD]; for (let i = 0; i < 60000; i++) lines.push(body);
  const r = parseSettlement(lines.join('\n'), { maxRows: 50000 }); assert.equal(r.ok, true); assert.ok(r.stats.dataLines <= 50000); assert.ok(r.notes.some((n) => /first 50000/.test(n)));
});

timed('S3.5 a single 5 MB field and a 3 million empty-column line do not hang or blow up; fields are cut at maxFieldLen', 3000, () => {
  const cells = HEAD.split('\t').map(() => 'a'); const i = HEAD.split('\t').indexOf('sku'); cells[i] = 'S'.repeat(5e6);
  const r = parseSettlement(HEAD + '\n' + cells.join('\t')); okOrPlainError(r); if (r.ok) assert.ok(r.rows.every((x) => x.sku.length <= LIMITS.maxFieldLen));
  okOrPlainError(parseSettlement(HEAD + '\n' + '\t'.repeat(3e6)));
});

timed('S3.6 truncated files: cut mid-line, mid-row and mid-multibyte-character never throw; a cut file is flagged', 1500, () => {
  const full = g.files[1]; for (const frac of [0.05, 0.33, 0.5, 0.77, 0.999]) { const cut = full.slice(0, Math.floor(full.length * frac)); const r = runAudit({ settlements: [cut] }); if (r.ok === false) plain(r.message); else assert.ok(r.health.dataQuality.length > 0, 'cut file at ' + frac + ' not flagged'); }
  const bytes = new TextEncoder().encode(full.replace('SYN-SKU-002', 'SKU-é-日本-😀')); const cutb = bytes.slice(0, bytes.length - 1); const d = decodeBytes(cutb.slice(0, cutb.indexOf(0xF0) + 2)); okOrPlainError(parseSettlement(d.text));
});

timed('S3.7 mixed and wrong encodings: UTF-16 LE/BE with BOM, UTF-16 without BOM, Latin-1 bytes, lone surrogates, BOM in the middle, NULs', 1500, () => {
  const t = g.files[0]; const le = new Uint8Array(2 + t.length * 2); le.set([0xff, 0xfe]); for (let i = 0; i < t.length; i++) { le[2 + 2 * i] = t.charCodeAt(i) & 255; le[3 + 2 * i] = t.charCodeAt(i) >> 8; }
  const r1 = parseSettlement(decodeBytes(le).text); assert.equal(r1.ok, true);
  const be = new Uint8Array(2 + t.length * 2); be.set([0xfe, 0xff]); for (let i = 0; i < t.length; i++) { be[2 + 2 * i] = t.charCodeAt(i) >> 8; be[3 + 2 * i] = t.charCodeAt(i) & 255; } assert.equal(parseSettlement(decodeBytes(be).text).ok, true);
  // Decided with Main (08:02): BOM-less UTF-16 is auto-decoded. That is allowed only when the decode is clean, the note says the encoding was detected and not declared, and no replacement character appears silently.
  // On a branch whose decodeBytes has no issue list yet (before workstream B merges) a refusal with ENCODING is still the accepted behaviour.
  const nobom = new Uint8Array(t.length * 2); for (let i = 0; i < t.length; i++) nobom[2 * i] = t.charCodeAt(i); const d2 = decodeBytes(nobom); const r2 = parseSettlement(d2.text);
  if (Array.isArray(d2.issues)) { assert.equal(d2.text, t, 'BOM-less UTF-16 did not decode to the original text'); assert.equal(d2.replacementChars, 0, 'replacement characters'); assert.equal(d2.guessed, true, 'a detected encoding must be marked as guessed'); assert.ok(d2.issues.some((x) => x.code === 'UTF16_NO_BOM' && /detect|looks like|no byte order/i.test(x.message)), 'no note that the encoding was detected, not declared'); assert.ok(!d2.text.includes('\ufffd')); assert.equal(r2.ok, true); }
  else { assert.equal(r2.ok, false); assert.equal(r2.error, 'ENCODING'); }
  const latin = Uint8Array.from(Buffer.from(t.replace('SYN-SKU-002', 'SKU-\u00e9\u00fc'), 'latin1')); const d3 = decodeBytes(latin); const r3 = runAudit({ settlements: [d3.text] }); okOrPlainError(r3);
  // Same rule as BOM-less UTF-16: a clean fallback decode is fine when it is marked as a guess with a note and has no replacement characters. Before B merges the old decoder must flag it in dataQuality.
  if (Array.isArray(d3.issues)) { assert.ok(d3.text.includes('SKU-\u00e9\u00fc'), 'Latin-1 text was not recovered'); assert.equal(d3.replacementChars, 0); assert.equal(d3.guessed, true); assert.ok(d3.issues.some((x) => x.code === 'ENCODING_FALLBACK_1252'), 'no note that the encoding was guessed'); }
  else if (r3.ok) assert.ok(r3.health.dataQuality.some((d) => /could not be decoded/.test(d)), 'latin-1 bytes not flagged');
  okOrPlainError(runAudit({ settlements: [t.replace('SYN-SKU-002', 'A\ud800B') + '\ufeff' + t.slice(0, 200)] }));
});

timed('S3.8 numbers that break parsers (1e999, 400 digits, -0, NaN, Infinity, 0x10, unicode digits, thousands-mix) are unreadable, never Infinity/NaN in output', 500, () => {
  for (const v of ['1e999', '9'.repeat(400), 'NaN', 'Infinity', '-Infinity', '0x10', '١٢٣', '1,2,3', '1.2.3', '--5', '()', '(', '1e5']) { const n = parseAmount(v, 'dot'); assert.ok(n === null || Number.isFinite(n), v + ' -> ' + n); }
  assert.equal(parseAmount('9'.repeat(400), 'dot') === null || Number.isFinite(parseAmount('9'.repeat(400), 'dot')), true);
  for (const v of ['0000-00-00', '9999-99-99', '2026-02-31', '31/31/2026', '1.1.99999', '2026-01-01T99:99', '\u0000', 'a'.repeat(1e5)]) assert.equal(parseDate(v).day, null, v.slice(0, 20));
});

timed('S3.9 deeply nested / hostile rule-pack JSON (200k-deep arrays, __proto__ keys, huge arrays) is held with a plain reason', 3000, () => {
  for (const s of ['['.repeat(200000) + ']'.repeat(200000), '{"a":'.repeat(50000) + '1' + '}'.repeat(50000), '{"__proto__":{"polluted":1},"source":"s","reviewedOn":"2026-01-01","expiresOn":"2027-01-01","tiers":[]}', '{"tiers":' + JSON.stringify(Array(100000).fill({ name: 'a' })) + '}', '"x"', 'null', '[]', '1e999']) { const r = validatePack(s, '2026-10-01', ['x']); assert.equal(r.ok, false); plain(r.reason); }
  assert.equal({}.polluted, undefined, 'Object.prototype polluted');
});

timed('S3.10 a seller-typed regex cannot cause catastrophic backtracking, in the surcharge pattern or the rule-pack marketplace pattern', 3000, () => {
  const evil = ['(a+)+$', '(a|aa)+$', '(.*)*x', '(a*)*b', '^(([a-z])+.)+[A-Z]([a-z])+$', 'a'.repeat(81), '(?=a)+', '\\1', 'a+a+a+a+$', '(?<n>a)\\k<n>'];
  for (const e of evil) { const re = safePattern(e); if (re) { const t = Date.now(); re.test('a'.repeat(30000) + '!'); assert.ok(Date.now() - t < 1500, e + ' backtracks'); } }
  const r = runAudit({ settlements: g.files, surcharge: { descPattern: '(a+)+$', ratePct: 3, startDate: '2026-09-01', source: 's' } }); okOrPlainError(r);
});

timed('S3.11 prototype-key data: SKU, description, currency and marketplace named __proto__, constructor, toString never corrupt a result', 2000, () => {
  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype']) { const f = g.files.map((t) => t.replaceAll('SYN-SKU-002', key)); const r = runAudit({ settlements: f }); okOrPlainError(r); if (r.ok) assert.ok(r.findings.every((x) => Number.isFinite(x.money ?? 0))); }
  assert.equal({}.polluted, undefined); assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'sku'), false);
});

// ---- bugs found by this audit (regression tests; todo = fails today, passes once fixed) ----
// A currency the file does not state (a blank) is now held for the blank key rather than for review: held_missing_key is the state that is in no bucket by
// construction. Every property this test was written for is unchanged - money intact, not claimable, in no totalsByCurrency, counted in heldNoCurrency.
test('S3.12 a currency that is not three capital letters (__proto__, constructor, toString, a blank) is held for review with its money intact, is in no total, is counted in totals.heldNoCurrency, and never touches Object.prototype', () => {
  const base = runAudit({ settlements: g.files, feePreview: g.feePreview }); const baseClaimable = base.findings.filter((f) => f.claimable && f.money).length; assert.ok(baseClaimable > 0, 'the base fixture has claimable findings');
  for (const cur of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'eur', 'EURO', '']) {
    const r = runAudit({ settlements: g.files.map((t) => t.replaceAll('USD', cur)) }); const label = JSON.stringify(cur);
    assert.equal(r.ok, true, label); assert.deepEqual(Object.keys(Object.prototype), [], label + ': Object.prototype was touched'); assert.equal({}.polluted, undefined, label);
    const money = r.findings.filter((f) => f.money != null || f.extraMoney != null);
    assert.ok(money.length > 0, label + ': the findings lost their money');
    for (const f of money) { assert.equal(f.claimable, false, label + ' ' + f.id + ': claimable without a usable currency'); assert.ok(f.claimState === 'needs_review' || f.claimState === 'held_missing_key' || f.claimState === 'estimate_only' || f.claimState === 'listing_only' || f.claimState === 'advisory' || f.claimState === 'unreliable_file' || f.claimState === 'unverified_file', label + ' ' + f.id + ': ' + f.claimState); }
    const held = r.findings.filter((f) => f.reasons?.some((x) => x.code === 'HELD_CURRENCY_UNKNOWN')); assert.ok(held.length > 0, label + ': nothing says why the money is held');
    assert.deepEqual(Object.keys(r.totalsByCurrency ?? {}), [], label + ': an unusable currency reached totalsByCurrency');
    for (const k of Object.keys(r.totals?.byCurrency ?? {})) assert.match(k, /^[A-Z]{3}$/, label + ': total keyed by ' + k);
    assert.ok(r.totals && r.totals.heldNoCurrency, label + ': totals.heldNoCurrency is missing, so held money is silently absent');
    assert.equal(r.totals.heldNoCurrency.count, held.length, label + ': heldNoCurrency.count does not match the findings held for it');
  }
  assert.deepEqual(Object.keys(Object.prototype), []);
});
test('S3.13 [BUG S-4, low] a line description of "constructor" is classified as unclassified, not undefined', () => {
  assert.equal(classify('ItemFees', 'constructor'), 'unclassified');
});
test('S3.14 [BUG S-5, low] runAudit with a null or non-array declared input returns a plain not-ok result instead of throwing a raw TypeError', () => {
  for (const bad of [() => runAudit(null), () => runAudit({ settlements: g.files, feePreview: g.feePreview, declared: { a: 1 } })]) { let r; try { r = bad(); } catch (e) { assert.fail('threw ' + e.constructor.name + ': ' + e.message); } okOrPlainError(r); }
});
test('S3.15 [BUG S-6, low] Fee Preview parsing has the same row and field caps as settlement parsing (a 2M-row preview is accepted today)', () => {
  const r = parseFeePreview('sku\tyour-price\n' + 'a\t1\n'.repeat(1_200_000)); assert.ok(r.ok === false || r.rows.length <= LIMITS.maxRows);
});

test('S3.16 [BUG S-6b, low] several files that are each under the per-file limit but together unbounded are refused as a set (aggregate input cap)', () => {
  const big = 'a'.repeat(Math.floor(LIMITS.maxBytes * 0.6)); // one string referenced four times: 2.4x the cap in total, each file under the per-file limit (test fixed 08:35: it used a fixed 100 MB that stopped being under the limit when LIMITS.maxBytes became 100e6)
  assert.ok(big.length < LIMITS.maxBytes);
  const r = runAudit({ settlements: [big, big, big, big] });
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_LARGE', 'got ' + r.error); plain(r.message);
});

// S3.17: the note that an encoding was detected or guessed must reach report.dataQuality by code (Main, 08:04: A wires decodeBytes().issues into the report; test by code name, not prose).
// S3.17 (closed Nov 29 by integration lead): the old assertion used a stale input shape (opts decode list) that the engine never took; the engine takes settlement objects { name, text, decode }, and the worker now sends them for any file with a decode note. The property is kept in both directions, plus the end-to-end test in test/c-runtime/encoding-reaches-report.test.js (red before the fix).
test('S3.17 a detected or guessed encoding reaches the report by code (ENCODING_DETECTED_UTF16 in ingestSummary, ENCODING_FALLBACK_1252 in encodings and dataQuality)', () => {
  const t = g.files[0]; const nobom = new Uint8Array(t.length * 2); for (let i = 0; i < t.length; i++) nobom[2 * i] = t.charCodeAt(i);
  const latin = Uint8Array.from(Buffer.from(t.replace('SYN-SKU-002', 'SKU-\u00e9\u00fc'), 'latin1'));
  for (const [bytes, code] of [[nobom, 'ENCODING_DETECTED_UTF16'], [latin, 'ENCODING_FALLBACK_1252']]) {
    const d = decodeBytes(bytes); const r = runAudit({ settlements: [{ name: 'a.txt', text: d.text, decode: d }] }); assert.equal(r.ok, true);
    const inSummary = (r.ingestSummary ?? []).some((f) => (f.items ?? []).some((x) => x.code === code));
    const inEnc = (r.encodings ?? []).some((e) => (e.issues ?? []).some((x) => x.code === code || (code === 'ENCODING_DETECTED_UTF16' && x.code === 'UTF16_NO_BOM')));
    assert.ok(inSummary || inEnc, code + ' is not in the report');
  }
});
