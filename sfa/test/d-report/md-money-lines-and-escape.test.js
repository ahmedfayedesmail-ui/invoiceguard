// D3/D4/D5/D6 from the second money review: every money line goes through figureFor; no raw field reaches the markdown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMarkdown } from '../../src/report/report-md.js';
import { runAudit } from '../../src/engine.js';
import { cases } from '../integration/golden-cases.js';

const rep = () => { const c = cases().find((x) => x.name.startsWith('corpus-1001')) ?? cases()[0]; const r = runAudit(c.input); assert.ok(r.ok && r.findings.length); return r; };
const withF = (o) => { const r = rep(); r.findings = [{ ...r.findings[0], ...o }]; return r; };
const lines = (md) => md.split('\n');

test('MM-1 (D3) a currency with a space, a wrong case or letters-and-digits is never printed as a figure', () => {
  for (const cur of [' JPY', 'E1', 'EURO']) { const md = reportMarkdown(withF({ money: 5, extraMoney: undefined, currency: cur, claimState: 'needs_review' })); const m = lines(md).find((l) => l.startsWith('- Money:')); assert.ok(m, cur); assert.match(m, /not shown/, cur); }
  const low = lines(reportMarkdown(withF({ money: 500, extraMoney: undefined, currency: 'jpy', claimState: 'needs_review' }))).find((l) => l.startsWith('- Money:')); assert.match(low, /500 JPY/);
});
test('MM-2 (D3) money 5 with extraMoney 6 is refused out loud, with no figure on either line', () => {
  const md = reportMarkdown(withF({ money: 5, extraMoney: 6, currency: 'EUR', claimState: 'needs_review' }));
  const m = lines(md).filter((l) => /^- (Money|Estimate):/.test(l)); assert.equal(m.length, 1); assert.match(m[0], /not shown/); assert.doesNotMatch(m[0], /5\.00|6\.00/);
});
test('MM-3 (D4) a hostile currency, rule, kind, day, units, rules-run and file name cannot start a heading, a code span or a line', () => {
  const evil = 'EUR\n# Injected heading `x`';
  const r = withF({ currency: evil, rule: evil, kind: evil, firstDay: evil, lastDay: evil, units: evil, orders: evil, claimState: 'needs_review', money: 5 });
  r.health = { ...(r.health ?? {}), rulesRun: [evil] };
  const md = reportMarkdown(r, { files: [{ name: evil, what: 'x' }] });
  assert.equal(lines(md).filter((l) => /^#+ .*Injected/i.test(l)).length, 0);
  assert.equal(lines(md).filter((l) => /^Injected/i.test(l.trim())).length, 0);
  assert.doesNotMatch(md, /`x`/);
});
