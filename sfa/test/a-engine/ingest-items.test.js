import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
test('A ingest summary items copied into health.ingest carry no "(s)" plurals', () => {
  const r = runAudit({ settlements: generate({ seed: 3 }).files });
  const items = r.health.ingest.flatMap((x) => x.items);
  assert.ok(items.length > 0 && items.some((i) => /\d+ settlement summary (line was|lines were) used/.test(i.text ?? '')), 'summary item present, written out');
  assert.ok(!JSON.stringify(r.health.ingest).includes('(s)'));
});
