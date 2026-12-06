// Minimal DOM stand-in tests live engine output, not a manually invented report shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/index.js';
import { coverageEl } from '../../web/ui/coverage.js';
class Element {
  nodeType = 1; children = [];
  setAttribute() {}
  append(...kids) { this.children.push(...kids); }
  get textContent() { return this.children.map((x) => x?.nodeType ? x.textContent : String(x)).join(''); }
}
test('W3: live engine per-rule limits reach the coverage DOM', () => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => new Element() };
  try {
    const g = generate({ seed: 17, days: 14, periodDays: 14 });
    const report = runAudit({ settlements: g.files, feePreview: g.feePreview });
    const text = coverageEl(report).textContent;
    assert.match(text, /statistical candidate threshold/);
    assert.match(text, /load adjacent periods together/);
    assert.match(text, /Referral rate at a similar price/);
    assert.match(text, /Checks that ran/);
  } finally { globalThis.document = old; }
});
