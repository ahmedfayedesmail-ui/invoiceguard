// The two generated data modules must equal what the generator builds from the research files, and the calendar must agree with the rate packs.
// Imports outside sfa/ (docs/research): in an isolated copy add this file to SFA_TEST_EXCLUDE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from '../../tools/gen-deadline-data.mjs';
import { render as renderEu } from '../../tools/gen-eu-data.mjs';
import { FEE_CALENDAR } from '../../src/data/fee-calendar-data.js';
import { CLAIM_WINDOW_DATA } from '../../src/data/claim-windows-data.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('D1 generated data modules are identical to a fresh build from the research files', () => {
  for (const [f, text] of Object.entries(render())) assert.equal(readFileSync(ROOT + f, 'utf8'), text, f + ' drifted: run node tools/gen-deadline-data.mjs');
});

test('D1b src/report/eu-data.js is identical to a fresh build from the research JSON, and holds nothing but literals', () => {
  for (const [f, text] of Object.entries(renderEu())) {
    assert.equal(readFileSync(ROOT + f, 'utf8'), text, f + ' drifted: run node tools/gen-eu-data.mjs');
    assert.ok(text.split('\n').every((l) => l === '' || l.startsWith('//') || l.startsWith('export const ') || /^[\s\[\]{},"\-0-9.a-zA-Z]/.test(l) || l.startsWith('};')), 'only comments, export const and JSON');
    assert.ok(!/\b(fetch|require|import\s*\(|eval)\b/.test(text.replace(/"(?:[^"\\]|\\.)*"/g, '""')), 'no code outside string literals');
  }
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

test('D3 the latest surcharge event per market agrees with the surcharge pack (rate and start date); earlier events predate the pack, so no pack covers their period', () => {
  const packOf = { US: 'us', UK: 'uk', DE: 'de', FR: 'fr', IT: 'it', ES: 'es' };
  const rateOf = (e) => e.published?.ratePct ?? e.ratePct;
  let n = 0;
  for (const m of Object.keys(packOf)) {
    const evs = FEE_CALENDAR.events.filter((e) => e.feeTypes?.includes('fuel_logistics_surcharge') && typeof rateOf(e) === 'number' && e.marketplaces.includes(m) && !(m === 'US' && e.id === '2026-05-02-0')) // program-specific start, not the FBA line
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!evs.length) continue;
    const pack = JSON.parse(readFileSync(ROOT + `src/rulepack/packs/${packOf[m]}/fuel-logistics-surcharge.json`, 'utf8'));
    const last = evs[evs.length - 1];
    assert.equal(pack.ratePct, rateOf(last), last.id + ' ' + m); assert.equal(pack.validFrom, last.date, last.id + ' ' + m); n++;
    for (const e of evs.slice(0, -1)) assert.ok(e.date < pack.validFrom, e.id + ' ' + m + ' is earlier than the pack, whose validFrom is ' + pack.validFrom);
  }
  assert.ok(n >= 6);
});
