// R3 review of W3 (Synthetic Technical). Red-first at c5a44cc: D1 and D2 are defects found by the reviewer, D3 pins behaviour that is currently right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../../src/engine/shared.js';
import { LIMITS } from '../../src/engine/derive/coverage.js';
import { runD5 } from '../../src/engine/rules/d5-referral-rate.js';
import { rowsFor } from '../../bench/w3/d5-panel.mjs';
import { deriveSteps } from '../../src/engine/derive/steps.js';
import { coverageEl } from '../../web/ui/coverage.js';
// Same regex the existing UI/export/adversarial lints use on page and export text (journeys.ui.test.js J1, adversarial.test.js, g-quality/property/export.test.js).
const OVERCLAIM = /\bproof\b|guarantee|you are owed|you will (?:get|receive)|refund (?:is )?(?:due|owed)/i;
class Element { nodeType = 1; children = []; setAttribute() {} append(...k) { this.children.push(...k); } get textContent() { return this.children.map((x) => (x?.nodeType ? x.textContent : String(x))).join(''); } }
const withDom = (f) => { const old = globalThis.document; globalThis.document = { createElement: () => new Element() }; try { return f(); } finally { globalThis.document = old; } };

test('R3-D1 no per-rule limit sentence and no not-checked note uses overclaim words (existing lints scan the page and the exports)', () => {
  for (const [id, fn] of Object.entries(LIMITS)) for (const s of fn(DEFAULTS)) assert.doesNotMatch(s, OVERCLAIM, `${id}: ${s}`);
  const unchecked = []; const rows = Array.from({ length: 10 }, (_, i) => ({ unit: i < 8 ? 3 : 4, day: `2026-01-${String(i + 1).padStart(2, '0')}` }));
  deriveSteps({ p: { ...DEFAULTS }, unchecked, series: new Map([['R3\u0000Fee\u0000EUR\u0000Amazon.de', rows]]) });
  assert.ok(unchecked.length); for (const u of unchecked) assert.doesNotMatch(u.reason, OVERCLAIM);
});

test('R3-D2 D5 limit text must not under-claim: constant-rate cheap items can be listed with NO true change, so the text has to say so', () => {
  let flagged = 0; for (let i = 0; i < 200; i++) if (runD5({ p: { ...DEFAULTS }, all: rowsFor(104729 + i * 53, [1, 3], 15, 0) }).findings.length) flagged++;
  assert.ok(flagged > 0, 'premise: the panel lists constant-rate EUR1-3 items (measured 20/200 at rate 15, fresh seeds)');
  assert.match(LIMITS.D5(DEFAULTS).join(' '), /rate (?:has |have )?(?:not changed|did not change|stayed the same|is constant|is unchanged)|even (?:when|if) (?:nothing|the rate|no true|no real) .{0,25}chang|without (?:any )?(?:true |real )?change/i, 'D5 limit text must say a listing can appear when the true rate did not change');
});

test('R3-D3 coverage renderer: old id-keyed entries, new rule-keyed entries and object-keyed perRule all render; rule wins over id; junk entries do not throw', () => {
  const mk = (perRule) => withDom(() => coverageEl({ coverage: { perRule } }).textContent);
  const e = (k, id, extra = {}) => ({ [k]: id, label: 'Lbl ' + id, ran: true, examined: 5, flagged: 1, limits: ['limit ' + id], ...extra });
  assert.match(mk([e('id', 'D1')]), /Lbl D1: 5 examined, 1 flagged.*limit D1/);
  assert.match(mk([e('rule', 'D1')]), /Lbl D1: 5 examined, 1 flagged.*limit D1/);
  assert.match(mk({ D1: e('x', 'D1') }), /Lbl D1/);
  assert.match(mk([{ rule: 'D3', ran: false, reasonNotRun: 'why not', limits: ['lim3'] }]), /Checks skipped, and why \(1\).*why not.*lim3/);
  assert.equal((mk([{ ...e('rule', 'D1'), id: 'OLD' }]).match(/Lbl D1/g) ?? []).length, 1);
  assert.doesNotThrow(() => mk([null, 5, {}, { rule: 7, ran: true }, { rule: { a: 1 }, ran: true, examined: 1, flagged: 0 }, 'x']));
  assert.doesNotMatch(mk([{ rule: 'D1', ran: true, examined: 0, flagged: 0 }]), /NaN|undefined/);
  assert.match(mk([{ rule: 'D1', ran: true, examined: 0, flagged: 0 }]), /0 examined, 0 flagged/);
});
