// Per-case review only. This NEVER updates golden.json.
import { readFileSync } from 'node:fs';
import { cases, digest } from '../../test/integration/golden-cases.js';
import { execFileSync } from 'node:child_process';
const golden = JSON.parse(readFileSync(new URL('../../test/integration/golden.json', import.meta.url)));
const changes = cases().flatMap((c) => {
  const next = digest(c), old = golden[c.name];
  const fields = Object.keys(next).filter((k) => next[k] !== old[k]);
  return fields.length ? [{ name: c.name, reason: 'W3 coverage limit wording and conditional dated trailing-change note; no detector or threshold change', fields, before: old, after: next }] : [];
});
console.log(JSON.stringify({ commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), changes }, null, 2));
