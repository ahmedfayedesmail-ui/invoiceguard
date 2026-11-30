// F: the gate as a security surface. First pass written 08:16 against A's feat/sfa-v2-a (gate moved out of the old engine; A is still changing it), repeat after A's merge.
// Runtime invariants run on whatever engine this branch has, with hostile and broken inputs; the static ownership check is todo until the rules stop setting claimable themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { ROOT } from './helpers.js';
const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 }] });
const hdr = g.files[0].split('\n')[0].split('\t'); const TI = hdr.indexOf('total-amount'); const CI = hdr.indexOf('currency');
const mut = (fn) => g.files.map((t, fi) => (fi !== 0 ? t : t.split('\n').map((l, i) => { if (i === 0 || !l) return l; const c = l.split('\t'); fn(c, i); return c.join('\t'); }).join('\n')));
const CASES = {
  base: g.files,
  'file total does not add up': mut((c) => { if (c[TI]) c[TI] = String(Number(c[TI]) + 5); }),
  'no readable summary total': mut((c) => { c[TI] = ''; }),
  'two currencies in one file': mut((c, i) => { if (i % 2) c[CI] = 'GBP'; }),
  'unknown currency code': mut((c, i) => { if (i % 3 === 0) c[CI] = 'ZZZ'; }),
  'currency toString': mut((c, i) => { if (i % 3 === 0) c[CI] = 'toString'; }),
};
const cents = (x) => Math.round(Number(x) * 100);

for (const [label, files] of Object.entries(CASES)) {
  test(`G1 gate invariants hold for: ${label}`, () => {
    const r = runAudit({ settlements: files, claimWindow: { days: 60, asOf: '2026-10-20', source: 'seller note' } }); assert.equal(r.ok, true);
    const sums = Object.create(null);
    for (const f of r.findings) {
      assert.equal(typeof f.claimable, 'boolean', f.id);
      if (f.claimState !== undefined) assert.equal(f.claimable, f.claimState === 'claimable', f.id + ': claimable disagrees with claimState');
      if (f.claimable) {
        assert.ok(!f.unreliable && !f.unverified, f.id + ': claimable although its file is unreliable or unverified'); assert.ok(Number.isFinite(f.money) && f.currency, f.id + ': claimable without finite money and currency');
        assert.ok(f.rule !== 'D9' && f.evidenceClass !== 'estimate', f.id + ': an estimate is claimable'); sums[f.currency] = (sums[f.currency] ?? 0) + cents(f.money);
      }
      if (f.rule === 'D9' || f.evidenceClass === 'estimate') assert.ok(f.money == null && !f.claimable, f.id + ': estimate carries money or is claimable');
    }
    const tot = r.totalsByCurrency ?? {}; const keys = new Set([...Object.keys(sums), ...Object.keys(tot)]);
    for (const k of keys) assert.ok(Math.abs((sums[k] ?? 0) - cents(tot[k] ?? 0)) <= 1, `total for ${k}: findings add up to ${(sums[k] ?? 0) / 100}, report says ${tot[k]}`);
    if (!r.reliable || !r.completenessChecked) assert.deepEqual(Object.keys(tot), [], 'a file that is not reliable or not checked leaked into totals');
  });
}

const walk = (d) => readdirSync(d).flatMap((n) => { const p = d + '/' + n; return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
const FIELDS = 'claimable|claimState|claimStatus|totalsByCurrency|totals|submitState|submitBlockers|reasons';
test('G2 only src/gate writes claimable, claimState, reasons, submitState and totals: no file outside it assigns, deletes or defines them on a finding (setting them to false counts), and rule, derive and ingest code does not even name them', () => {
  const writes = [], named = [];
  for (const f of walk(ROOT + 'src')) { const rel = f.slice(ROOT.length); if (rel.startsWith('src/gate/') || rel.startsWith('src/contracts/')) continue;
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
    // writes anywhere: x.field = , delete x.field, Object.assign/defineProperty naming a field, x['field'] =
    for (const m of src.matchAll(new RegExp(`\\.\\s*(${FIELDS})\\s*(\\+|-)?=(?!=)|\\bdelete\\s+[\\w$.\\[\\]]*\\.(${FIELDS})\\b|\\[\\s*['"](${FIELDS})['"]\\s*\\]\\s*=(?!=)|\\b(Object\\.assign|defineProperty|defineProperties|setPrototypeOf)\\s*\\([^)]*\\b(${FIELDS})\\b`, 'g'))) writes.push(rel + ': ' + m[0].slice(0, 50));
    // rules, derive, ingest, parse: no object key or variable of those names at all (a rule proposes; it never states a claim)
    if (/^src\/(engine\/|engine\.js|ingest\/|parse)/.test(rel)) for (const m of src.matchAll(new RegExp(`\\b(${'claimable|claimState|claimStatus|totalsByCurrency|submitState|submitBlockers|reasons'})\\s*[:=](?!=)`, 'g'))) named.push(rel + ': ' + m[1]);
  }
  assert.deepEqual(writes, [], 'a write outside the gate'); assert.deepEqual(named, [], 'a rule or derive file names a gate-owned field');
});
test('G2b the ownership scan can see what it guards: planted writes outside the gate are found', () => {
  const re = (f) => new RegExp(`\\.\\s*(${f})\\s*(\\+|-)?=(?!=)|\\bdelete\\s+[\\w$.\\[\\]]*\\.(${f})\\b|\\[\\s*['"](${f})['"]\\s*\\]\\s*=(?!=)`);
  for (const code of ['f.claimable = true', 'f.claimable = false', "f['claimState'] = 'claimable'", 'delete f.reasons', 'x.totals = y', 'f.submitState = "ready"']) assert.ok(re(FIELDS).test(code), code);
  assert.ok(!re(FIELDS).test('if (f.claimable === true) go()'), 'a read must not be flagged');
});
test('G3 a rule cannot make a finding claimable on an unreliable file: a rule-supplied claimable:true is overridden by the gate', () => {
  const r = runAudit({ settlements: CASES['file total does not add up'] }); assert.ok(r.findings.length > 0); for (const f of r.findings) assert.equal(f.claimable, false, f.id);
});
// G4/G5 need the gate's finding.reasons (A) and D's exports on the same tree; on a tree without both they are todo.
const HAVE_REPORT = existsSync(ROOT + 'src/report/index.js'); const GATE_EMITS = existsSync(ROOT + 'src/gate/apply.js') && /\breasons\b/.test(readFileSync(ROOT + 'src/gate/apply.js', 'utf8'));
const WAIT4 = !HAVE_REPORT ? 'waits for src/report (D)' : !GATE_EMITS ? 'waits for the gate to emit finding.reasons (A)' : false;
const FAULTS = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 }];
const gg = generate({ seed: 41, periodDays: 56, faults: FAULTS });
const fullInput = (files) => ({ settlements: files, feePreview: gg.feePreview, declared: gg.declared, surcharge: { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic input' }, claimWindow: { days: 60, asOf: '2026-10-20', source: 'seller note' } });
const ghdr = gg.files[0].split('\n')[0].split('\t'); const gT = ghdr.indexOf('total-amount');
const gmut = (fn) => gg.files.map((t, fi) => (fi !== 0 ? t : t.split('\n').map((l, i) => { if (i === 0 || !l) return l; const c = l.split('\t'); fn(c, i); return c.join('\t'); }).join('\n')));
// Case text exists only for a verified-route store (Amazon.com), by design: G4 runs on a US-store fixture so the case text exists.
const US = (files) => files.map((t) => t.replace(/Amazon\.es/g, 'Amazon.com'));
const FULL = { 'all rules': US(gg.files), 'file does not add up': US(gmut((c) => { if (c[gT]) c[gT] = String(Number(c[gT]) + 5); })), 'no summary total': US(gmut((c) => { c[gT] = ''; })) };
// The closed set of reason codes comes from the gate itself, never from a list written here (a list here drifted: HELD_CONFIDENCE_UNSPECIFIED, HELD_PACK_DERIVED and others were missing).
// Preferred source: an exported constant (GATE_REASON_CODES) in src/gate/apply.js, owned by A. Until it exists, G5a is red and the set is every code literal found in the gate's source, which cannot drift from what the gate can emit.
const GATE_SRC = existsSync(ROOT + 'src/gate/apply.js') ? readFileSync(ROOT + 'src/gate/apply.js', 'utf8') : '';
const gateMod = existsSync(ROOT + 'src/gate/apply.js') ? await import('../../src/gate/apply.js') : {};
const fromExport = gateMod.GATE_REASON_CODES ? new Set(Array.isArray(gateMod.GATE_REASON_CODES) ? gateMod.GATE_REASON_CODES : Object.values(gateMod.GATE_REASON_CODES)) : null;
const fromSource = new Set([...GATE_SRC.matchAll(/(?:code:\s*|\[\s*)'([A-Z][A-Z_]{3,})'/g)].map((m) => m[1]));
const CLOSED = fromExport ?? fromSource;
test('G5a the gate exports its reason codes as a constant, and every code literal in the gate source is in it (the closed set cannot drift from what the gate can emit)', { todo: WAIT4 }, () => {
  assert.ok(fromExport, 'src/gate/apply.js exports no GATE_REASON_CODES: request to A in docs/ws/f/REQUESTS.md S-28');
  assert.ok(fromSource.size > 5, 'the source scan found almost no codes: the scan is broken');
  assert.deepEqual([...fromSource].filter((c) => !fromExport.has(c)), [], 'codes in the gate source that the constant does not carry');
});
test('G6 an estimate_only finding carries no charge figure in money (D4 would otherwise sit next to D1 and the evidence bundle refuses to build)', { todo: WAIT4 }, () => {
  const report = runAudit(fullInput(gg.files)); // no early return: a deferral that returns early reports a PASS it did not earn
  let seen = 0;
  for (const f of report.findings) if (f.claimState === 'estimate_only') { seen++; assert.ok(!(typeof f.money === 'number' && Number.isFinite(f.money)), `${f.id}: estimate_only with money=${f.money}`); }
  // Without this the test passes on a tree where the engine sets no claimState at all, which is a pass that proves nothing.
  assert.ok(seen > 0, 'no finding carries claimState estimate_only on this tree, so this test proves nothing yet');
});
test('G4b on an unverified store (the original Amazon.es fixture) no case-text file exists, and the US control does have one', { todo: WAIT4 }, async () => {
  const R = await import('../../src/report/index.js'); const build = async (files) => R.buildBundle(runAudit(fullInput(files)), { book: new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text }))), generatedAt: '2026-11-29T05:00:00.000Z' });
  const us = await build(US(gg.files)); assert.ok(us.files.some((f) => /^case-text-\d+\.txt$/.test(f.name)), 'control: no case-text file for the verified store');
  const es = await build(gg.files); assert.deepEqual(es.files.map((f) => f.name).filter((n) => /^case-text-/.test(n)), [], 'case text exists for an unverified store');
});
for (const [label, files] of Object.entries(FULL)) {
  test(`G4 every reason code the gate emits reaches findings.csv, report.md, case text and report.json (${label})`, { todo: WAIT4 }, async () => {
    const R = await import('../../src/report/index.js'); const report = runAudit(fullInput(files)); assert.ok(report.findings.length >= 3, 'fixture should produce several findings');
    const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })).concat(gg.feePreview ? [{ source: 'fee_preview', fileName: 'fee-preview.txt', text: gg.feePreview }] : []));
    const b = await R.buildBundle(report, { book, generatedAt: '2026-11-29T05:00:00.000Z' }); const get = (n) => new TextDecoder().decode(b.files.find((f) => f.name === n).bytes);
    const csv = get('findings.csv'), md = get('report.md'), json = get('report.json'); let withCase = 0;
    const { idToken } = await import('../../src/report/text.js'); const { csvRows } = await import('./helpers.js');
    const rows = csvRows(csv).slice(1); // the bundle ranks findings its own way: find each finding's rank from findings.csv, never from array order
    report.findings.forEach((f) => { const row = rows.find((r) => r[1] === idToken(f.id, Number(r[0]))); assert.ok(row, f.id + ': not in findings.csv'); const ctf = b.files.find((x) => x.name === `case-text-${Number(row[0])}.txt`); const ct = ctf ? new TextDecoder().decode(ctf.bytes) : null; if (ct !== null) withCase++; // a finding with no route has no case text, by design (hasRouteFiles); every other surface still carries its codes
      for (const r of f.reasons) { for (const [where, text] of [['findings.csv', csv], ['case text', ct], ['report.json', json]].filter(([w]) => w !== 'case text' || ct !== null)) { // data files carry every code. The seller's case text names a held reason by its own words and never prints the held code (a reason with no words keeps its code).
          const proseHeld = where === 'case text' && String(r.code).startsWith('HELD_') && r.text && !/the code is shown so you can ask/.test(r.text);
          assert.ok(proseHeld ? text.includes(String(r.text).slice(0, 50)) && !text.includes(r.code) : text.includes(r.code), `${f.id}: reason ${r.code} missing from ${where}`); }
        // report.md is prose for the seller: the code or the gate's own text must be there, and the finding's state name must be
        assert.ok(md.includes(r.code) || md.includes(r.text) || md.includes(f.claimState), `${f.id}: reason ${r.code} is not conveyed in report.md`); } });
    assert.ok(withCase > 0, 'no finding had a case-text file, so the case-text check proved nothing');
  });
  test(`G5 no finding is unclaimable without a stated reason; reasons are from the closed set and carry text (${label})`, { todo: WAIT4 }, () => {
    const report = runAudit(fullInput(files)); const seen = new Set();
    for (const f of report.findings) { assert.ok(Array.isArray(f.reasons), f.id + ': no reasons array');
      if (f.claimState !== 'claimable') assert.ok(f.reasons.length > 0, `${f.id} is ${f.claimState} and the seller is told nothing`);
      for (const r of f.reasons) { assert.ok(CLOSED.has(r.code), 'code outside the closed set: ' + r.code); assert.ok(typeof r.text === 'string' && r.text.length > 20, r.code + ' has no text'); seen.add(r.code); }
      // One spelling of claimability: a boolean that always agrees with claimState, and no second field that could disagree with it.
      assert.equal(typeof f.claimable, 'boolean', f.id + ': claimable is not a boolean'); assert.equal(f.claimable, f.claimState === 'claimable', f.id + ': claimable and claimState disagree');
      assert.ok(!('submitState' in f) && !('submitBlockers' in f), f.id + ': a second spelling of claimability is back');
      if (f.claimable) assert.ok(Number.isFinite(f.money) && f.money > 0, f.id + ': claimable without a positive amount'); else assert.ok(!(typeof f.money === 'number' && f.money > 0 && f.claimState === 'estimate_only'), f.id + ': an estimate carries money'); }
    assert.ok(seen.size >= 1);
  });
}
