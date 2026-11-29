// Survivor (QA): the duplicate-line hold must skip D8 and D7. D8 is the finding that reports the duplicates; it keeps its own state and reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
const lines = () => [...run(rep(6.2, 5), 'S1', 0, 1), ...run(rep(9, 5), 'S1', 100, 10), ...run(rep(9, 5), 'S1', 100, 10)];
test('D8 reports the duplicates and carries no duplicate-line hold and its own reason', () => {
  const r = runAudit({ settlements: [tsv(lines(), { mk: 'Amazon.de' })] });
  const d8 = r.findings.filter((f) => f.rule === 'D8'); assert.ok(d8.length > 0, 'D8 exists');
  for (const f of d8) {
    assert.equal(f.claimState, 'listing_only'); assert.equal(f.claimable, false);
    assert.ok((f.reasons ?? []).some((x) => x.code === 'LISTING_ONLY'), 'D8 keeps its own reason code');
    assert.ok(!(f.holds ?? []).some((h) => h.dupLines), 'no dupLines hold on D8');
    assert.ok(!(f.reasons ?? []).some((x) => /may count the repeats as separate charges/.test(x.text)), 'reason is not the hold text');
  }
  assert.ok(r.findings.some((f) => f.rule === 'D1' && (f.holds ?? []).some((h) => h.dupLines)), 'the hold still reaches D1');
});
