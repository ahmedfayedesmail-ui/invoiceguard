import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';
import { readFileSync } from 'node:fs';
import { NOT_PROVE } from '../../src/engine/shared.js';
import { GATE_LIMITS, LIMITS } from '../../src/engine/derive/coverage.js';
// Seller-facing strings written by the engine and gate do not use "claimable", and do not name a conclusion in order to deny it.
const BAN = /claimable|not a claim|to claim|as a claim|does not show|not proof/i;
test('A wording: NOT_PROVE, limits and gate reason texts avoid banned phrasing', () => {
  const texts = [...Object.values(NOT_PROVE), ...GATE_LIMITS, ...JSON.stringify(LIMITS).split('","')];
  const gate = readFileSync(new URL('../../src/gate/apply.js', import.meta.url), 'utf8');
  for (const m of gate.matchAll(/(?:text|\]\s*:\s*\[[^\]]*?,)\s*[`']([^`']{12,})[`']/g)) texts.push(m[1]);
  for (const m of gate.matchAll(/^\s+\w+: \{ (?:review|estimate|listing|advisory|claim): \['[A-Z_0-9]+', '([^']+)'/gm)) texts.push(m[1]);
  for (const t of texts) assert.ok(!BAN.test(t), 'banned wording: ' + t.slice(0, 120));
  { const out = applyGate({ input: {}, health: { dataQuality: [] }, findings: [], unchecked: [], badFiles: [], unverifiedFiles: [] }); assert.ok(!BAN.test(out.totals.note), out.totals.note); assert.ok(!/claim/i.test(out.totals.note)); }
  assert.ok(GATE_LIMITS.length >= 1 && /cite the same row/.test(GATE_LIMITS[0]));
});
