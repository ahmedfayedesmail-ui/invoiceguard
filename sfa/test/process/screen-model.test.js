import test from 'node:test';
import assert from 'node:assert/strict';
import { makePlantedLog } from '../../src/process/planted.js';
import { processScreenModel, CONFORMANCE_NOTE } from '../../src/process/screen-model.js';
const { log, truth } = makePlantedLog({ seed: 5, cases: 300 });
const m = processScreenModel(log);
test('the screen model carries the synthetic label and says the expected path is ours', () => {
  assert.equal(m.ok, true); assert.match(m.label, /synthetic|made up/i); assert.equal(m.conformanceNote, CONFORMANCE_NOTE); assert.match(m.conformanceNote, /our own/);
});
test('planted slow step is the top wait, with the median the plan built', () => {
  assert.deepEqual([m.waits[0].from, m.waits[0].to], [[truth.slowStep.from], [truth.slowStep.to]]); assert.equal(m.waits[0].medianMs, truth.slowStep.medianMs); assert.equal(m.waits[0].orders, truth.cases);
});
test('planted repeats: same-moment cases counted exactly, shown as a count beside the activity', () => {
  assert.equal(m.overview.casesWithSameMomentRepeat, truth.sameMomentRepeatCases.length);
  const withRepeat = m.paths.filter((p) => p.steps.some((st) => st.some((x) => x.times > 1)));
  assert.equal(withRepeat.reduce((n, p) => n + p.cases, 0), truth.sameMomentRepeatCases.length);
  for (const p of m.paths) for (const st of p.steps) for (const x of st) assert.ok(!/ x\d/.test(x.name));
});
test('rework orders equal the planted union, and the seed makes it reproducible', () => {
  const planted = new Set([...truth.sameMomentRepeatCases, ...truth.laterRepeatCases]);
  assert.equal(m.repeats.find((r) => r.activity === 'Approved').orders, planted.size);
  assert.deepEqual(makePlantedLog({ seed: 5, cases: 300 }).truth, truth);
});
test('every figure drills to ALL of its orders and rows: the list is complete and its total equals the figure', () => {
  for (const p of m.paths) { assert.equal(p.drill.total, p.cases); assert.equal(p.drill.items.length, p.cases); }
  for (const w of m.waits) { assert.equal(w.drill.total, w.orders); assert.equal(w.drill.items.length, w.orders); assert.ok(w.drill.items.every((i) => Number.isFinite(i.waitMs))); }
  const ap = m.repeats.find((r) => r.activity === 'Approved'); assert.equal(ap.drill.items.length, ap.orders);
  assert.equal(ap.drill.items.reduce((n, i) => n + i.rows.length, 0), ap.repeats);
  assert.equal(m.paths.reduce((n, p) => n + p.drill.total, 0), truth.cases);
});
test('a wait is compared only with itself: earlier and later half medians equal an independent computation, and nothing is flagged across steps', () => {
  const ev = log.events; const start = new Map(); for (const e of ev) start.set(e.caseId, Math.min(start.get(e.caseId) ?? Infinity, e.timestamp));
  const ids = [...start].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map((x) => x[0]); const early = new Set(ids.slice(0, ids.length / 2));
  const wait = (id) => { const e = ev.filter((x) => x.caseId === id); return e.find((x) => x.activity === 'Shipped').timestamp - e.find((x) => x.activity === 'Picked').timestamp; };
  const med = (xs) => { const s = xs.sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2); };
  const w = m.waits.find((x) => x.from[0] === 'Picked' && x.to[0] === 'Shipped');
  assert.equal(w.ownHistory.earlier.medianMs, med(ids.filter((i) => early.has(i)).map(wait)));
  assert.equal(w.ownHistory.later.medianMs, med(ids.filter((i) => !early.has(i)).map(wait)));
});
import { processEvidenceHtml } from '../../src/process/evidence-file.js';
test('the process evidence file lists every order and row behind its figure, carries the synthetic banner, and has no script or outside link', () => {
  const w = m.waits.find((x) => x.from[0] === 'Picked' && x.to[0] === 'Shipped');
  const html = processEvidenceHtml({ log, fileName: 'process-demo', fingerprint: 'x'.repeat(64), rowsInFile: log.events.length, rowsRead: log.events.length, rowsRefused: 0, producedAt: '2026-12-06T00:00:00Z',
    figure: { title: 'Picked to Shipped', statement: `Median of ${w.orders} waits, one per order: ${w.medianMs} ms.`, items: w.drill.items, total: w.drill.total } });
  assert.equal((html.match(/<tr><td>\d+<\/td><td>SYN-[^<]*<\/td><td>[^<]*<\/td><td>[^<]*<\/td><td>no money line<\/td><td>[^<]*<\/td><td class="lineid"><code>ev-[0-9a-f]{64}<\/code><\/td><\/tr>/g) ?? []).length, w.orders);
  assert.ok(/Sample data\. These rows were made up/.test(html)); assert.ok(!/<script|http/i.test(html)); assert.ok(html.includes('no money line') && /Median wait: the middle value/.test(html) && /90th percentile/.test(html) && /identical event was removed/.test(html));
  assert.throws(() => processEvidenceHtml({ log, figure: { title: 't', statement: 's', items: w.drill.items.slice(0, 5), total: w.drill.total } }), /not a sample/);
  assert.ok(!processEvidenceHtml({ log, fileName: '<b>x</b>', fingerprint: 'f', rowsInFile: 1, rowsRead: 1, rowsRefused: 0, producedAt: 't', figure: { title: '<i>t</i>', statement: 's', items: [], total: 0 } }).includes('<b>x</b>'));
});
