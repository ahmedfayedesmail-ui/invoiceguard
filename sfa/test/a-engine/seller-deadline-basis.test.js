import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
const BASIS = /^\d+ days from the first posted date, a window you entered\. This tool has no researched window for this kind of finding and does not know Amazon's real window\.$/;
test('A a deadline marked sellerEntered always carries the basis sentence, and windowPassed is a computed boolean', () => {
  let seen = 0;
  for (const c of cases()) { const r = runAudit(c.input); if (!r.ok) continue;
    for (const f of r.findings) { const d = f.deadline; if (!d || d.sellerEntered !== true) { assert.ok(!d || !('sellerEntered' in d) || d.sellerEntered === false); continue; }
      seen++; assert.match(d.basis, BASIS); assert.equal(typeof d.windowPassed, 'boolean'); assert.match(d.date, /^\d{4}-\d\d-\d\d$/); assert.ok(d.sourceNote); } }
  const wf = new URL('../../src/engine/derive/windows.js', import.meta.url); const producer = fs.existsSync(wf) && fs.readFileSync(wf, 'utf8').includes('sellerEntered: true');
  if (producer) assert.ok(seen > 0, 'the producer exists, so at least one case must exercise it');
});
