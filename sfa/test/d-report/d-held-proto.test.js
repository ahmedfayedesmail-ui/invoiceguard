// A code from the gate is data. A lookup table keyed by it must never answer from Object.prototype.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heldUntilText, HELD_UNTIL_GENERIC } from '../../src/report/state.js';
import { blockerSentence } from '../../web/ui/claim.js';

const NAMES = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'];
test('heldUntilText answers a prototype name with the generic sentence, never an inherited property', () => {
  for (const c of NAMES) {
    const t = heldUntilText([c]);
    assert.equal(typeof t, 'string', c);
    assert.equal(t, HELD_UNTIL_GENERIC, `${c} must read as an unknown code`);
  }
  assert.equal(heldUntilText(['HELD_CLAIM_ATTACH']), 'you attach what the claim needs', 'a real code still has its sentence');
});
test('blockerSentence answers a prototype name with the blocker text or the fallback, never an inherited property', () => {
  for (const c of NAMES) {
    const s = blockerSentence({ code: c, text: 'own words' });
    assert.equal(s, 'own words', c);
    assert.match(blockerSentence({ code: c, text: '' }), /Something must be added/, c);
  }
});
