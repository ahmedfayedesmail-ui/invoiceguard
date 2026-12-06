// Golden reproducibility check. Computes the digest of every golden case twice in this process and compares both to test/integration/golden.json.
// Prints one JSON line. Exit 1 when a digest differs between the two runs (non-determinism) or from the committed golden. It never writes golden.json.
import { readFileSync } from 'node:fs';
import { cases, digest } from '../test/integration/golden-cases.js';
import { guard, observed } from './lib/observed.mjs';
const stored = JSON.parse(readFileSync(new URL('../test/integration/golden.json', import.meta.url), 'utf8'));
const CASES = guard(() => observed(cases().length, 'golden cases loaded'));
const once = () => Object.fromEntries(cases().map((c) => [c.name, JSON.stringify(digest(c))]));
const a = once(), b = once();
const unstable = Object.keys(a).filter((k) => a[k] !== b[k]);
const changed = Object.keys(a).filter((k) => JSON.stringify(stored[k]) !== a[k]);
const missing = Object.keys(stored).filter((k) => !(k in a));
console.log(JSON.stringify({ cases: Object.keys(a).length, unstable, changed, missing }));
process.exit(unstable.length || changed.length || missing.length ? 1 : 0);
