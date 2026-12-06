// One list answers "is a claim route verified for this store" (src/report/routes.js). Route artefacts (an action, an attach list,
// a claim type, a checklist) exist if and only if that list says yes. A blank or unknown marketplace answers no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNVERIFIED_ROUTE_NOTES, VERIFIED_ROUTES, VERIFIED_ROUTE_STORES, routeVerified, hasVerifiedRoute, routeFor } from '../../src/report/routes.js';
import { nextStep } from '../../src/report/next-step.js';
import { claimChecklist } from '../../src/report/claim-checklist.js';
import { marketCode } from '../../src/report/marketplace.js';

const MARKETS = ['Amazon.com', 'US', 'us', 'ES', 'DE', 'IT', 'FR', 'UK', 'GB', 'NL', 'SE', 'PL', 'BE', 'IE', 'CA', 'MX', 'JP', 'XX', '', ' ', null, undefined, 'Amazon.nl', 'Amazon.com.be', 'Amazon.es (SYNTHETIC)'];
const finding = (marketplace) => ({ id: 'D3:S', rule: 'D3', kind: 'dimension_mismatch', sku: 'S', money: null, currency: null, marketplace, claimState: 'needs_review', refs: [] });

test('the registry lists US only, as an immutable list', () => {
  assert.deepEqual([...VERIFIED_ROUTE_STORES], ['US']);
  assert.ok(Object.isFrozen(VERIFIED_ROUTE_STORES));
});
for (const m of MARKETS) {
  test(`route artefacts for marketplace ${JSON.stringify(m)} exist exactly when the registry says verified`, () => {
    const verified = routeVerified(typeof m === 'string' ? marketCode(m) : null); // only the file's own store name is a store; a bare code is not
    const s = nextStep(finding(m), { rank: 1, fileNames: ['a'] });
    const cl = claimChecklist(finding(m), {});
    if (verified) {
      assert.ok(s.claimType && s.needs, `${m}: a verified store prints a claim type and what is attached`);
      assert.equal(cl.loaded, true, `${m}: and loads its researched checklist`);
    } else {
      assert.equal(s.claimType, null, `${m}: no claim type`);
      assert.equal(s.needs, null, `${m}: no needs line`);
      assert.deepEqual(s.attachBySeller, [], `${m}: no attach list`);
      assert.equal(cl.loaded, false, `${m}: no checklist`);
      assert.notEqual(cl.routeStatus, 'loaded', `${m}: routeStatus is not loaded`);
    }
  });
}

test('every verified store has a provenance entry in docs/ws/route-provenance.md: an Amazon https URL, a quoted sentence, a check date; and the source holds no URL', async () => {
  const { readFileSync } = await import('node:fs');
  const doc = readFileSync(new URL('../../docs/ws/route-provenance.md', import.meta.url), 'utf8');
  const src = readFileSync(new URL('../../src/report/routes.js', import.meta.url), 'utf8');
  assert.ok(!/https?:\/\//.test(src), 'routes.js holds a URL');
  assert.ok(!/\bfetch\b/i.test(src), 'routes.js uses the word fetch');
  assert.ok(Object.keys(VERIFIED_ROUTES).length > 0, 'vacuous: no verified store');
  for (const [store, e] of Object.entries(VERIFIED_ROUTES)) {
    assert.equal(e.store, store); assert.equal(e.verified, true);
    assert.match(e.sourceId ?? '', /^[A-Z]{2}-ROUTE-\d+$/, `${store}: sourceId`);
    assert.match(e.checkedOn, /^\d{4}-\d{2}-\d{2}$/, `${store}: checkedOn`);
    assert.ok(e.path && Array.isArray(e.asksFor), `${store}: path and asksFor`);
    const sec = doc.split(/^### /m).find((x) => x.includes(`sourceId: ${e.sourceId}`));
    assert.ok(sec, `${store}: no section for ${e.sourceId} in route-provenance.md`);
    assert.match(sec, /- URL: https:\/\/[a-z.-]*amazon\.[a-z.]+\//, `${store}: url on an Amazon domain`);
    const q = /- Quote: "(.+)"/.exec(sec); assert.ok(q && q[1].length > 20, `${store}: quoted sentence`);
    assert.match(sec, new RegExp(`- Checked on: ${e.checkedOn}`), `${store}: the doc date differs from the registry`);
  }
  assert.deepEqual([...VERIFIED_ROUTE_STORES], Object.keys(VERIFIED_ROUTES), 'the store list is derived from the object');
  assert.equal(hasVerifiedRoute('NL'), false); assert.equal(routeFor('NL'), null); assert.equal(routeFor(' us ').store, 'US');
  for (const [s, n] of Object.entries(UNVERIFIED_ROUTE_NOTES)) assert.ok(doc.includes(`### ${s}`) && n.sourceId, `${s}: no note in the doc`);
});

test('the notes on unverified stores never make a store verified', () => {
  for (const s of Object.keys(UNVERIFIED_ROUTE_NOTES)) { assert.equal(hasVerifiedRoute(s), false, s); assert.ok(!VERIFIED_ROUTE_STORES.includes(s), s); assert.notEqual(UNVERIFIED_ROUTE_NOTES[s].status, 'verified'); }
});
