// Workstream G: the claims list's own contract (docs/product/forbidden-claims.fixtures.json), run as a gate
// test rather than only in the list owner's checker. The fixtures say which sentences must be flagged and
// which must pass; if our scanner and their reference disagree, that disagreement is the finding, so the
// two are compared here instead of being quietly reconciled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { check, claimsList, claimsFixtures, listMissing } from '../lib/claims-scan.mjs';

const LIST = claimsList();
const FX = claimsFixtures();

test('the claims list passes its own fixtures through this scanner', { todo: listMissing(LIST) }, async () => {
  assert.ok(existsSync(LIST) && existsSync(FX), `the list or its fixtures are not in this tree (${LIST.pathname})`);
  const { rules } = JSON.parse(readFileSync(LIST, 'utf8'));
  const fixtures = JSON.parse(readFileSync(FX, 'utf8'));

  const missed = (fixtures.mustFlag ?? []).filter((c) => !check(c.text, { rules }).some((h) => h.rule === c.rule));
  const falseFlags = (fixtures.mustPass ?? []).map((t) => [t, check(t, { rules })]).filter(([, hits]) => hits.length);

  // The fixtures must actually exercise the list, or this test proves nothing about it.
  assert.ok((fixtures.mustFlag ?? []).length >= 10, 'the fixtures carry a real must-flag set');
  assert.ok((fixtures.mustPass ?? []).length >= 5, 'and a real must-pass set');

  assert.deepEqual(missed.map((c) => `${c.rule} MISSED: ${c.text}`), [], 'every must-flag sentence is flagged by its rule');
  assert.deepEqual(falseFlags.map(([t, hits]) => `FALSE FLAG ${hits.map((h) => h.rule).join(',')}: ${t}`), [], 'every must-pass sentence passes');

  // And the reference implementation, when it is in the tree, must agree with this scanner sentence for
  // sentence. A divergence is reported, not accommodated: two readings of one list is how a policy rots.
  const ref = new URL('../../../docs/product/check-claims.mjs', import.meta.url);
  if (existsSync(ref)) {
    const { check: reference } = await import(ref.href);
    const corpus = [...(fixtures.mustFlag ?? []).map((c) => c.text), ...(fixtures.mustPass ?? [])];
    const disagree = corpus.filter((t) => {
      const mine = check(t, { rules }).map((h) => h.rule).sort().join(',');
      const theirs = reference(t).map((h) => h.rule).sort().join(',');
      return mine !== theirs;
    });
    assert.deepEqual(disagree, [], 'this scanner and the reference checker read the list the same way');
  }
});
