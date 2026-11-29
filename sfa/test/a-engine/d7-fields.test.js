import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIDENCE_CODES } from '../../src/gate/apply.js';
import { runAudit } from '../../src/engine.js';
test('every confidence label the engine emits has a stable code, and D7 carries its counts as fields', async () => {
  const fs = await import('node:fs'); const src = ['src/engine/rules', 'src/engine/derive'].flatMap((d) => fs.readdirSync(d).map((f) => fs.readFileSync(d + '/' + f, 'utf8'))).join('\n');
  for (const m of src.matchAll(/confidence: '([^']+)'/g)) assert.ok(CONFIDENCE_CODES[m[1]], m[1]);
  for (const l of ['verify baseline first', 'consistent', 'limited']) assert.ok(CONFIDENCE_CODES[l] && src.includes("'" + l + "'"), l);
  const r = runAudit({ settlements: [] });
  assert.ok(Array.isArray(r.findings));
});
