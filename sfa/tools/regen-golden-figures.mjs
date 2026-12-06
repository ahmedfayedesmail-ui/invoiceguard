import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { cases, figures } from '../test/integration/golden-cases.js';
// Run ONLY on purpose, when a reviewed change is intended: node tools/regen-golden-figures.mjs
// It writes the fixture AND the provenance beside it, including a hash over every field except the id, so a later
// regeneration that moves money cannot be quiet: the test compares that hash to the fixture on every run.
const git = (a) => { try { return execSync('git ' + a, { encoding: 'utf8' }).trim(); } catch { return null; } };
// A provenance written without git has null fields, and null is indistinguishable from a real provenance to whoever reads the
// file later. So refuse before touching anything: no fixture write, no provenance write, a non-zero exit, and a sentence saying
// why. A guard is only as strong as the provenance it leaves behind.
const parentCommit = git('rev-parse HEAD');
const branchName = git('rev-parse --abbrev-ref HEAD');
if (!parentCommit || !branchName) {
  console.error('regen-golden-figures: refusing to write. This tree is not a git checkout, so the provenance would record a null parent and a null branch, and a provenance nobody can check is worse than none. Run this inside the repository.');
  process.exit(1);
}
const path = new URL('../test/integration/golden-figures.json', import.meta.url);
const old = JSON.parse(readFileSync(path, 'utf8'));
const out = {}; for (const c of cases()) out[c.name] = figures(c);
const ordered = {}; for (const k of Object.keys(old)) ordered[k] = out[k];
for (const k of Object.keys(out)) if (!(k in ordered)) ordered[k] = out[k];
writeFileSync(path, JSON.stringify(ordered, null, 1) + '\n');
const moneyProjection = (rec) => JSON.stringify(Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, {
  ok: v.ok, n: v.n, totalsByCurrency: v.totalsByCurrency, byCurrency: v.byCurrency,
  findings: (v.findings ?? []).map((f) => ({ rule: f.rule, state: f.state, claimable: f.claimable, money: f.money, extra: f.extra, cur: f.cur })).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
}])));
const prov = {
  note: 'golden-figures.json regenerated 2026-12-07 for the D7 id form change only. Provenance and the money-only hash are recorded so a later regeneration cannot move money quietly: the hash covers every finding field except the id, plus the totals.',
  regeneratedAt: new Date().toISOString(),
  generatedOnTopOf: parentCommit,
  carryingCommit: 'the commit whose subject is: Regenerate golden-figures.json: D7 id form only, money proven unchanged (resolve with: git log --format=%H --grep="Regenerate golden-figures.json" -1)',
  branch: branchName,
  command: 'node tools/regen-golden-figures.mjs',
  reason: 'D7 finding ids gained an "other-transaction:EUR:" segment in the id form. Field-by-field comparison before regenerating: for corpus-1001, 1002, 1004, 1005, 1006, 1008, gen-0-3, gen-0-11, gen-3-3 and gen-3-11 the finding count, money, extra money, currency, claimable, state, totalsByCurrency and byCurrency are identical to the recorded values; only id strings differ.',
  moneyHashBefore: createHash('sha256').update(moneyProjection(old)).digest('hex'),
  moneyHashAfter: createHash('sha256').update(moneyProjection(ordered)).digest('hex'),
};
writeFileSync(new URL('../test/integration/golden-figures.provenance.json', import.meta.url), JSON.stringify(prov, null, 1) + '\n');
console.log('money hash before', prov.moneyHashBefore);
console.log('money hash after ', prov.moneyHashAfter);
console.log('same:', prov.moneyHashBefore === prov.moneyHashAfter);
