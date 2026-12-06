// B1: the whole AuditReport from the chunked path is byte-identical to the string path (JSON.stringify), over the corpus and seeded synthetic files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runAudit, decodeBytes } from '../../src/index.js';
import { runAuditStream, chunksFromBytes } from '../../src/index.js';
import { synth } from '../../tools/bench/synth.js';

const enc = (s) => new TextEncoder().encode(s);
function refInput(list) { return list.map((b) => { const d = decodeBytes(b); const noted = (d.issues ?? []).length > 0 || d.guessed === true; return noted ? { name: '', text: d.text, decode: d } : d.text; }); }
async function both(list, params = {}, extra = {}, sz = 70001) {
  const a = JSON.stringify(runAudit({ settlements: refInput(list), ...extra }, params));
  const b = JSON.stringify(await runAuditStream({ settlementSources: list.map((x, i) => ({ name: '', source: chunksFromBytes(x, sz) })), ...extra }, params));
  return [a, b];
}
test('B1 audit equality: ingest corpus files one by one', async () => {
  const dir = new URL('../b-ingest/corpus/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.tsv'))) { const [a, b] = await both([readFileSync(new URL(f, dir))], {}, {}, 333); assert.equal(b, a, f); }
});
test('B1 audit equality: 24 seeded synthetic runs (profiles x seeds x chunk sizes), one and two files', async () => {
  const profs = ['mixed', 'oneSku', 'globalStep', 'manyFindings', 'oneSeries', 'longSkus']; let n = 0;
  for (let seed = 1; seed <= 4; seed++) for (const p of profs) {
    const list = [enc(synth(1500 + seed * 700, p, seed))]; const [a, b] = await both(list, {}, {}, [4099, 100003, 1 << 20][seed % 3]); assert.equal(b, a, `${p} ${seed}`); n++;
  }
  assert.equal(n, 24);
  // two files from different seeds (cross-file logic runs)
  const two = [enc(synth(1200, 'mixed', 31)), enc(synth(1200, 'mixed', 32))]; const [a, b] = await both(two); assert.equal(b, a);
});
test('B1 audit equality: non-default params and a refused file in the list', async () => {
  const good = enc(synth(2500, 'manyFindings', 5)); const bad = enc('a,b,c\n1,2,3\n');
  const [a, b] = await both([good, bad], { stepPct: 20, minRun: 3 }); assert.equal(b, a);
});
