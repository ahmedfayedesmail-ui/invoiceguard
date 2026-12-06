// The case text is what a seller pastes to Amazon. Only his claim sits between the two markers; our advice sits below the divider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';
import { PASTE_START, PASTE_END, ADVICE_START } from '../../src/report/evidence.js';

const ADVICE = /Claim state:|Filing state:|Why it is flagged:|Next step:|What to ask for:|Attach from this bundle|Timing:|Where to open this claim|Claim window|Seller Central|Act promptly|Rule [A-Z]\d|Rule: D|Fee calendar:|you can ask Amazon about|not for Amazon|Before sending, note|checklist|Not already reimbursed/i;
test('the paste block holds the claim and nothing of our advice; the advice sits below the divider', async () => {
  const base = fixture({});
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const cases = ents.filter((e) => /^case-text-\d+\.txt$/.test(e.name));
  assert.ok(cases.length, 'vacuous: no case text');
  let advised = 0;
  for (const e of cases) {
    const text = new TextDecoder().decode(e.bytes);
    const a = text.indexOf(PASTE_START); const b = text.indexOf(PASTE_END);
    assert.ok(a === 0 && b > a, `${e.name}: the paste markers are missing or out of order`);
    const paste = text.slice(a + PASTE_START.length, b);
    assert.match(paste, /What I found:/); assert.match(paste, /How it is calculated:/);
    const hit = ADVICE.exec(paste);
    assert.ok(!hit, `${e.name}: our advice "${hit?.[0]}" is inside the paste block`);
    const rest = text.slice(b + PASTE_END.length);
    if (rest.trim()) { assert.ok(rest.includes(ADVICE_START), `${e.name}: text after the paste block has no divider`); advised++; }
  }
  assert.ok(advised, 'vacuous: no case carried any advice below the divider');
});
