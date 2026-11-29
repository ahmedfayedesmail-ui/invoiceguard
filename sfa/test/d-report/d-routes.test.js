// One list answers "is a claim route verified for this store" (src/report/routes.js). Route artefacts (an action, an attach list,
// a claim type, a checklist) exist if and only if that list says yes. A blank or unknown marketplace answers no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VERIFIED_ROUTE_STORES, routeVerified } from '../../src/report/routes.js';
import { nextStep } from '../../src/report/next-step.js';
import { claimChecklist } from '../../src/report/claim-checklist.js';

const MARKETS = ['US', 'us', 'ES', 'DE', 'IT', 'FR', 'UK', 'GB', 'NL', 'SE', 'PL', 'BE', 'IE', 'CA', 'MX', 'JP', 'XX', '', ' ', null, undefined, 'Amazon.nl', 'Amazon.com.be', 'Amazon.es (SYNTHETIC)'];
const finding = (marketplace) => ({ id: 'D3:S', rule: 'D3', kind: 'dimension_mismatch', sku: 'S', money: null, currency: null, marketplace, claimState: 'needs_review', refs: [] });

test('the registry lists US only, as an immutable list', () => {
  assert.deepEqual([...VERIFIED_ROUTE_STORES], ['US']);
  assert.ok(Object.isFrozen(VERIFIED_ROUTE_STORES));
});
for (const m of MARKETS) {
  test(`route artefacts for marketplace ${JSON.stringify(m)} exist exactly when the registry says verified`, () => {
    const verified = routeVerified(typeof m === 'string' && /^[A-Za-z]{2,3}$/.test(m) ? m : null);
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
