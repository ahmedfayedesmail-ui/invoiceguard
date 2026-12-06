// Wave 5.1 Phase 2: the server cannot reach the office store except through the facade. Design review item 3, made structural.
//
// Round 4 L1: the check was defeated by anything the reviewer tried. It listed one directory, read only `*.js`, and matched one
// single-quoted `from '...office/store.js'`, so serve.mjs (a `.mjs` file) importing the store directly passed, and so would a double
// quote, a subdirectory or a dynamic `import()`. A check that only catches the spelling it was written for is a comment. This one
// walks every `.js` and `.mjs` file under src/server, reads every static import, every `export ... from` and every `import()` /
// `require()` literal, resolves each specifier to a real path, and fails if any of them is the office store. G-1b proves the scanner
// itself finds the four shapes the old one missed, so this test cannot quietly degrade again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { writeDecision, writeSignoff } from '../../src/server/store-facade.js';
import { createStore } from '../../src/office/store.js';

const SERVER_DIR = new URL('../../src/server/', import.meta.url).pathname;
const STORE = resolve(SERVER_DIR, '../office/store.js');

/** Every `.js` and `.mjs` file under a directory, at any depth. */
export const modulesUnder = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) modulesUnder(p, out);
    else if (/\.m?js$/.test(e.name)) out.push(p);
  }
  return out;
};

/**
 * Every module specifier a file names: static `import ... from '…'` (single or double quoted, across lines), `export ... from '…'`,
 * a side-effect `import '…'`, and a literal `import('…')` or `require('…')`.
 */
export const specifiersIn = (text) => {
  const out = new Set();
  for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\b[\s\S]*?\bfrom\s*(['"])([^'"\n]+)\1/g)) out.add(m[2]);
  for (const m of text.matchAll(/(?:^|\n)\s*import\s*(['"])([^'"\n]+)\1/g)) out.add(m[2]);
  for (const m of text.matchAll(/\b(?:import|require)\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g)) out.add(m[2]);
  return [...out];
};

/** The files under a directory that name the office store, other than the facade. */
export const storeOffenders = (dir, target = resolve(dir, 'office/store.js')) => {
  const offenders = [];
  for (const file of modulesUnder(dir)) {
    if (file === join(dir, 'store-facade.js')) continue;
    for (const spec of specifiersIn(readFileSync(file, 'utf8'))) {
      if (!spec.startsWith('.')) continue;
      if (resolve(dirname(file), spec) === target) offenders.push(file.slice(dir.length));
    }
  }
  return offenders;
};

test('G-1 no file under src/server reaches the office store except the facade', () => {
  const offenders = storeOffenders(SERVER_DIR, STORE);
  assert.deepEqual(offenders, [], 'these server files reach the store directly: ' + offenders.join(', '));
});

test('G-1b the check itself finds the shapes the old one missed: .mjs, double quotes, a subdirectory, a dynamic import', () => {
  // A fixture tree, because a scanner is only worth what it catches. Each file is one of the four ways round the old test.
  const root = mkdtempSync(join(tmpdir(), 'sfa-graph-'));
  mkdirSync(join(root, 'nested'), { recursive: true });
  writeFileSync(join(root, 'store-facade.js'), "export const x = 1;\n");
  writeFileSync(join(root, 'plain.mjs'), 'import { createStore } from "./office/store.js";\n');
  writeFileSync(join(root, 'double.js'), 'import { createStore } from "./office/store.js";\n');
  writeFileSync(join(root, 'nested', 'deep.js'), 'import {\n  createStore,\n  toEntries,\n} from "../office/store.js";\n');
  writeFileSync(join(root, 'dynamic.js'), 'const m = await import("./office/store.js");\nconst r = require("./office/store.js");\n');
  // The fixture's own store module, so resolution is against a real path.
  mkdirSync(join(root, 'office'), { recursive: true });
  writeFileSync(join(root, 'office', 'store.js'), 'export const createStore = () => ({});\n');
  const found = storeOffenders(root).map((f) => f.replace(/\\/g, '/')).sort();
  assert.deepEqual(found, ['/double.js', '/dynamic.js', '/nested/deep.js', '/plain.mjs'], 'the scanner missed a shape: ' + found.join(', '));
});

test('G-2 the facade refuses a write with no auth context, and the store is unchanged', () => {
  const s = createStore();
  for (const auth of [undefined, null, 0, '', 'auth', [], {}]) {
    assert.throws(() => writeDecision(s, auth, { clientId: 'c1', run: {}, input: {}, at: '2026-01-01T00:00:00Z' }), /auth context|user id|organization/, 'accepted ' + JSON.stringify(auth));
    assert.throws(() => writeSignoff(s, auth, { clientId: 'c1', periodId: 'p', run: {}, action: 'sign_off', at: '2026-01-01T00:00:00Z' }), /auth context|user id|organization/);
  }
  assert.equal(Object.keys(s.decisions).length, 0);
  assert.equal(s.log.length, 0);
});

test('G-3 a facade write with an auth context reaches the store and is still authorized by the engine', () => {
  const s = createStore();
  assert.throws(() => writeDecision(s, { org: { id: 'o1', users: [{ id: 'u1' }], clients: [], grants: [], roles: [], teams: [] }, userId: 'u1' }, { clientId: 'c1', run: { ruleVersion: 'rv' }, input: { action: 'accept', reason: 'r', by: 'u1' }, at: '2026-01-01T00:00:00Z' }), /permission|client/i);
  assert.equal(Object.keys(s.decisions).length, 0, 'a write with no grant was recorded');
});
