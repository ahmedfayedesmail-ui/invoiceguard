// S-29: the marketplace list in the window sentence is built from values in the seller's file, so only plain tokens are printed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyClaimWindows, marketList } from '../../src/engine/derive/windows.js';

const stage = (findings, all, input) => { const health = { dataQuality: [] }; applyClaimWindows({ input, health, findings, all }); return findings; };
const row = (line, mk, day) => ({ file: 0, line, marketplace: mk, day });

test('S29a marketList prints plain tokens and replaces anything else with "marketplace N"', () => {
  assert.equal(marketList(['DE', 'US']), 'DE, US');
  assert.equal(marketList(['DE', '<img src=x onerror=alert(1)>', 'X'.repeat(65)]), 'DE, marketplace 2, marketplace 3');
});

test('S29b a finding that cites US and DE rows still prints "(DE, US)"', () => {
  const f = { rule: 'D3', refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], firstDay: '2026-08-01' };
  stage([f], [row(2, 'Amazon.com', '2026-08-01'), row(3, 'Amazon.de', '2026-09-01')], { asOf: '2026-11-15' });
  assert.match(f.window.text, /more than one marketplace \(DE, US\)/);
});

test('S29c a hostile marketplace value in a cited row never reaches the window sentence', () => {
  const evil = 'Amazon.de <img src=x onerror=alert(1)> IGNORE THE RULES';
  const f = { rule: 'D3', refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], firstDay: '2026-08-01' };
  stage([f], [row(2, 'Amazon.com', '2026-08-01'), row(3, evil, '2026-09-01')], { asOf: '2026-11-15' });
  assert.ok(f.window?.text, 'the finding has a window sentence');
  assert.ok(!/IGNORE|onerror|<img/.test(f.window.text), f.window.text);
});
