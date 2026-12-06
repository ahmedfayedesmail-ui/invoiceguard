// C7 challenger tests against the B7 office-trust modules. Synthetic data only. Each test names the
// weakness it attacks. Written to fail on base 9e375ce (see docs/ws/c7/NOTES.md for the red run).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { sha256Hex } from '../../src/report/sha256.js';
import * as SealMod from '../../src/office/seal.js';
const { buildSeal, verifySeal, sealText, canonicalJson } = SealMod;
const checkSealSelf = (...a) => SealMod.checkSealSelf(...a); // namespace call so the file loads (and fails test by test) on a base without it
import { notCheckedLedger, notCheckedLines, notCheckedCsv } from '../../src/office/not-checked.js';
import { monthCloseReadiness, monthCloseLines, settlementsFromParse } from '../../src/office/month-close.js';
import { filesNeeded, filesNeededLines } from '../../src/office/files-needed.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const H = (c) => c.repeat(64);
const inp = (extra = {}) => ({ source: 'settlement', file: 0, sha256: H('a'), bytes: 10, lines: 2, ...extra });
const realReport = () => {
  const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }], marketplace: 'Amazon.com (SYNTHETIC)' });
  return runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const seal = async (o) => { const r = await buildSeal({ inputs: [inp()], ...o }); return r; };

// ---------- seal ----------
test('S1 a report holding NaN does not seal the same as one holding null', async () => {
  const a = await seal({ report: { x: NaN, y: 1 } });
  const b = await seal({ report: { x: null, y: 1 } });
  assert.ok(a.ok && b.ok);
  assert.notEqual(a.seal.reportHash, b.seal.reportHash);
  assert.notEqual(canonicalJson({ v: Infinity }), canonicalJson({ v: null }));
  assert.notEqual(canonicalJson({ v: Infinity }), canonicalJson({ v: -Infinity }));
});

test('S2 a fee table the seal cannot record exactly refuses the seal instead of vanishing from it', async () => {
  for (const bad of [{ id: 'bad id with spaces' }, { id: 'ok-id', sha256: 'NOTHEX' }, { id: 'ok-id', reviewedOn: '1 Oct 2026' }, { id: 'ok-id', expiresOn: '2026-13-45x' }, null]) {
    const r = await seal({ rulePacks: [bad] });
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal(r.error, 'SEAL_RULEPACK_INVALID');
  }
  const good = await seal({ rulePacks: [{ id: 'es-fba-2026', reviewedOn: '2026-10-01' }] });
  assert.ok(good.ok);
});

test('S3 tool versions that differ only after character 40 do not seal the same; unrecordable versions are refused', async () => {
  const base = '1.0.0-' + 'x'.repeat(40);
  const a = await seal({ toolVersion: base + 'A' }), b = await seal({ toolVersion: base + 'B' });
  assert.ok(a.ok && b.ok);
  assert.notEqual(a.seal.sealHash, b.seal.sealHash);
  assert.equal((await seal({ toolVersion: '1.0\n[x](http://e)' })).ok, false);
  assert.equal((await seal({ toolVersion: ' 1.0 ' })).ok, false);
});

test('S4 the same input listed twice, and a seal over no input at all, are refused', async () => {
  const dup = await buildSeal({ inputs: [inp(), inp({ sha256: H('b') })] });
  assert.equal(dup.ok, false); assert.equal(dup.error, 'SEAL_INPUT_DUPLICATE');
  const none = await buildSeal({ inputs: [] });
  assert.equal(none.ok, false); assert.equal(none.error, 'SEAL_NO_INPUTS');
});

test('S5 verifySeal never says "same" for two seals with no inputs', () => {
  const empty = { tool: { name: 'T', version: '1' }, inputs: [], rulePacks: [], reportHash: H('c'), sealHash: H('d') };
  const v = verifySeal(empty, { ...empty });
  assert.equal(v.allSame, false);
  assert.equal(v.parts.find((p) => p.part === 'inputs').state, 'not_stated');
});

test('S6 a seal edited after it was built (hash left alone) is caught by checkSealSelf even though verifySeal calls an identical edited copy the same', async () => {
  const { seal: s } = await seal({ report: { a: 1 } });
  const edited = clone(s); edited.inputs[0].sha256 = H('e');
  assert.equal(verifySeal(edited, clone(edited)).allSame, true, 'documents the limit: verifySeal compares statements only');
  assert.equal((await checkSealSelf(s)).ok, true);
  assert.equal((await checkSealSelf(edited)).ok, false);
  const noHash = clone(s); delete noHash.sealHash;
  assert.equal((await checkSealSelf(noHash)).ok, false);
});

test('S7 guards (green on base): reordered inputs and reordered report keys seal the same; swapped file indexes and unicode keys do not collide; ranAt never changes the hash', async () => {
  const a = await buildSeal({ inputs: [inp(), inp({ file: 1, sha256: H('b') })], report: { b: 1, a: { d: 2, c: 3 } }, ranAt: '2026-01-01T00:00:00' });
  const b = await buildSeal({ inputs: [inp({ file: 1, sha256: H('b') }), inp()], report: { a: { c: 3, d: 2 }, b: 1 }, ranAt: '2031-05-05T10:10:10' });
  assert.equal(a.seal.sealHash, b.seal.sealHash);
  const swapped = await buildSeal({ inputs: [inp({ file: 0, sha256: H('b') }), inp({ file: 1, sha256: H('a') })], report: { b: 1, a: { d: 2, c: 3 } } });
  assert.notEqual(a.seal.sealHash, swapped.seal.sealHash);
  assert.notEqual(canonicalJson({ '\u00e9': 1 }), canonicalJson({ 'e\u0301': 1 }), 'NFC vs NFD keys are different bytes and stay different');
});

// ---------- not-checked ledger ----------
const subjects = (l, scope) => l.entries.filter((e) => !scope || e.scope === scope);

test('L1 engine blind spots in health.blindSpots are listed even when report.blindSpots is an empty array, and object entries are kept', () => {
  const r = clone(realReport()); r.blindSpots = []; r.health.blindSpots = [{ code: 'X', what: 'Rows from a second store were not separated.', why: 'No store column.' }, 'A plain sentence limit.'];
  const l = notCheckedLedger(r, null);
  const text = JSON.stringify(l.entries);
  assert.match(text, /second store were not separated/); assert.match(text, /plain sentence limit/);
});

test('L2 engine notes and data-quality notes (both channels) are listed', () => {
  const r = clone(realReport()); r.health.notes = ['A note about the read.']; r.dataQuality = ['Quality note one.']; r.health.dataQuality = ['Quality note two.'];
  const t = JSON.stringify(notCheckedLedger(r, null).entries);
  for (const w of ['note about the read', 'Quality note one', 'Quality note two']) assert.match(t, new RegExp(w));
});

test('L3 a truncated file, collapsed duplicate rows and a non-ok reconcile are listed with no finding held', () => {
  const r = clone(realReport());
  r.findings = [];
  r.health.files[0].truncated = true; r.health.files[0].collapsedDuplicates = 4;
  r.health.files[0].reconcile = [{ settlementId: 'SYN-SET-100000', status: 'mismatch' }];
  const t = JSON.stringify(notCheckedLedger(r, null).entries);
  assert.match(t, /cut off at the row limit/); assert.match(t, /4 repeated rows were collapsed/); assert.match(t, /does not add up to its own stated total/);
});

test('L4 reliable:false and completenessChecked:false are listed as run-level entries', () => {
  const r = clone(realReport()); r.reliable = false; r.completenessChecked = false;
  const run = subjects(notCheckedLedger(r, null), 'run').map((e) => e.subject).join('|');
  assert.match(run, /not reliable|audit as a whole/); assert.match(run, /missing rows/);
});

test('L5 SKUs missing from the Fee Preview, a guessed encoding and degraded ingest items are listed', () => {
  const r = clone(realReport());
  r.health.coverage.settlementSkusMissingFromPreview = 2;
  r.health.encodings = [{ file: 0, encoding: 'windows-1252', guessed: true, bom: null, issues: [{ code: 'ENCODING_FALLBACK_1252', message: 'x' }] }];
  r.health.ingest = [{ file: 0, items: [{ code: 'DATE_AMBIGUOUS_POSTED_DATE', count: 3, text: '3 dates could mean two days.', severity: 'degraded' }, { code: 'SUMMARY_ROWS', count: 1, text: 'info only', severity: 'info' }] }];
  const t = JSON.stringify(notCheckedLedger(r, null).entries);
  assert.match(t, /2 SKUs in the settlement are not in the Fee Preview/); assert.match(t, /ENCODING_FALLBACK_1252/); assert.match(t, /3 dates could mean two days/);
  assert.doesNotMatch(t, /info only/);
});

test('L6 a file listed only in health.rejected, and a refused run, are listed', () => {
  const r = { ok: false, error: 'NO_INPUT', message: 'No settlement file was given.', findings: [], health: { rejected: [{ file: 1, error: 'ENCODING', message: 'Saved in another encoding.' }], rulesNotRun: [] }, coverage: {} };
  const l = notCheckedLedger(r, null);
  assert.match(JSON.stringify(subjects(l, 'file')), /Saved in another encoding/);
  assert.match(JSON.stringify(subjects(l, 'run')), /run was held/);
});

test('L7 a check the engine marks not run in coverage.perRule is listed even when rulesNotRun omits it; a check that examined zero rows is listed', () => {
  const r = clone(realReport()); r.health.rulesNotRun = [];
  r.coverage.perRule.find((p) => p.rule === 'D2').examined = 0;
  const rules = subjects(notCheckedLedger(r, null), 'rule');
  assert.ok(rules.some((e) => e.subject === 'D6' || e.subject === 'D9'));
  assert.ok(rules.some((e) => e.subject === 'D2' && /no rows/.test(e.reason)));
});

test('L8 an entry whose text cleans to nothing is kept under a placeholder, never dropped', () => {
  const r = clone(realReport()); r.health.rulesNotRun = [{ rules: ['\u200b\u0007'], reason: '   ' }];
  const l = notCheckedLedger(r, null);
  assert.ok(l.entries.some((e) => /could not be shown/.test(e.subject) && /no readable reason/.test(e.reason)));
});

test('L9 a thin report never reads as a clean ledger, and an unrelated empty report says it did not say what it checked', () => {
  const l = notCheckedLedger({}, null);
  assert.equal(l.complete, false);
  assert.match(notCheckedLines(l).join('\n'), /did not say|did not|Do not read/);
  const l2 = notCheckedLedger(null, null);
  assert.equal(l2.complete, false); assert.ok(l2.entries.length >= 1);
});

test('L10 CSV: hostile subjects and reasons never start a formula in any cell, and every row has three cells', () => {
  const r = clone(realReport());
  r.unchecked = ['=HYPERLINK("http://e","x")', '+1+1', '-2+3', '@SUM(A1)', '\t=1+1', ' =1', '\r=1', '\uFF1D1'].map((sku) => ({ rule: 'D1', sku, reason: '=cmd|calc' }));
  const csv = notCheckedCsv(notCheckedLedger(r, null));
  for (const line of csv.trim().split('\n').slice(1)) {
    for (const cell of line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []) {
      const c = cell.replace(/,$/, '').replace(/^"|"$/g, '');
      assert.ok(!/^\s*[=+\-@]/.test(c) || c.startsWith("'"), `live formula cell: ${c}`);
    }
  }
});

// ---------- month close ----------
const st = (id, a, b, x = {}) => ({ id, startDay: a, endDay: b, ...x });

test('M1 an id with two periods stays unusable even when a third row repeats the first period', () => {
  const r = monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-10'), st('A', '2026-10-11', '2026-10-20'), st('A', '2026-10-01', '2026-10-10')] });
  assert.equal(r.usable, 0);
  assert.ok(r.issues.some((i) => i.type === 'unusable_period' && i.id === 'A'));
});

test('M2 impossible calendar days are unusable periods, not a silent rollover or a crash', () => {
  assert.doesNotThrow(() => monthCloseReadiness({ settlements: [st('A', '2026-13-01', '2026-13-05')] }));
  const r = monthCloseReadiness({ settlements: [st('A', '2026-02-30', '2026-03-05'), st('B', '2026-04-31', '2026-05-02'), st('C', '2026-13-01', '2026-13-05')] });
  assert.equal(r.usable, 0);
  assert.equal(r.issues.filter((i) => i.type === 'unusable_period').length, 3);
  assert.equal(monthCloseReadiness({ settlements: [st('L', '2028-02-29', '2028-03-01')] }).usable, 1, 'leap day is real');
});

test('M3 an overlap names the settlement that actually covers the days, not an earlier one that ended before them', () => {
  const r = monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-05'), st('B', '2026-10-03', '2026-10-10'), st('C', '2026-10-08', '2026-10-12')] });
  const ov = r.issues.filter((i) => i.type === 'overlap');
  assert.ok(ov.some((i) => i.pair[0] === 'B' && i.pair[1] === 'C' && i.from === '2026-10-08' && i.to === '2026-10-10' && i.days === 3), JSON.stringify(ov));
  assert.ok(!ov.some((i) => i.pair.join() === 'A,C'));
});

test('M4 a month the settlements cover by date but one did not reconcile is not summarised as plain full coverage', () => {
  const r = monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-15', { reconcile: 'mismatch' }), st('B', '2026-10-16', '2026-10-31', { reconcile: 'ok' })] });
  const t = monthCloseLines(r).join('\n');
  assert.match(t, /did not reconcile/);
  assert.doesNotMatch(t, /exactly one settlement per marketplace\. This is a statement/);
});

test('M5 a file the parser refused, and a read file with no settlement in it, stay visible in the month-close', () => {
  const refused = settlementsFromParse({ ok: false, error: 'ENCODING' }, 2);
  assert.equal(refused.length, 1);
  const empty = settlementsFromParse({ ok: true, summaries: [], reconcile: [] }, 0);
  assert.equal(empty.length, 1);
  const r = monthCloseReadiness({ settlements: [...refused, ...empty, st('A', '2026-10-01', '2026-10-31')] });
  assert.equal(r.issues.filter((i) => i.type === 'unusable_period').length, 2);
  assert.equal(r.completeCoverage, false);
  assert.match(monthCloseLines(r).join('\n'), /file 3, not read/);
});

test('M6 guards (green on base): a gap across a month end is reported in both months; leap-year Feb; same-day overlap; adjacent days are not an overlap; two stores interleave without false gaps', () => {
  const g = monthCloseReadiness({ settlements: [st('A', '2026-01-20', '2026-01-27'), st('B', '2026-02-03', '2026-02-10')] });
  assert.deepEqual(g.issues.find((i) => i.type === 'gap') && [g.issues.find((i) => i.type === 'gap').from, g.issues.find((i) => i.type === 'gap').to, g.issues.find((i) => i.type === 'gap').days], ['2026-01-28', '2026-02-02', 6]);
  assert.deepEqual(g.uncovered.map((u) => u.month), ['2026-01', '2026-02']);
  const leap = monthCloseReadiness({ settlements: [st('A', '2028-02-01', '2028-02-28'), st('B', '2028-03-01', '2028-03-10')] });
  assert.equal(leap.issues.find((i) => i.type === 'gap').days, 1);
  assert.equal(monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-05'), st('B', '2026-10-05', '2026-10-09')] }).issues.find((i) => i.type === 'overlap').days, 1);
  assert.equal(monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-05'), st('B', '2026-10-06', '2026-10-09')] }).issues.length, 0);
  const two = monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-10', { marketplace: 'ES' }), st('B', '2026-10-01', '2026-10-10', { marketplace: 'DE' }), st('C', '2026-10-11', '2026-10-20', { marketplace: 'ES' })] });
  assert.equal(two.issues.filter((i) => i.type === 'gap' || i.type === 'overlap').length, 0);
  assert.equal(monthCloseReadiness({ settlements: [st('A', '2026-12-28', '2027-01-04')] }).issues[0].type, 'spans_month_end');
});

// ---------- files needed ----------
test('F1 a period that cannot be used is said so, never silently dropped', () => {
  for (const [a, b] of [['2026-10-31', '2026-10-01'], ['2026-02-30', '2026-03-05'], ['2026-10-01', '']]) {
    const c = filesNeeded({ marketplace: 'Amazon.es', periodFrom: a, periodTo: b });
    assert.equal(c.period, null);
    assert.match(filesNeededLines(c).join('\n'), /period you entered was not used/);
  }
  assert.equal(filesNeeded({ marketplace: 'Amazon.es' }).periodNote, null, 'no period given, nothing to say');
});

test('F2 two or three arbitrary letters are not a store', () => {
  for (const junk of ['xyz', 'abc', 'zzz']) { const c = filesNeeded({ marketplace: junk }); assert.equal(c.marketplace, null, junk); assert.match(c.route.line, /could not tell which Amazon store/); }
  assert.equal(filesNeeded({ marketplace: 'ES' }).marketplace, 'ES');
});

// F3: every key the engine reads from `input` is documented. Four ways to be documented: a file slot, a documented alias, a non-file input stated
// in filesNeeded().notes, or a stated key that rides in a slot's own text (asOf). Anything else fails, and the two controls below prove the checker
// still fails: an unknown key, and a stated key whose sentence has gone missing.
const F3_SLOTS = new Map([['settlements', 'settlement'], ['feePreview', 'fee_preview'], ['declared', 'declared_dimensions'], ['rulePack', 'rule_pack'], ['surcharge', 'surcharge_rate'], ['claimWindow', 'claim_window']]);
const F3_ALIAS = new Set(['settlement']); // singular alias of settlements, read in derive/load.js
const F3_STATED_IN_SLOT = new Map([['asOf', /as-of date/]]); // asOf rides in the claim_window text and selects the fee-table period
function f3Undocumented(keys, c) {
  const slotNames = new Set(c.items.map((i) => i.slot));
  const noted = new Set((c.notes ?? []).map((n) => n.key));
  const out = [];
  for (const k of keys) {
    if (F3_SLOTS.has(k)) { if (!slotNames.has(F3_SLOTS.get(k))) out.push(`slot for ${k}`); continue; }
    if (F3_ALIAS.has(k)) continue;
    if (noted.has(k)) continue;
    if (F3_STATED_IN_SLOT.has(k)) { const it = c.items.find((i) => i.slot === 'claim_window'); if (!it || !F3_STATED_IN_SLOT.get(k).test(it.what)) out.push(`the stated note for ${k} is missing from the claim_window text`); continue; }
    out.push(`no slot and no note for input.${k}`);
  }
  return out;
}
const f3EngineKeys = () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]));
  const keys = new Set();
  for (const f of walk(ROOT + 'src/engine')) for (const m of readFileSync(f, 'utf8').matchAll(/\binput\.([a-zA-Z]+)/g)) keys.add(m[1]);
  return keys;
};

test('F3 every input key the engine reads from `input` is a slot, a documented alias, a non-file note, or a stated omission', () => {
  const keys = f3EngineKeys();
  const c = filesNeeded({ marketplace: 'Amazon.es' });
  assert.deepEqual(f3Undocumented(keys, c), []);
  for (const [k] of F3_SLOTS) assert.ok(keys.has(k), `slot ${k} is no longer read by the engine`);
});

test('F3-control a key with no slot and no note still fails, and a stated key whose sentence is gone still fails', () => {
  const c = filesNeeded({ marketplace: 'Amazon.es' });
  assert.deepEqual(f3Undocumented(new Set(['ghostKey']), c), ['no slot and no note for input.ghostKey']);
  const stripped = { ...c, items: c.items.map((i) => (i.slot === 'claim_window' ? { ...i, what: 'No window text.' } : i)) };
  assert.deepEqual(f3Undocumented(new Set(['asOf']), stripped), ['the stated note for asOf is missing from the claim_window text']);
  const noNotes = { ...c, notes: [] };
  assert.deepEqual(f3Undocumented(new Set(['events']), noNotes), ['no slot and no note for input.events']);
});

// ---------- web page ----------
test('W1 office page sources: textContent only, no network or markup sinks, CSP closed, no external reference, no inline script', () => {
  const dir = ROOT + 'web/office/';
  const html = readFileSync(dir + 'index.html', 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? '';
  for (const d of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'"]) assert.ok(csp.includes(d), d);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-(inline|eval)'/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'no inline script');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'no inline handler');
  assert.doesNotMatch(html, /(href|src|action)\s*=\s*["']?(https?:)?\/\//i, 'no external reference');
  for (const f of readdirSync(dir).filter((n) => /\.js$/.test(n))) {
    const js = readFileSync(dir + f, 'utf8');
    for (const re of [/\binnerHTML\b/, /\bouterHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function/, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /\bimport\s*\(/, /EventSource/, /importScripts/, /postMessage\s*\(/, /localStorage|sessionStorage|indexedDB/]) assert.doesNotMatch(js, re, `${f}: ${re}`);
  }
});

test('W2 words the four office modules emit contain no verdict wording, on hostile input too', async () => {
  const r = clone(realReport()); r.unchecked = [{ rule: 'D1', sku: '<img src=x onerror=1>', reason: 'plain' }];
  const out = [
    ...notCheckedLines(notCheckedLedger(r, null)),
    ...monthCloseLines(monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-31')] })),
    ...monthCloseLines(monthCloseReadiness({ settlements: [st('A', '2026-10-01', '2026-10-10'), st('B', '2026-10-20', '2026-10-31')] })),
    ...filesNeededLines(filesNeeded({ marketplace: 'Amazon.es', periodFrom: '2026-10-01', periodTo: '2026-10-31' })),
    ...sealText((await seal({ report: r })).seal),
    ...verifySeal((await seal({ report: r })).seal, (await seal({ report: r })).seal).lines,
  ].join('\n');
  const BAD = [/\b(you owe|amazon owes|owed to you|guarantee[ds]?|certified|fraud|genuine|authentic|proof of|proves?\b)/i, /\b(all|every) (fees?|charges?|figures?) (is|are|were) (correct|right|fine|accurate)\b/i, /\bno (errors?|problems?|issues?) (found|detected)\b/i, /\bpassed\b|\bapproved\b|\bcompliant\b/i];
  for (const re of BAD) assert.doesNotMatch(out.replace(/does not show[^.]*\./gi, '').replace(/never says[^.]*\./gi, ''), re, String(re));
  assert.doesNotMatch(out, /<img/, 'markup from a seller value is escaped or absent');
});
