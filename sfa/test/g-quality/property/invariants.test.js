// Property tests: invariants that must hold for ANY generated input. SYNTHETIC data only.
// Replay a failure with SFA_SEED=<seed> (the failing seed is in the message). Case count: SFA_PROP_RUNS (default 150).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUTATIONS, scenarioFor, invariants, runAudit, generate, rng, makeConfig, RUNS, BASE_SEED, splitFile, cents, isNum, NEVER_CLAIMABLE } from '../harness/lib.js';
import { evidencePack } from '../../../src/export.js';
import { generate as genRaw } from '../../../gen/generate.js';

const seeds = Array.from({ length: RUNS }, (_, i) => BASE_SEED + i);
const each = (fn) => { for (const s of seeds) { try { fn(s); } catch (e) { e.message = `[seed ${s}] ${e.message}`; throw e; } } };

test('PROP-1 invariants I1-I9 hold on every random scenario (shape, no NaN, totals = sum of claimable parts, no claimable from unreliable files, refs exist for single-file findings)', () => {
  let nonTrivial = 0;
  each((s) => { const { input } = scenarioFor(s); const r = runAudit(input); const v = invariants(r, input); assert.deepEqual(v, [], v.slice(0, 5).join(' | ')); if (r.findings.length) nonTrivial++; });
  assert.ok(nonTrivial >= RUNS * 0.3, `the generator must produce findings often enough for the properties to mean something (${nonTrivial}/${RUNS})`);
});

test('PROP-2 a held state never produces a claimable amount: break one file so it no longer adds up, and nothing from that file is claimable or in a total', () => {
  let checked = 0;
  each((s) => {
    const { input } = scenarioFor(s); if (input.settlements.length < 2) return;
    const R = rng(s); const k = Math.floor(R() * input.settlements.length); const { header, rest } = splitFile(input.settlements[k]);
    const cut = rest.filter((l, i) => i === 0 || R() > 0.3); if (cut.length === rest.length) return;
    const files = input.settlements.map((t, i) => (i === k ? [header, ...cut].join('\n') + '\n' : t)); const inp = { ...input, settlements: files };
    const r = runAudit(inp); assert.equal(r.reliable, false, 'a file that does not add up must make the report not reliable');
    assert.deepEqual(invariants(r, inp), []);
    for (const f of r.findings) { const fl = new Set([...(f.refs ?? []).map((x) => x.file), ...(f.refsFiles ?? [])]); if (fl.has(k)) { assert.equal(f.claimable, false, f.id); assert.ok(f.unreliable, f.id); } }
    checked++;
  });
  assert.ok(checked >= 10, `only ${checked} cases exercised the held path`);
});

test('PROP-3 a file with no readable summary total is never claimable (completeness unchecked)', () => {
  let checked = 0;
  each((s) => {
    const { input } = scenarioFor(s); const files = input.settlements.map((t) => { const { header, rest } = splitFile(t); return [header, ...rest.slice(1)].join('\n') + '\n'; });
    const inp = { ...input, settlements: files }; const r = runAudit(inp);
    assert.equal(r.reliable, false); assert.equal(r.completenessChecked, false); assert.deepEqual(r.totalsByCurrency, {}, 'no totals without a checked file');
    for (const f of r.findings) assert.equal(f.claimable, false, f.id);
    if (r.findings.length) checked++;
  });
  assert.ok(checked >= 5);
});

test('PROP-4 rules that carry no claimable money never do, and never carry a money figure into totals (D2 D3 D7 D8 D9)', () => {
  each((s) => { const { input } = scenarioFor(s); const r = runAudit(input); for (const f of r.findings) if (NEVER_CLAIMABLE.includes(f.rule)) { assert.equal(f.claimable, false, f.id); } });
});

test('PROP-5 a healthy file (no injected fault, no noise) yields no claimable finding at all', () => {
  each((s) => { const o = makeConfig(s); const g = generate({ ...o, faults: [] }); const r = runAudit({ settlements: g.files, feePreview: g.feePreview, declared: g.declared });
    const c = r.findings.filter((f) => f.claimable); assert.deepEqual(c.map((f) => f.id), [], 'false claimable on a healthy file'); assert.deepEqual(r.totalsByCurrency, {}); });
});

test('PROP-6 the claimable D1 money never exceeds what the generator injected (no overstated number), and a SKU with no injected step never gets a claimable D1', () => {
  each((s) => { const { g, input } = scenarioFor(s); const r = runAudit(input);
    const truth = {}; for (const l of g.ledger) if (l.kind === 'fee_step') truth[l.sku] = (truth[l.sku] ?? 0) + l.money;
    for (const f of r.findings) if (f.rule === 'D1' && f.claimable) { assert.ok(f.sku in truth, `claimable D1 for ${f.sku} but no step was injected there`); assert.ok(f.money <= truth[f.sku] * 1.01 + 0.05, `${f.id} claims ${f.money}, injected ${truth[f.sku]}`); } });
});

test('PROP-7 deterministic: the same input twice gives deep-equal output; uploading the files in another order gives the same reliability and the same totals (finding ids and first dates: open bug B3)', () => {
  each((s) => { const { input } = scenarioFor(s); const a = runAudit(input), b = runAudit(input); assert.deepEqual(a, b);
    if (input.settlements.length > 1) { const rev = runAudit({ ...input, settlements: [...input.settlements].reverse() }); assert.equal(rev.reliable, a.reliable); assert.deepEqual(rev.totalsByCurrency, a.totalsByCurrency, 'file order changed the totals'); } });
});

test('PROP-8 totals by currency never mix currencies: a second currency file adds its own key and leaves the first total unchanged', () => {
  let n = 0;
  each((s) => { if (s % 5 || n >= 6) return; const A = scenarioFor(s); const gB0 = generate({ ...A.cfg, seed: s + 7777, currency: 'GBP', faults: A.cfg.faults.filter((f) => f.kind === 'fee_step') }); const gB = { ...gB0, files: gB0.files.map((t) => t.replaceAll('SYN-SET-', 'SYN-GBP-')) };
    const alone = runAudit(A.input); const both = runAudit({ ...A.input, settlements: [...A.input.settlements, ...gB.files] });
    for (const f of both.findings) assert.ok(f.currency == null || ['EUR', 'GBP'].includes(f.currency));
    assert.deepEqual(invariants(both, { ...A.input, settlements: [...A.input.settlements, ...gB.files] }), []);
    assert.deepEqual(both.totalsByCurrency.EUR, alone.totalsByCurrency.EUR, 'EUR total changed when a GBP file was added'); n++; });
  assert.ok(n >= 1);
});

test('PROP-9 held rule pack: any pack missing a required field, or expired, never produces a D9 finding and never throws', () => {
  const PACK = { id: 'p', label: 'SYNTHETIC', source: 'synthetic fixture', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.es', tiers: [{ name: 'Small', maxSides: [20, 15, 5], maxWeightKg: 0.5 }] };
  const fields = Object.keys(PACK); const R = rng(BASE_SEED);
  each((s) => { const { input } = scenarioFor(s); const p = { ...PACK }; const f = fields[Math.floor(R() * fields.length)]; const how = Math.floor(R() * 4);
    if (how === 0) delete p[f]; else if (how === 1) p[f] = null; else if (how === 2) p[f] = ''; else p.expiresOn = '2020-01-01';
    const r = runAudit({ ...input, rulePack: p, asOf: '2026-11-15' }); assert.ok(!r.findings.some((x) => x.rule === 'D9'), `field ${f} how ${how}`); assert.deepEqual(invariants(r, input), []); });
});

test('PROP-10 claim-window input never crashes the engine and never yields a negative days-left', () => {
  const R = rng(BASE_SEED + 5); const odd = [0, -1, 1, 3650, 3651, 1e9, NaN, Infinity, '30', 'abc', null, 0.5, 1e-9];
  each((s) => { const { input } = scenarioFor(s); const w = { days: odd[Math.floor(R() * odd.length)], asOf: ['2026-12-01', 'x', '', '2026-02-30', '9999-12-31'][Math.floor(R() * 5)], source: 'synthetic test input' };
    const r = runAudit({ ...input, claimWindow: w }); for (const f of r.findings) if (f.deadline) { assert.ok(!('daysLeft' in f.deadline), 'no day count is produced'); assert.ok(f.deadline.windowPassed === true || f.deadline.windowPassed === false || f.deadline.windowPassed === null); assert.ok(!Number.isNaN(Date.parse(f.deadline.date)), f.deadline.date); } });
});

test('PROP-11 money is exactly cents: every finding money figure has at most 2 decimals and the total equals the cent-sum of the claimable parts', () => {
  each((s) => { const { input } = scenarioFor(s); const r = runAudit(input);
    for (const f of r.findings) if (isNum(f.money)) assert.equal(cents(f.money) / 100, f.money, `${f.id} money ${f.money}`);
    const sum = {}; for (const f of r.findings) if (f.claimable && f.money) sum[f.currency] = (sum[f.currency] ?? 0) + cents(f.money);
    for (const [c, v] of Object.entries(r.totalsByCurrency)) assert.equal(cents(v), sum[c], `${c} total is not the cent-sum of its parts`); });
});
test('B2 (fixed by A refList, verified independently by G at 7eca9c5 and by D) every finding cites rows that exist: when a finding spans several files, each ref carries the file the row is really in', () => {
  for (const s of seeds) { const { input } = scenarioFor(s); const r = runAudit(input); const v = invariants(r, input, { open: true }).filter((x) => x.startsWith('I7')); assert.deepEqual(v, [], `[seed ${s}] ${v.slice(0, 3).join(' | ')}`); }
});

// Promoted from the open-bug registry: each of these failed until the fix landed, and now must keep passing.
test('B4 (fixed by B ingest line numbering, verified on the integrated tree) row references stay physical line numbers when the file has Windows line endings (CRLF) and a BOM', () => {
  let tested = 0;
  for (const s of seeds.slice(0, 60)) { const { input } = scenarioFor(s); const files = input.settlements.map((t) => MUTATIONS.crlfAndBom(t)); const inp = { ...input, settlements: files }; const r = runAudit(inp);
    const v = invariants(r, inp).filter((x) => x.startsWith('I7s') || x.startsWith('I7bs')); assert.deepEqual(v, [], `[seed ${s}] ${v.slice(0, 2).join(' | ')}`); tested++; }
  assert.ok(tested > 0);
});
test('B5 (fixed by B required-columns refusal, verified on the integrated tree) a settlement file with no transaction-type (or order-id) column is held, or at least never raises the claimable total: without them refunds cannot be told from orders', () => {
  let tested = 0;
  for (const s of seeds.slice(0, 40)) { const { input } = scenarioFor(s); const base = runAudit(input).totalsByCurrency.EUR ?? 0;
    for (const col of ['transaction-type', 'order-id']) { const files = input.settlements.map((t) => { const h = t.split('\n')[0].split('\t'); const k = h.indexOf(col); return t.split('\n').map((l) => l.split('\t').filter((_, i) => i !== k).join('\t')).join('\n'); });
      const r = runAudit({ ...input, settlements: files }); const now = r.totalsByCurrency?.EUR ?? 0;
      assert.ok(r.ok === false || r.reliable === false || now <= base + 0.01, `[seed ${s}] without ${col} the report is "reliable" and claims ${now} instead of ${base}`); tested++; } }
  assert.ok(tested > 0);
});
test('B6 (fixed by D report rewrite, verified on the integrated tree) the case text never prints "Calculated difference" for a finding that is not claimable (listing-only D7, estimate D4/D9, held files)', () => {
  let n = 0;
  for (const s of seeds.slice(0, 60)) { const { input } = scenarioFor(s); const r = runAudit(input);
    for (const f of r.findings) { if (f.claimable || f.money == null) continue; n++; const t = evidencePack(r, f, input.settlements).text; assert.ok(!/Calculated difference/.test(t), `[seed ${s}] ${f.id} (claimable=${f.claimable}) prints a calculated difference`); } }
  assert.ok(n > 0, 'no non-claimable finding with a money figure was generated');
});

test('B1 (fixed by A gate round 2, verified on the integrated tree) no estimate enters a claimable total: D4 is labelled "estimate-based" and must not be claimable or summed', () => {
  each((s) => { const { input } = scenarioFor(s); const r = runAudit(input); const v = invariants(r, input, { open: true }).filter((x) => x.startsWith('I10')); assert.deepEqual(v, [], v.slice(0, 3).join(' | ')); });
});

// Promoted from open-bugs.open.js: B3 and B7 were red on 4e671135 and are green from 28f1823 on (checked on both sides by the QA owner).
test('B3 file order does not change findings: uploading the same settlements newest-first gives the same finding ids (D6 first day depends on file order today)', () => {
  let tested = 0;
  for (const s of seeds) { const { input } = scenarioFor(s); if (input.settlements.length < 2) continue; const a = runAudit(input), b = runAudit({ ...input, settlements: [...input.settlements].reverse() });
    const key = (r) => r.findings.map((f) => `${f.id}|${f.money}|${f.claimable}`).sort(); assert.deepEqual(key(b), key(a), `[seed ${s}] reversed upload order changed findings`); tested++; }
  assert.ok(tested > 0);
});

test('B7 a fee line recognised as an FBA fee but not attributable to a SKU must still show its money and its count, not vanish into a blind-spot note', () => {
  // Same no-silent-loss property as no-silent-loss.test.js, one branch over: there the description is unrecognised and D7 lists it;
  // here it classifies as an FBA fee, has no SKU, and fee-lines skips it. Today the only trace is "1 FBA fee line(s) were skipped
  // because they have no SKU", which gives a count and no amount, so the seller's 9.90 is in no finding and in no total.
  const g = genRaw({ faults: [{ kind: 'other_lump', day: 28, cents: 990, desc: 'FBAPerUnitFulfillmentFee' }] });
  const r = runAudit({ settlements: g.files });
  assert.equal(r.ok, true);
  // The finding itself must carry the signed amount and the row count: a note somewhere else does not count.
  const f = r.findings.find((x) => x.netAmount === -9.9 && x.lineCount === 1);
  assert.ok(f, 'no finding carries the signed 9.90 with a line count of 1: the money is not in a finding of its own');
  assert.ok(/9\.90/.test(f.title) && /\b1 line\b/.test(f.title), `the finding's title must state the amount and the count, got: ${f.title}`);
  assert.notEqual(f.claimState, 'claimable', 'an unattributable line is listed, never claimable');
});

test('GAP-X10 a per-unit fee move between 1% and 4% and above the absolute floor is below threshold and never flagged (kills stepPct-lowering mutants; the 1.5%/0.06 case cannot because stepAbs dominates)', () => {
  const r = runAudit({ settlements: generate({ seed: 7, refundRate: 0, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 410 }] }).files }); // 3.95 -> 4.10: 3.8 percent and 0.15
  assert.ok(!r.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002'), 'a 3.8 percent move is under the 4 percent threshold and must not be flagged');
  assert.equal(r.health.coverage.belowThreshold.byCurrency.EUR.series, 1, 'it is counted as a below-threshold series');
});
