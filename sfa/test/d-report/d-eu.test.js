import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { windowCandidates, windowVerdict } from '../../src/report/windows.js';
import { aprlNotice } from '../../src/report/aprl.js';
import { euLayer } from '../../src/report/eu.js';
import { EU_WINDOWS, EU_CHECKLISTS, SELLER_STRINGS, FEE_EVENTS } from '../../src/report/eu-data.js';

test('the data copies match R\'s JSON when it is in the tree', () => {
  for (const [f, v] of [['claim-windows-eu', EU_WINDOWS], ['eu-claim-checklists', EU_CHECKLISTS], ['seller-facing-strings', SELLER_STRINGS], ['fee-change-events', FEE_EVENTS]]) {
    const p = new URL(`../../docs/research/data/${f}.json`, import.meta.url);
    if (existsSync(p)) assert.deepEqual(JSON.parse(readFileSync(p, 'utf8')), v, f);
  }
});

test('SAFE-T on ES lists the 60 and the 7 day candidates; open if inside any, expired only past every one', () => {
  const c = windowCandidates('safet', 'ES');
  assert.ok(c.some((x) => x.maxDays === 60) && c.some((x) => x.maxDays === 7));
  assert.ok(c.some((x) => x.otherStore), 'the DE post is labelled as another store');
  assert.equal(windowVerdict(c.filter((x) => x.maxDays === 60 || x.maxDays === 7), '2026-10-01', '2026-10-20').state, 'possibly_open');
  assert.equal(windowVerdict(c, '2026-01-01', '2026-10-20').state, 'possibly_expired');
  assert.equal(windowVerdict(c, null, '2026-10-20').state, 'unknown');
});

test('too early is shown per candidate when minDays is not reached', () => {
  const c = [{ id: 'x', minDays: 45, maxDays: 105, anchor: 'refund_date' }];
  assert.equal(windowVerdict(c, '2026-10-10', '2026-10-20').perCandidate[0].status, 'too_early');
});

test('APRL has three states and never suggests SAFE-T for a lost or refused return after 2026-12-10', () => {
  assert.equal(aprlNotice({ aprl: true, returnDate: '2026-11-01', returnOutcome: 'lost_in_transit' }, 'ES').state, 'before');
  assert.equal(aprlNotice({ aprl: true, returnDate: '2026-12-11', returnOutcome: 'lost' }, 'ES').suggest, false);
  assert.equal(aprlNotice({ aprl: true, returnDate: '2026-12-11', returnOutcome: 'damaged' }, 'ES').suggest, true);
  assert.equal(aprlNotice({ aprl: true, returnOutcome: 'damaged' }, 'ES').suggest, false);
  assert.equal(aprlNotice({ aprl: true, returnDate: '2026-12-11' }, 'US'), null);
  assert.equal(aprlNotice({ aprl: true, returnDate: '2026-12-11' }, 'ES').singleSource, true);
});

test('ES SAFE-T gets the sourced pack, DE FBA dimensions get the single-source policy, ES does not', () => {
  const es = euLayer({ rule: 'D8', checklistId: 'us-safet-seller-fulfilled' }, 'ES').lines.join('\n');
  // Main's ruling (claims policy refusal 5): no document list, action, route or day count for a store with no Amazon page for it.
  assert.doesNotMatch(es, /^(Documents|Actions|Route|Not eligible):/m);
  const de = euLayer({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions' }, 'DE');
  assert.ok(de.flags.includes('singleSource:certifiedDimensionsDE') && /tape measure/.test(de.lines.join('\n')));
  const esd = euLayer({ rule: 'D3', checklistId: 'us-fba-fee-weight-dimensions' }, 'ES');
  assert.ok(!/tape measure/.test(esd.lines.join('\n')) && /did not find a published process/.test(esd.lines.join('\n')));
  const inb = euLayer({ checklistId: 'us-inbound-shipment-discrepancy' }, 'ES').lines.join('\n');
  assert.doesNotMatch(inb, /^Documents/m, 'no UK document list for an ES store');
});

test('blind spots name the missing EU document list and the disagreeing windows', async () => {
  const { blindSpotsOf } = await import('../../src/report/blindspots.js');
  const spots = blindSpotsOf({ findings: [{ rule: 'D3', checklistId: 'us-fba-warehouse-lost-damaged', marketplace: 'ES', claimable: true, money: 1 }, { rule: 'D8', checklistId: 'us-safet-seller-fulfilled', marketplace: 'ES', claimable: true, money: 1 }] }, {});
  const codes = spots.map((b) => b.code).join(' ');
  assert.match(codes, /EU_NO_PUBLISHED_DOCUMENT_LIST:ES/);
  assert.match(codes, /CLAIM_WINDOW_UNVERIFIED:ES:D8/);
});

test('addMonths clamps to the last day of the month (31 Aug + 6 months is 28 Feb, not 3 Mar)', async () => {
  const { addMonths } = await import('../../src/report/windows.js');
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  assert.equal(iso(addMonths(Date.parse('2026-08-31T00:00:00Z'), 6)), '2027-02-28');
  assert.equal(iso(addMonths(Date.parse('2027-08-31T00:00:00Z'), 6)), '2028-02-29');
  assert.equal(iso(addMonths(Date.parse('2026-01-15T00:00:00Z'), 6)), '2026-07-15');
  assert.equal(iso(addMonths(Date.parse('2026-11-30T00:00:00Z'), 3)), '2027-02-28');
});
test('EU window block: deadline unconfirmed, no verdict, no countdown, whatever as-of date was given (claims policy refusal 5)', () => {
  const f = { rule: 'D1', checklistId: 'us-safet-seller-fulfilled', firstDay: '2026-09-01' };
  for (const asOf of ['2026-10-20', '2027-12-31', undefined]) {
    for (const mk of ['ES', 'DE']) {
      const t = euLayer(f, mk, asOf ? { asOf } : {}).lines.join('\n');
      assert.match(t, /We have not confirmed your deadline for this claim\. Check Seller Central/, `${mk} ${asOf}: no unconfirmed-deadline sentence`);
      const first = t.search(/\d+ (calendar )?days|within \d+/i);
      assert.ok(first < 0 || t.indexOf('We have not confirmed your deadline') < first, `${mk} ${asOf}: a window is read before the unconfirmed sentence`);
      for (const l of t.split('\n').filter((x) => /\d+ (calendar )?days|within \d+/i.test(x) && !/^(Actions|Documents|Route|Not eligible|Why these windows are read this way):/.test(x))) assert.match(l, /forum post.*This is not a confirmed Amazon deadline/, `${mk} ${asOf}: a window line without its source and its weakness: ${l}`);
      assert.doesNotMatch(t, /possibly (open|expired)|compared as of|days (left|remaining)|inside at least one|past every window/i, `${mk} ${asOf}: a verdict or countdown for a deadline we have not confirmed`);
    }
  }
});
