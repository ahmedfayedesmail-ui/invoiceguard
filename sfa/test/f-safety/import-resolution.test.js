// S8: a page whose module graph does not resolve is dead, and a suite that only runs node code stays green. This checks, without a browser,
// that every named import in a shipped web/ module is a real export of the module it points at (a dead-page tripwire), and that the
// report state module exports the filing names and none of the retired submit names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { ROOT } from './helpers.js';
const walk = (d) => (existsSync(d) ? readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
const exportsOf = (src) => {
  const out = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/g)) out.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) out.add(n); }
  return out;
};
const star = (src) => [...src.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const allExports = (file, seen = new Set()) => {
  if (seen.has(file) || !existsSync(file)) return new Set(); seen.add(file);
  const src = readFileSync(file, 'utf8'); const s = exportsOf(src);
  for (const rel of star(src)) for (const n of allExports(resolve(dirname(file), rel), seen)) s.add(n);
  return s;
};
const webJs = [...walk(ROOT + 'web'), ...walk(ROOT + 'src')].filter((f) => /\.(m?js)$/.test(f));
test('S8.1 every named import in web/ and src/ resolves to a real export (dead-page tripwire)', async () => {
  assert.ok(webJs.some((f) => f.startsWith(ROOT + 'web/')) && webJs.some((f) => f.startsWith(ROOT + 'src/')), 'no web/ or src/ modules found: a tree without the page makes this pass for nothing');
  const bad = [];
  for (const f of webJs) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(f), m[2]); if (!existsSync(target)) { bad.push(`${f.replace(ROOT, '')}: ${m[2]} does not exist`); continue; }
      const have = allExports(target);
      for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/)[0].trim(); if (!n || have.has(n)) continue;
        // the static scan misses shapes such as `export const a = 1, b = 2;`: settle by loading the module when it can be loaded (a page module that needs a browser keeps the static verdict)
        let real = null; try { real = await import(target); } catch { real = null; }
        if (!real || !(n in real)) bad.push(`${f.replace(ROOT, '')}: ${n} is not exported by ${m[2]}`); }
    }
  }
  assert.deepEqual(bad, []);
});
const scan = (src, have) => [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0].trim()).filter((n) => n && !have.has(n)));
test('S8.2 control: the checker goes red on a missing name, single-line and multi-line, and not on a present one', () => {
  const have = new Set(['present']);
  assert.deepEqual(scan("import { present } from './x.js';", have), []);
  assert.deepEqual(scan("import { present, gone } from './x.js';", have), ['gone']);
  assert.deepEqual(scan("import {\n  present,\n  gone2 as g,\n} from '../y.js';", have), ['gone2']);
});
test('S8.2b scope includes the page module claim.js and src/report/state.js when they exist', () => {
  for (const rel of ['web/ui/claim.js', 'src/report/state.js']) if (existsSync(ROOT + rel)) assert.ok(webJs.includes(ROOT + rel), rel);
});
const STATE = ROOT + 'src/report/state.js';
test('S8.3 src/report/state.js exports the filing names and none of the retired submit names', () => {
  assert.ok(existsSync(STATE), 'src/report/state.js is missing');
  const have = allExports(STATE);
  for (const n of ['FILING_STATES', 'filingStateOf', 'filingBlockersOf', 'filingBlockerCodes']) assert.ok(have.has(n), `missing export ${n}`);
  for (const n of ['SUBMIT_STATES', 'submitStateOf', 'submitBlockersOf', 'submitBlockerCodes']) assert.ok(!have.has(n), `retired export is back: ${n}`);
});
