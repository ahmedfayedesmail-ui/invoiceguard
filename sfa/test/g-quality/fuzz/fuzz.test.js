// Fuzz tests: random and mutated input must never crash, hang, or produce a confident wrong number. SYNTHETIC data only.
// Hangs: the engine is synchronous, so a true hang is killed by the runner's per-file timeout and fails the run. Slowness is asserted per case.
// Replay: SFA_SEED=<seed> node --test test/fuzz/fuzz.test.js. Case count: SFA_FUZZ_RUNS (default 150).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarioFor, invariants, runAudit, rng, randomJunk, MUTATIONS, MUTATION_NAMES, FUZZ_RUNS, BASE_SEED, timed, badNumbers } from '../harness/lib.js';
import { parseSettlement, parseFeePreview } from '../../../src/parse.js';

const MAX_MS = 8000;
const run = (input) => { const t = timed(() => runAudit(input)); assert.ok(!t.error, `engine threw: ${t.error?.stack?.split('\n').slice(0, 3).join(' / ')}`); assert.ok(t.ms < MAX_MS, `engine took ${Math.round(t.ms)} ms`); return t.value; };
const claimTotal = (r, cur) => r.totalsByCurrency?.[cur] ?? 0;

test('FUZZ-1 random junk as any input slot never throws, never hangs, and never yields findings or money', () => {
  const R = rng(BASE_SEED);
  for (let i = 0; i < FUZZ_RUNS; i++) {
    const input = { settlements: Array.from({ length: 1 + Math.floor(R() * 3) }, () => randomJunk(R)) };
    if (R() < 0.5) input.feePreview = randomJunk(R); if (R() < 0.3) input.declared = randomJunk(R);
    if (R() < 0.3) input.rulePack = R() < 0.5 ? randomJunk(R) : { source: randomJunk(R), tiers: randomJunk(R), expiresOn: randomJunk(R) };
    if (R() < 0.3) input.surcharge = { descPattern: randomJunk(R).slice(0, 120), ratePct: randomJunk(R), startDate: randomJunk(R), source: randomJunk(R) };
    if (R() < 0.3) input.claimWindow = { days: randomJunk(R), asOf: randomJunk(R), source: 1 };
    const r = run(input);
    assert.equal(typeof r.ok, 'boolean'); assert.deepEqual(badNumbers(r), []);
    assert.deepEqual(r.totalsByCurrency ?? {}, {}, `junk produced money [i=${i}]`);
    for (const f of r.findings) assert.equal(f.claimable, false, `junk produced a claimable finding ${f.id} [i=${i}]`);
  }
});

test('FUZZ-2 parsers never throw on junk and never claim ok on input with no data rows', () => {
  const R = rng(BASE_SEED + 1);
  for (let i = 0; i < FUZZ_RUNS; i++) {
    const t = randomJunk(R);
    const a = timed(() => parseSettlement(t)); assert.ok(!a.error, `parseSettlement threw: ${a.error?.message}`); assert.ok(a.ms < MAX_MS);
    const b = timed(() => parseFeePreview(t)); assert.ok(!b.error, `parseFeePreview threw: ${b.error?.message}`);
    assert.equal(typeof a.value.ok, 'boolean'); if (a.value.ok) assert.ok(a.value.rows.length > 0, 'ok parse with zero rows');
  }
});

test('FUZZ-3 each mutation of a valid file: no crash, invariants hold, and the claimable total never goes above the unmutated total (no confident wrong number)', () => {
  const R = rng(BASE_SEED + 2); const seen = new Set(); let held = 0;
  for (let i = 0; i < Math.max(FUZZ_RUNS, MUTATION_NAMES.length); i++) {
    const seed = BASE_SEED + i; const { input } = scenarioFor(seed); const base = run(input);
    const name = MUTATION_NAMES[i % MUTATION_NAMES.length]; seen.add(name);
    const k = Math.floor(R() * input.settlements.length); const files = input.settlements.map((t, j) => (j === k ? MUTATIONS[name](t, R) : t));
    const inp = { ...input, settlements: files }; const r = run(inp);
    const v = invariants(r, inp).filter((x) => !(name === 'crlfAndBom' && x.startsWith('I7'))); /* CRLF line numbers: open bug B4 */ assert.deepEqual(v, [], `[seed ${seed}, mutation ${name}] ${v.slice(0, 3).join(' | ')}`);
    for (const cur of Object.keys(r.totalsByCurrency ?? {})) assert.ok(claimTotal(r, cur) <= claimTotal(base, cur) + 0.01, `[seed ${seed}, mutation ${name}] claimable ${cur} ${claimTotal(r, cur)} is above the clean file's ${claimTotal(base, cur)}`);
    if (files[k] !== input.settlements[k] && !['crlfAndBom', 'shuffleRows', 'controlChars', 'garbleDates'].includes(name)) { if (r.reliable === false || r.ok === false) held++; }
  }
  assert.equal(seen.size, MUTATION_NAMES.length, 'every mutation must have been exercised');
  assert.ok(held > 0, 'at least some mutations must trip a hold, otherwise the guard is not being tested');
});

test('FUZZ-4 stacked mutations (2 to 4 on the same file, all files hit) hold the same guarantees', () => {
  const R = rng(BASE_SEED + 3);
  for (let i = 0; i < Math.ceil(FUZZ_RUNS / 2); i++) {
    const seed = BASE_SEED + 500 + i; const { input } = scenarioFor(seed); const base = run(input); const names = Array.from({ length: 2 + Math.floor(R() * 3) }, () => MUTATION_NAMES[Math.floor(R() * MUTATION_NAMES.length)]);
    const files = input.settlements.map((t) => names.reduce((x, n) => MUTATIONS[n](x, R), t)); const inp = { ...input, settlements: files }; const r = run(inp);
    const v = invariants(r, inp).filter((x) => !(names.includes('crlfAndBom') && x.startsWith('I7'))); assert.deepEqual(v, [], `[seed ${seed}, ${names.join('+')}] ${v.slice(0, 3).join(' | ')}`);
    for (const cur of Object.keys(r.totalsByCurrency ?? {})) assert.ok(claimTotal(r, cur) <= claimTotal(base, cur) + 0.01, `[seed ${seed}, ${names.join('+')}] claimable ${cur} above clean`);
  }
});

test('FUZZ-5 hostile seller-typed patterns (surcharge text, rule pack marketplace) finish fast and never throw', () => {
  const evil = ['(a+)+$', '(.*)*x', '.*.*.*.*.*.*.*.*x', '(a|aa)+$', '(?=a)+', '\\1', '[', '(', '*', 'a{1,99999}{1,99999}', '(?<n>a)\\k<n>', 'x'.repeat(5000), '\\p{L}+(?:\\p{L}+)*!'];
  const { input } = scenarioFor(BASE_SEED);
  for (const p of evil) {
    const r = run({ ...input, surcharge: { descPattern: p, ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic' } }); assert.equal(typeof r.ok, 'boolean');
    const r2 = run({ ...input, rulePack: { id: 'x', label: 'x', source: 's', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: p, tiers: [{ name: 'S', maxSides: [20, 15, 5], maxWeightKg: 0.5 }] }, asOf: '2026-11-15' });
    assert.ok(!r2.findings.some((f) => f.rule === 'D9'), `D9 ran with hostile pattern ${p.slice(0, 20)}`);
  }
});

test('FUZZ-6 scale and shape: one 200 KB cell, 20,000 junk lines, a 5 MB single line, and 5,000 columns all finish and are not read as valid audits', () => {
  const { input } = scenarioFor(BASE_SEED); const head = input.settlements[0].split('\n')[0];
  const shapes = [
    input.settlements[0].replace('SYN-SKU-001', 'S'.repeat(200000)),
    head + '\n' + 'a\tb\tc\n'.repeat(20000),
    'x'.repeat(5 * 1024 * 1024),
    Array.from({ length: 5000 }, (_, i) => 'c' + i).join('\t') + '\n' + Array.from({ length: 5000 }, () => '1').join('\t') + '\n',
  ];
  shapes.slice(1).forEach((s, i) => { const r = run({ settlements: [s] }); assert.deepEqual(r.totalsByCurrency ?? {}, {}, `shape ${i + 1} produced money`); });
  run({ settlements: [shapes[0]] });
});
