// The scanner behind the claims-policy sweeps (docs/product/what-we-claim.md; list in
// docs/product/forbidden-claims.json, schema version 2). Shared so the report half and the page half cannot
// drift into two readings of the same list.
//
// Version 2 moved the judgement to the sentence and gave rules requireInSentence and exceptInSentence, which
// is what makes "no deadline is known" honest text rather than the claim V5 refuses. There are no local
// exemptions here any more: if a rule needs a scope, the scope belongs in the list, where its owner can see
// it and the fixtures can test it.
//
// One divergence from the reference checker at docs/product/check-claims.mjs, and it is reported rather than
// copied: the list names the field `marketplaces` and the reference reads `r.appliesToMarketplaces`, so V5's
// marketplace scope never applies in the reference. This reads the field the list actually carries.

export const sentences = (text) => String(text ?? '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

const has = (s, arr) => (arr ?? []).some((x) => s.includes(String(x).toLowerCase()));

/** Every forbidden sentence in one text, with the rule that flags it. */
export function check(text, { rules, marketplace } = {}) {
  const out = [];
  for (const sentence of sentences(text)) {
    const s = sentence.toLowerCase();
    for (const r of rules ?? []) {
      const scope = r.marketplaces ?? r.appliesToMarketplaces;
      if (scope && marketplace && !scope.includes(marketplace)) continue;
      if (!has(s, r.strings)) continue;
      if (r.requireInSentence && !has(s, r.requireInSentence)) continue;
      if (r.exceptInSentence && has(s, r.exceptInSentence)) continue;
      out.push({ rule: r.id, sentence });
    }
  }
  return out;
}

/** The rule ids that fire in one text, as `V1 "the sentence"` strings, for an assertion message. */
export const hitsIn = (text, rules, marketplaces = []) => {
  const markets = marketplaces.length ? marketplaces : [undefined];
  return markets.flatMap((marketplace) => check(text, { rules, marketplace }).map((h) => `${h.rule} "${h.sentence.slice(0, 160)}"`));
};

export const claimsList = () => new URL('../../../docs/product/forbidden-claims.json', import.meta.url);
export const claimsFixtures = () => new URL('../../../docs/product/forbidden-claims.fixtures.json', import.meta.url);
export const listMissing = (url) => `waits for the rules branch to land docs/product/forbidden-claims.json (feat/sfa-v2-rules); the list is the assertion and this tree does not carry it (${url.pathname})`;
