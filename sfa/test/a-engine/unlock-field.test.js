import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
// Every held rule and every unchecked SKU carries engine-authored whatWouldUnlockIt text, so the report never falls back to a generic sentence.
test('A every rulesNotRun and unchecked push names what would unlock it (static scan)', () => {
  const bad = [];
  for (const d of ['rules/', 'derive/']) { const dir = new URL('../../src/engine/' + d, import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) for (const [i, l] of readFileSync(new URL(f, dir), 'utf8').split('\n').entries()) {
      for (const m of l.matchAll(/(rulesNotRun|unchecked)\.push\((\{.*?\})\)/g)) if (!/whatWouldUnlockIt/.test(m[2]) && !/\.\.\./.test(m[2])) bad.push(`${d}${f}:${i + 1}`); } }
  assert.deepEqual(bad, []);
});
test('A held rules in a real run carry whatWouldUnlockIt', () => {
  const g = generate({ seed: 3, faults: [] });
  const r = runAudit({ settlements: g.files });
  const held = [...r.health.rulesNotRun, ...(r.unchecked ?? [])]; assert.ok(held.length >= 2);
  for (const h of held) assert.ok(typeof h.whatWouldUnlockIt === 'string' && h.whatWouldUnlockIt.length > 10, JSON.stringify(h).slice(0, 120));
  assert.ok(r.health.rulesNotRun.some((n) => n.rules.includes('D3') && n.rules.includes('D4') && /Fee Preview/.test(n.whatWouldUnlockIt)));
});
