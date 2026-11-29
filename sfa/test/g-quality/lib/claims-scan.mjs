// The scanner behind the claims-policy sweeps (docs/product/what-we-claim.md, list in
// docs/product/forbidden-claims.json). Shared so the report half and the page half cannot drift into
// two different readings of the same list.
//
// A substring list fires on honest text as well as on claims, so the exemptions below are narrow,
// named and reasoned. Each one is evidence that the LIST needs a scope, not that the output is fine.

// The report owner's deliberate negations: "a total of zero means 'not computed', not 'nothing is wrong'".
// They are the most honest sentences in the product and must survive the sweep.
const NEGATIONS = [/not\s+['"`]nothing is wrong['"`]/gi, /does not show that nothing is wrong/gi];

const ALLOW = {
  // V5 allows its words in a sentence that also says the deadline is unconfirmed. "No deadline is known
  // from this data ... this tool does not know the real Amazon window" is the sentence the policy asks for.
  V5: /(not (known|confirmed)|unknown|unconfirmed|does not know|we have not confirmed|no deadline)/i,
  // V4's strings are about Amazon's rates; MANIFEST.txt says the evidence files are "unchanged since this
  // MANIFEST.txt was written", which is about hashes. V4 needs a scope like V5's note.
  V4: /unchanged since this MANIFEST\.txt was written/i,
};

const strip = (text) => NEGATIONS.reduce((acc, n) => acc.replace(n, ' '), text);

/** Every forbidden string in one text, for the rules that apply to a marketplace. */
export function hitsIn(text, rules, marketplaces = []) {
  const body = strip(String(text ?? '')).toLowerCase();
  const sentences = body.split(/(?<=[.!?])\s+|\n+/);
  const hits = [];
  for (const rule of rules) {
    if (rule.match === 'regex_applies_to_marketplaces' && !rule.marketplaces.some((m) => marketplaces.includes(m))) continue;
    for (const s of rule.strings ?? []) {
      const needle = String(s).toLowerCase();
      const found = sentences.some((sentence) => sentence.includes(needle) && !(ALLOW[rule.id]?.test(sentence) ?? false));
      if (found) hits.push(`${rule.id} "${s}"`);
    }
  }
  return hits;
}

export const claimsList = () => new URL('../../../docs/product/forbidden-claims.json', import.meta.url);
export const listMissing = (url) => `waits for the rules branch to land docs/product/forbidden-claims.json (feat/sfa-v2-rules); the list is the assertion and this tree does not carry it (${url.pathname})`;
