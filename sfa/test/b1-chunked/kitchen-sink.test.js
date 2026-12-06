// B1: seeded "kitchen sink" files that exercise every side counter and the post-loop steps (period, currency carry, channel, blank/short/long lines, cut last line, repeated lines).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSettlement, decodeBytes, SETTLEMENT_COLUMNS } from '../../src/ingest/index.js';
import { parseSettlementStream } from '../../src/ingest/stream-settlement.js';
import { chunksFromBytes } from '../../src/ingest/stream-source.js';
import { synth } from '../../tools/bench/synth.js';
const enc = (s) => new TextEncoder().encode(s);
const ix = Object.fromEntries(SETTLEMENT_COLUMNS.map((c, i) => [c, i]));
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const norm = (r) => { if (!r.ok) return JSON.stringify({ ok: false, error: r.error, message: r.message }); const { streaming, ...rest } = r; return JSON.stringify(rest); };
function build(seed) {
  const r = rng(seed); const lines = synth(150 + Math.floor(r() * 200), 'mixed', seed).split('\n').filter((l, i, a) => i < a.length - 1 || l !== '');
  const out = [lines[0]];
  const sum = lines[1].split('\t'); sum[ix['settlement-start-date']] = r() < 0.7 ? '2026-09-05' : ''; sum[ix['settlement-end-date']] = r() < 0.9 ? '2026-09-20' : '2026-09-01'; out.push(sum.join('\t'));
  if (r() < 0.3) { const s2 = sum.slice(); s2[ix['settlement-id']] = '9000000002'; s2[ix['total-amount']] = '1.00'; out.push(s2.join('\t')); }
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split('\t'); const x = r();
    c[ix['fulfillment-id']] = ['', 'AFN', 'MFN', 'bad!1', 'a'][Math.floor(r() * 5)];
    const y = r(); if (y < 0.1) c[ix.currency] = ''; else if (y < 0.15) c[ix.currency] = 'eur'; else if (y < 0.18) c[ix.currency] = 'USD';
    if (r() < 0.05) c[ix['posted-date']] = '2026-10-30'; if (r() < 0.03) c[ix['posted-date-time']] = 'garbage';
    out.push(x < 0.04 ? '' : x < 0.07 ? c.slice(0, 8).join('\t') : x < 0.09 ? c.join('\t') + '\tx' : x < 0.12 ? lines[i] : c.join('\t'));
    if (r() < 0.02) out.push(out[out.length - 1]);
  }
  let t = out.join('\n') + (r() < 0.5 ? '\n' : ''); if (r() < 0.25) t += '\n\n'; if (r() < 0.25) t += 'a\tb\t'; // last line cut short
  return t;
}
test('B1 kitchen sink: 120 seeded files, parse result equals the string path at three chunk sizes', async () => {
  let ok = 0, refused = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const bytes = enc(build(seed)); const d = decodeBytes(bytes); const A = norm(parseSettlement(d.text, { decode: d }));
    for (const sz of [37, 2048, 1 << 20]) { const b = await parseSettlementStream(chunksFromBytes(bytes, sz)); assert.equal(norm(b), A, `seed ${seed} chunk ${sz}`); }
    JSON.parse(A).ok ? ok++ : refused++;
  }
  assert.ok(ok >= 60, `only ${ok} files parsed (${refused} refused): the generator must keep most files readable`);
});
test('B1 boundaries: last line with exactly header-2 / header-1 cells, blank line right after the header', async () => {
  const base = synth(60, 'mixed', 77).split('\n').filter(Boolean); const w = base[0].split('\t').length;
  const cases = [];
  for (const cells of [w - 3, w - 2, w - 1, w]) { const l = base[base.length - 1].split('\t').slice(0, cells).join('\t'); cases.push([...base.slice(0, -1), l].join('\n') + '\n'); }
  cases.push([base[0], '', ...base.slice(1)].join('\n') + '\n'); cases.push([base[0], '', '', base[1], '', ...base.slice(2)].join('\n') + '\n');
  for (const [k, t] of cases.entries()) { const bytes = enc(t); const d = decodeBytes(bytes); const A = norm(parseSettlement(d.text, { decode: d })); for (const sz of [11, 1 << 20]) assert.equal(norm(await parseSettlementStream(chunksFromBytes(bytes, sz))), A, `case ${k}`); }
});
