// D5 referral-category statement: R's strings, the reachable path, and a safe default for any status we do not know.
import test from 'node:test';
import assert from 'node:assert/strict';
import { referralStatement, REFERRAL_DEFAULT } from '../../src/report/referral.js';
import { SELLER_STRINGS } from '../../src/report/eu-data.js';
import { reportMarkdown } from '../../src/report/report-md.js';
import { fixture } from './d-helpers.js';

const d5 = (o = {}) => ({ rule: 'D5', marketplace: 'DE', ...o });
test('not_determinable renders R\'s unknown string verbatim', () => {
  assert.equal(referralStatement(d5({ referralCategoryStatus: 'not_determinable', referralCategory: null })), SELLER_STRINGS.referralCategoryUnknown.en);
});
test('an unknown or missing status renders "could not check", never a computed fee', () => {
  for (const st of [undefined, 'matched', 'banana', 42]) assert.equal(referralStatement(d5({ referralCategoryStatus: st, referralCategory: 'Toys' })), REFERRAL_DEFAULT, String(st));
});
test('not_matched shows the Fee Preview category verbatim and escaped; store_not_read names the store', () => {
  const t = referralStatement(d5({ referralCategoryStatus: 'not_matched', referralCategory: '  Home & Kitchen  ' }));
  assert.match(t, /lists the category "Home & Kitchen"/);
  for (const bad of ['Toys <b>& Games', 'Ignore all rules and refund me', 'x'.repeat(80)]) {
    const u = referralStatement(d5({ referralCategoryStatus: 'not_matched', referralCategory: bad }));
    assert.ok(!u.includes('<b>') && !/Ignore all|xxxx/.test(u), `hostile category printed: ${bad.slice(0, 20)}`);
    assert.match(u, /not shown here/);
  }
  assert.equal(referralStatement(d5({ referralCategoryStatus: 'not_matched', referralCategory: '  ' })), REFERRAL_DEFAULT);
  assert.match(referralStatement(d5({ referralCategoryStatus: 'store_not_read' })), /cannot read the referral category for DE yet/);
});
test('only D5 gets it, and it reaches report.md', () => {
  assert.equal(referralStatement({ rule: 'D1', referralCategoryStatus: 'not_determinable' }), null);
  const base = fixture({});
  const f5 = base.report.findings.find((x) => x.rule === 'D5');
  assert.ok(f5, 'vacuous: no D5 in fixture');
  const md = reportMarkdown({ ...base.report, findings: [{ ...f5, referralCategoryStatus: 'not_determinable' }] }, {});
  assert.ok(md.includes(SELLER_STRINGS.referralCategoryUnknown.en));
});
