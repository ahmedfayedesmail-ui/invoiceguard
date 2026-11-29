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
test('G2 nothing outside src/gate (and the contracts that only read the field) assigns claimable, claimState or totalsByCurrency', { todo: 'OPEN (owner A): the rule files src/engine/rules/d1, d4, d5 and d6 build findings with claimable: true themselves, so the gate is not the only place that decides. Rules should propose (for example proposed: true) and the gate should set claimable, claimState and totals. Until then a new rule can ship claimable: true with no gate involved' }, () => {
  const hits = [];
  for (const f of walk(ROOT + 'src')) { const rel = f.slice(ROOT.length); if (rel.startsWith('src/gate/') || rel.startsWith('src/contracts/')) continue;
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
    for (const m of src.matchAll(/\b(claimable|claimState|totalsByCurrency)\s*[:=](?!=)/g)) hits.push(rel + ': ' + m[1]); }
  assert.deepEqual(hits, []);
});
test('G3 a rule cannot make a finding claimable on an unreliable file: a rule-supplied claimable:true is overridden by the gate', () => {
  const r = runAudit({ settlements: CASES['file total does not add up'] }); assert.ok(r.findings.length > 0); for (const f of r.findings) assert.equal(f.claimable, false, f.id);
});
test('G4 every reason code the gate emits reaches findings.csv, report.md, case text and report.json', { todo: 'waits for the gate to emit report.findings[].reasons (A, submitState) and for D\'s exports on the same tree; the check is: for each finding, for each reasons[].code, the code string appears in all four outputs' }, () => {
  const r = runAudit({ settlements: g.files }); assert.ok(r.findings.some((f) => Array.isArray(f.reasons) && f.reasons.length), 'the gate emits no reason codes yet');
});
