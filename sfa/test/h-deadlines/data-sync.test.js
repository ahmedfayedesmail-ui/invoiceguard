// The two generated data modules must equal what the generator builds from the research files, and the calendar must agree with the rate packs.
// Imports outside sfa/ (docs/research): in an isolated copy add this file to SFA_TEST_EXCLUDE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from '../../tools/gen-deadline-data.mjs';
import { FEE_CALENDAR } from '../../src/data/fee-calendar-data.js';
import { CLAIM_WINDOW_DATA } from '../../src/data/claim-windows-data.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('D1 generated data modules are identical to a fresh build from the research files', () => {
  for (const [f, text] of Object.entries(render())) assert.equal(readFileSync(ROOT + f, 'utf8'), text, f + ' drifted: run node tools/gen-deadline-data.mjs');
});

test('D2 every candidate has a source URL, a date, text, and an anchor the data knows', () => {
  for (const w of CLAIM_WINDOW_DATA.windows) for (const c of [...w.candidates, ...(w.otherMarketplaceCandidates ?? []), ...(w.excludedCandidates ?? [])]) {
    assert.ok(c.sourceUrls?.length && c.sourceUrls.every((u) => /^https:\/\//.test(u)), w.claimType + w.marketplace);
    assert.ok(c.publishedOn && c.text, c.id);
    if (c.id) assert.ok(CLAIM_WINDOW_DATA.anchors[c.anchor], c.id + ' anchor');
    assert.ok(c.days != null || c.months != null || c.maxDays != null || c.minDays != null, c.id + ' has a length');
  }
  for (const w of CLAIM_WINDOW_DATA.windows) if (w.status === 'conflict') assert.ok(w.candidates.length >= 2, w.claimType + w.marketplace + ' conflict needs candidates');
});

test('D3 the calendar surcharge events agree with the surcharge packs (rate and start date)', () => {
  const packOf = { US: 'us', UK: 'uk', DE: 'de', FR: 'fr', IT: 'it', ES: 'es' };
  let n = 0;
  for (const ev of FEE_CALENDAR.events.filter((e) => e.feeTypes?.includes('fuel_logistics_surcharge') && typeof e.ratePct === 'number')) for (const m of ev.marketplaces) {
    if (!packOf[m]) continue;
    const pack = JSON.parse(readFileSync(ROOT + `src/rulepack/packs/${packOf[m]}/fuel-logistics-surcharge.json`, 'utf8'));
    if (m === 'US' && ev.id === '2026-05-02-0') continue; // program-specific start, not the FBA line
    assert.equal(pack.ratePct, ev.ratePct, ev.id + ' ' + m); assert.equal(pack.validFrom, ev.date, ev.id + ' ' + m); n++;
  }
  assert.ok(n >= 6);
});
