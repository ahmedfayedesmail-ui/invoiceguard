// QA survivor: only a duplicate-line hold moves an estimate out of estimate_only. Any other hold must leave an estimate as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGate } from '../../src/gate/apply.js';
const gate = (holds) => { const f = { id: 'x', rule: 'D6', proposal: 'claim', money: 3, currency: 'EUR', rateSource: 'seller', refs: [], refsFiles: [], confidence: 'depends on your numbers', holds }; applyGate({ input: {}, health: { dataQuality: [] }, findings: [f], unchecked: [], badFiles: [], unverifiedFiles: [] }); return f; };
test('control: a seller-rate D6 with no hold is estimate_only', () => assert.equal(gate(undefined).claimState, 'estimate_only'));
test('a non-duplicate hold leaves an estimate as estimate_only', () => assert.equal(gate([{ code: 'NEEDS_REVIEW', text: 'other hold' }]).claimState, 'estimate_only'));
test('a duplicate-line hold moves an estimate to needs_review', () => { const f = gate([{ code: 'NEEDS_REVIEW', dupLines: true, text: 'dup' }]); assert.equal(f.claimState, 'needs_review'); assert.equal(f.claimable, false); });
