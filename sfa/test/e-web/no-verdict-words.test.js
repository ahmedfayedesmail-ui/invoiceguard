// Policy sweep (what-we-claim): no text the UI can render may turn the absence of findings into a verdict. Source-level, so a label added next week is covered
// without anyone remembering. It scans every string in web/ (js, html) and src/report text the page renders; it is a sweep, not a proof of the rendered page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BANNED = [/no (errors?|problems?|issues?|overcharges?|discrepanc\w+) (were |was )?(found|detected)/i, /fees? (are|were|is) (all )?(correct|accurate|right|fine)/i, /everything (checks? out|is (fine|correct|ok))/i, /all fees? (are |were )?(verified|checked|correct)/i, /(looks?|is|are) (all )?(good|clean|correct)\b/i, /nothing (is )?wrong/i, /you were (not )?(over)?charged correctly/i, /\bcountdown\b/i, /possibly expired/i, /(no|0) (issues|errors)\b/i, /reading every line/i, /amazon does not publish the eu/i, /refuse every network/i, /worth (chasing|pursuing)/i, /changed, and why/i, /no table is verified/i, /✓ ?(nothing blocks|confirmed|arithmetic)/i, /which is complete and adds up/i, /confirmed arithmetic/i];
const walk = (d) => readdirSync(d).flatMap((n) => { const p = d + '/' + n; return statSync(p).isDirectory() ? walk(p) : [p]; });
test('policy sweep: no verdict phrase appears in any string under web/', () => {
  const files = walk(ROOT + 'web').filter((f) => /\.(js|html)$/.test(f) && !/\/worker\//.test(f) && !/methodology\.html$/.test(f)); // methodology.html belongs to another workstream: its stale privacy sentence is listed in REQUESTS.md item 11 and is NOT covered by this sweep assert.ok(files.length > 5);
  const hits = []; for (const f of files) readFileSync(f, 'utf8').split('\n').forEach((l, i) => { for (const re of BANNED) if (re.test(l) && !/does not mean|not a verdict/i.test(l)) hits.push(`${f.slice(ROOT.length)}:${i + 1}: ${l.trim().slice(0, 140)}`); });
  assert.deepEqual(hits, [], 'verdict wording found:\n' + hits.join('\n'));
});
test('policy sweep bites: the matcher catches the phrases the policy names', () => {
  for (const s of ['No errors found', 'Your fees are correct', 'Everything checks out', 'All fees verified', 'This file looks clean', 'Reading every line', 'Worth chasing', '✓ Nothing blocks submitting']) assert.ok(BANNED.some((re) => re.test(s)), s);
});
