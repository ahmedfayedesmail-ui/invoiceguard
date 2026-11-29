// Red team acceptance scenarios. The controls and every scenario in FIXED must pass; a scenario id joins FIXED when its fix lands. scenarios.mjs is the red team's file and its content is pinned by redteam-pin.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from './redteam/scenarios.mjs';
import { runAudit } from '../../src/index.js';

const FIXED = new Set(['C0', 'C1', 'F3', 'F4a', 'F4b', 'F5', 'F6', 'F7', 'F8', 'F11', 'F12a', 'F12b', 'F1', 'F13', 'F2']);
for (const s of SCENARIOS) {
  const t = FIXED.has(s.id) ? test : (n, f) => test(n, { todo: 'open red-team scenario' }, f);
  t(`red team ${s.id} (finding ${s.finding}): ${s.what.slice(0, 80)}`, () => { const res = s.check(runAudit(s.build())); assert.ok(res.pass, `expected: ${s.expected}; got: ${JSON.stringify(res.got)}`); });
}
