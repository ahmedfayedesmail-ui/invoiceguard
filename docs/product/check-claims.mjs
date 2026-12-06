// Reference checker for forbidden-claims.json (schema version 2). Usage:
//   node check-claims.mjs --fixtures        run the fixtures (exit 1 on failure)
//   node check-claims.mjs FILE              flag sentences in FILE
// Contract: forbidden-claims.fixtures.json. Pure, no network.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
const LIST = JSON.parse(readFileSync(dir + 'forbidden-claims.json', 'utf8'));
const has = (s, arr) => (arr ?? []).some((x) => s.includes(x.toLowerCase()));
export const sentences = (text) => String(text).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
export function check(text, { marketplace } = {}) {
  const out = [];
  for (const sentence of sentences(text)) {
    const s = sentence.toLowerCase();
    for (const r of LIST.rules) {
      if (r.marketplaces && marketplace && !r.marketplaces.includes(marketplace)) continue;
      if (!has(s, r.strings)) continue;
      if (r.requireInSentence && !has(s, r.requireInSentence)) continue;
      if (r.exceptInSentence && has(s, r.exceptInSentence)) continue;
      out.push({ rule: r.id, sentence });
    }
  }
  return out;
}
if (process.argv[2] === '--fixtures') {
  const fx = JSON.parse(readFileSync(dir + 'forbidden-claims.fixtures.json', 'utf8'));
  let bad = 0;
  for (const c of [...fx.mustFlag, ...(fx.mustFlagScoped ?? [])]) if (!check(c.text, { marketplace: c.marketplace }).some((h) => h.rule === c.rule)) { bad++; console.log('MISSED', c.rule, c.marketplace ?? '', c.text); }
  for (const c of [...fx.mustPass.map((text) => ({ text })), ...(fx.mustPassScoped ?? [])]) { const h = check(c.text, { marketplace: c.marketplace }); if (h.length) { bad++; console.log('FALSE FLAG', h.map((x) => x.rule).join(','), c.marketplace ?? '', c.text); } }
  console.log(bad ? `${bad} failure(s)` : 'fixtures ok'); process.exit(bad ? 1 : 0);
} else if (process.argv[2]) {
  const hits = check(readFileSync(process.argv[2], 'utf8'));
  for (const h of hits) console.log(h.rule + '\t' + h.sentence);
  process.exit(hits.length ? 1 : 0);
}
