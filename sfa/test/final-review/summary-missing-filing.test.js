// Final review finding 4 (LOW): summary.js treated missing filing data as "no route for everything" without saying so.
// The case is deliberate and fail closed: with no filing data, no money is ever offered as "you can ask Amazon about"; all of it is listed as no claim route stated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from '../d-report/d-helpers.js';
import { summaryOf, deriveTotals } from '../../src/report/index.js';

test('a bundle whose totals carry no filing data never offers money as ready: all of it is no route stated, and the summary says so', () => {
  const base = fixture({});
  const s0 = summaryOf(base.report, { book: base.book, generatedAt: GEN_AT });
  const cur = Object.keys(s0.byCurrency)[0]; assert.ok(cur, 'vacuous: no currency');
  const totals = JSON.parse(JSON.stringify(deriveTotals(base.report)));
  assert.ok(totals.byCurrency?.[cur], 'the fixture exposes totals by currency');
  delete totals.byCurrency[cur].filing;
  const s = summaryOf(base.report, { book: base.book, generatedAt: GEN_AT, totals });
  const c = s.byCurrency[cur];
  assert.ok(!/you can ask Amazon about/.test(JSON.stringify(c.parts) + c.headline), 'no money is called ready when filing data is missing');
  assert.match(c.headline + JSON.stringify(c.parts), /no claim route|not stated|cannot tell you the route|No claim route/i);
});
