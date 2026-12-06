// Writes test/integration/golden-baseline.json, the v2 baseline. Run ONLY on purpose, when a reviewed money or structure
// change is intended: node tools/golden-baseline.mjs
// It records provenance with the facts, because a baseline without its origin cannot be told from a regenerated one.
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { cases, baselineFacts } from '../test/integration/golden-cases.js';
import { guard, observed } from './lib/observed.mjs';

const git = (a) => { try { return execSync('git ' + a, { encoding: 'utf8' }).trim(); } catch { return null; } };
const out = {};
for (const c of cases()) out[c.name] = baselineFacts(c);
guard(() => observed(Object.keys(out).length, 'baseline cases written'));
const doc = {
  provenance: {
    note: 'v2 baseline: money, claim state and report structure per golden case, with no ids and no wording digests. golden.json is the v1 byte baseline and is left untouched.',
    generatedAt: new Date().toISOString(),
    commit: git('rev-parse HEAD'),
    branch: git('rev-parse --abbrev-ref HEAD'),
    dirty: git('status --porcelain') !== '',
    node: process.version,
    command: 'node tools/golden-baseline.mjs',
  },
  cases: out,
};
writeFileSync(new URL('../test/integration/golden-baseline.json', import.meta.url), JSON.stringify(doc, null, 1) + '\n');
console.log(Object.keys(out).length + ' baseline cases written at ' + doc.provenance.commit);
