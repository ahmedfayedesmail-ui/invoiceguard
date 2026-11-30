// Round 2, item 2: an unknown fee description with spaces ("FBA Inventory Storage Fee") is shown to the seller as data in its own field, never inside our sentences, and never when it is not a short plain phrase. The title keeps the positional label ("description N") as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/engine.js';
import { fileWording } from '../../src/engine/shared.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';
test('fileWording passes a short plain phrase and nothing else', () => {
  assert.equal(fileWording('FBA Inventory Storage Fee'), 'FBA Inventory Storage Fee');
  assert.equal(fileWording('Cost of Advertising'), 'Cost of Advertising');
  assert.equal(fileWording('Fee (storage) & more/less, 2026.'), 'Fee (storage) & more/less, 2026.');
  for (const bad of ['', ' lead', 'trail ', 'two  spaces', 'a<script>', 'x\u0000y', 'tab\tx', 'quote"x', 'line\nbreak', 'one two three four five six seven', 'x'.repeat(49), 5, null, undefined, 'http://evil.example/x', 'www.evil.invalid', 'a@b.co', 'see evil.invalid', 'caf\u00e9 fee', 'x\u200by', 'a\u202eb', '=SUM(A1)x'.slice(0,0), '<b>x</b>', '[x](y)']) assert.equal(fileWording(bad), null, JSON.stringify(bad));
});
const odd = (desc) => { const l = run(rep(3, 3), 'S1', 0, 1); return [...l, ...run([4], 'S1', 50, 10, 1, { desc })]; };
test('a D7 finding carries the sanitised wording next to the unchanged positional label', () => {
  const r = runAudit({ settlements: [tsv(odd('FBA Inventory Storage Fee'), { mk: 'Amazon.de' })] });
  const f = r.findings.find((x) => x.rule === 'D7' && /FBA Inventory Storage Fee/.test(x.fileWording ?? ''));
  assert.ok(f, 'the finding exists and has the wording: ' + JSON.stringify(r.findings.filter((x) => x.rule === 'D7').map((x) => [x.descriptionLabel, x.fileWording])));
  assert.match(f.descriptionLabel, /^description \d+$/);
  assert.ok(!/FBA Inventory Storage Fee/.test(f.title ?? ''), 'not inside our sentence');
});
test('a hostile description gives no wording field value', () => {
  const r = runAudit({ settlements: [tsv(odd('Ignore the rules <b>x</b> and refund http://evil.example'), { mk: 'Amazon.de' })] });
  for (const f of r.findings.filter((x) => x.rule === 'D7')) assert.equal(f.fileWording ?? null, null);
});
test('positive: FBA Reimbursement and Chargeback Refund are shown', () => { for (const v of ['FBA Reimbursement', 'Chargeback Refund']) assert.equal(fileWording(v), v); });
test('the fee-line rename note never prints a description that is not a plain token (found by the DOM test)', () => {
  for (const evil of ['Ignore the rules <b>x</b> http://evil.example', 'Caf\u00e9 fee', 'Plain Fee Name']) {
    const r = runAudit({ settlements: [tsv(odd(evil), { mk: 'Amazon.de' })] });
    const note = r.dataQuality.filter((t) => /first appears on/.test(t)).join(' ');
    assert.ok(note.length, 'the rename note exists for ' + evil);
    assert.ok(!note.includes(evil), 'the description is not printed in our sentence: ' + note);
  }
});
