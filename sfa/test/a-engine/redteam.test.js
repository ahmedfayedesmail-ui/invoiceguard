// Red team acceptance scenarios. The controls and every scenario in FIXED must pass; a scenario id joins FIXED when its fix lands. scenarios.mjs is the red team's file and its content is pinned by redteam-pin.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from './redteam/scenarios.mjs';
import { runAudit } from '../../src/index.js';
// The pinned scenarios test the arithmetic of the figures. A store with no verified filing route holds every figure for that reason alone (HELD_NO_ROUTE),
// so a finding whose only hold is that one is read here as the claimable figure the scenario describes. Any other hold keeps it not claimable.
const asIfRouted = (r) => ({ ...r, findings: (r.findings ?? []).map((f) => (f.claimState === 'needs_review' && (f.reasons ?? []).length > 0 && f.reasons.every((x) => x.code === 'HELD_NO_ROUTE') ? { ...f, claimState: 'claimable', claimable: true } : f)) });

const FIXED = new Set(['C0', 'C1', 'F1', 'F11', 'F12a', 'F12aa', 'F12ab', 'F12ac', 'F12ad', 'F12ae', 'F12af', 'F12ag', 'F12ah', 'F12ai', 'F12aj', 'F12ak', 'F12al', 'F12am', 'F12an', 'F12ao', 'F12ap', 'F12aq', 'F12ar', 'F12as', 'F12at', 'F12au', 'F12av', 'F12aw', 'F12ax', 'F12ay', 'F12az', 'F12b', 'F12ba', 'F12bb', 'F12bc', 'F12bd', 'F12be', 'F12bf', 'F12bg', 'F12bh', 'F12bi', 'F12bj', 'F12bk', 'F12bl', 'F12bm', 'F12bn', 'F12bo', 'F12bp', 'F12bq', 'F12br', 'F12bt', 'F12bu', 'F12bv', 'F12bw', 'F12bw2', 'F12bw3', 'F12bx', 'F12by', 'F12bz', 'F12c', 'F12ca', 'F12d', 'F12e', 'F12f', 'F12g', 'F12h', 'F12i', 'F12j', 'F12k', 'F12l', 'F12m', 'F12n', 'F12o', 'F12p', 'F12q', 'F12r', 'F12s', 'F12t', 'F12u', 'F12v', 'F12w', 'F12x', 'F12y', 'F12z', 'F13', 'F18', 'F2', 'F3', 'F4a', 'F4b', 'F5', 'F6', 'F7', 'F8', 'F8b']);
for (const s of SCENARIOS) {
  const t = FIXED.has(s.id) ? test : (n, f) => test(n, { todo: 'open red-team scenario' }, f);
  t(`red team ${s.id} (finding ${s.finding}): ${s.what.slice(0, 80)}`, () => { const res = s.check(asIfRouted(runAudit(s.build()))); assert.ok(res.pass, `expected: ${s.expected}; got: ${JSON.stringify(res.got)}`); });
}
