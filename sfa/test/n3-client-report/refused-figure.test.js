// ENT-04, item 5 class 6: the client report and a refused figure. A refused figure never enters a client's total, is never shown as 0.00,
// is named in words, and never appears in another client's report. SYNTHETIC packets built by the shipped builder.
//
// The defect these tests were written against (found 3:45 AM, fixed under the owner's ruling of 10:57 PM: a refused figure makes its currency
// total unavailable and is never counted): the packet read the raw money field with its own toMinor, so a finding whose two money figures
// disagree was counted in the packet and in the client report while the report's own totals refused it. The client page showed
// "EUR ... 14.99 EUR | 2" and "3 calculated on the cited rows, 0 held with no figure" for a set whose correct answer is 9.99 and 1 held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newWs, readZip } from '../b2-workspace/fixtures.js';
import { mkFinding, mkReport } from '../office/helpers.js';
import { buildReviewPacketFromWorkspace, PacketRefusal } from '../../src/office/review-packet.js';

const AT = '2026-12-02T10:00:00.000Z';
const lines = (n, tag) => ['header,a,b', ...Array.from({ length: n }, (_, i) => `${tag}-row-${i + 2},amt,${i}`)].join('\n');
const fnd = (id, over = {}) => mkFinding({ id, sku: id, refs: [{ file: 0, line: 2 }, { file: 0, line: 3 }], refsTotal: 2, ...over });
const html = (zip) => new TextDecoder().decode(readZip(zip).find((e) => e.name === '07-client-report.html').bytes);
const entry = (zip, name) => new TextDecoder().decode(readZip(zip).find((e) => e.name === name).bytes);

// Client A: one readable figure, one refused figure (money '5' is not a number; it was money 5 with a differing extraMoney until figure.js stopped refusing that, parent ruling 12:10 Dec 6), one readable figure in another currency.
const refusedSet = (extraRefused = false) => [
  fnd('A-EUR-OK', { money: 9.99 }),
  fnd('A-EUR-REFUSED', { money: '5' }),
  ...(extraRefused ? [fnd('A-EUR-REFUSED-2', { money: '5' })] : []),
  fnd('A-GBP-OK', { money: 2, currency: 'GBP' }),
];
async function packetFor(findings, clientLabel = 'Client A', over = {}) {
  const ws = newWs(); const id = ws.addClient(clientLabel);
  const out = await ws.addPeriod(id, { label: '2026-10', report: mkReport(findings, over), sources: [{ source: 'settlement', text: lines(10, 'A') }] });
  return (await buildReviewPacketFromWorkspace(ws, { clientId: id, periodId: out.periodId, select: 'all', generatedAt: AT })).zip;
}

test('CR-R1 a refused figure never enters a client total, is never shown as 0.00, and is named in words', async () => {
  const page = html(await packetFor(refusedSet()));
  // The readable figures are there.
  assert.match(page, /9\.99 EUR/, 'the readable EUR figure is shown');
  assert.match(page, /2\.00 GBP/, 'the readable GBP figure is shown');
  // The refused figure is not in any figure line and not rendered as a zero.
  assert.ok(!/data-minor="500"/.test(page), 'the refused 5.00 is not a figure line');
  assert.ok(!/0\.00 EUR/.test(page), 'nothing reads as 0.00 EUR');
  assert.ok(!/14\.99/.test(page), 'the refused 5.00 is not inside a 14.99 total');
  // It is named, with the reason, so a person can see the item exists and why it has no number.
  assert.match(page, /A-EUR-REFUSED/, 'the refused item is listed');
  assert.match(page, /a money figure that is not a number/, 'the reason the amount is refused is said in words');
  assert.match(page, /no figure is given/, 'the page says no figure is given rather than leaving the line blank');
});

test('CR-R1b a money field that is not a number is refused in words too, not coerced', async () => {
  const page = html(await packetFor(refusedSet(true)));
  assert.match(page, /not a number/i, 'the text money figure is named as not a number');
  assert.ok(!/data-minor="500"/.test(page), 'no refused figure becomes a figure line');
  assert.ok(!/0\.00 EUR/.test(page), 'a refused figure is never shown as zero');
});

test('CR-R2 the "held with no figure" wording counts 1 and 2 correctly and never claims a total that includes them', async () => {
  const one = html(await packetFor(refusedSet(false)));
  const two = html(await packetFor(refusedSet(true)));
  for (const page of [one, two]) {
    assert.ok(!/data-minor="500"/.test(page), 'no refused figure is a figure line');
    assert.ok(!/10\.0[45] EUR/.test(page), 'no total silently includes the refused 5.00 beside the 9.99');
    assert.ok(!/14\.99/.test(page), 'no total silently includes the refused 5.00 beside the 9.99');
  }
  assert.match(one, /1 held with no figure/, 'the single refused item is counted in words');
  assert.match(two, /2 held with no figure/, 'two refused items are counted in words');
  assert.match(one, /2 calculated on the cited rows/, 'the readable items are counted separately from the held one');
  assert.match(two, /2 calculated on the cited rows/, 'the readable items are counted separately from the held ones');
});

test('CR-R3 one client\'s report carries none of another client\'s text or figures', async () => {
  const a = html(await packetFor(refusedSet(), 'Client A'));
  const b = html(await packetFor([fnd('B-EUR-OK', { money: 77.77 })], 'Client B'));
  assert.match(b, /77\.77 EUR/, 'client B shows its own figure');
  assert.ok(!b.includes('A-EUR-OK'), 'client B carries no finding id from client A');
  assert.ok(!b.includes('A-EUR-REFUSED'), 'client B carries no refused item from client A');
  assert.ok(!/9\.99/.test(b), 'client B carries none of client A amounts');
  assert.ok(!/77\.77/.test(a), 'client A carries none of client B amounts');
});

test('CR-R4 a finding id from another client cannot be pulled into a packet: the build refuses', async () => {
  const ws = newWs(); const a = ws.addClient('Client A'); const b = ws.addClient('Client B');
  const oa = await ws.addPeriod(a, { label: '2026-10', report: mkReport([fnd('A-EUR-OK', { money: 9.99 })]), sources: [{ source: 'settlement', text: lines(10, 'A') }] });
  const ob = await ws.addPeriod(b, { label: '2026-10', report: mkReport([fnd('B-EUR-OK', { money: 77.77 })]), sources: [{ source: 'settlement', text: lines(10, 'B') }] });
  await assert.rejects(
    () => buildReviewPacketFromWorkspace(ws, { clientId: a, periodId: oa.periodId, select: ['A-EUR-OK', 'B-EUR-OK'], generatedAt: AT }),
    (e) => e instanceof PacketRefusal || e?.code === 'NO_SELECTION' || e?.code === 'BAD_SELECTION',
    'a cross-client id must refuse the packet, never be included',
  );
  // And client B's own period still builds, untouched by the attempt on A.
  const zipped = await buildReviewPacketFromWorkspace(ws, { clientId: b, periodId: ob.periodId, select: 'all', generatedAt: AT });
  assert.match(html(zipped.zip), /77\.77 EUR/);
});

test('CR-R5 mixed file: readable rows are counted, a refused row in the same file is named and moves no total', async () => {
  const zip = await packetFor(refusedSet());
  const cover = entry(zip, '00-COVER-SHEET.md');
  const f1 = entry(zip, '01-findings.csv');
  const f2 = entry(zip, '02-figures-by-currency.csv');
  // The file's readable rows still total 9.99 EUR, one item; the refused row is not in that lane.
  assert.match(cover, /EUR, claimable \(arithmetic on the cited rows\): 9\.99 \(1 item\)/, 'the readable EUR figure and its item count are exact');
  assert.match(f2, /^EUR,claimable,1,999,9\.99,/m, 'the figures file carries 999 minor units over 1 item');
  assert.ok(!/^EUR,claimable,2,/m.test(f2), 'the refused row is not counted in the EUR lane');
  // The refused row is in the findings file, held, with no amount and a stated reason.
  const row = f1.split('\n').find((l) => l.includes('A-EUR-REFUSED'));
  assert.ok(row, 'the refused row is listed in the findings file');
  assert.match(row, /,held,no,,,/, 'it is held, counted_in_figure is no, and no amount is written');
  assert.match(row, /a money figure that is not a number/, 'the reason travels with the row');
  // Its cited lines are still shown: a refusal is not a reason to hide the evidence.
  assert.match(entry(zip, 'evidence/F-002.txt'), /A-row-2,amt,0/, 'the cited line of the refused row is still in the evidence file');
});

test('CR-R6 ten thousand refused findings: no packet is built, and the refusal is named', async () => {
  const many = Array.from({ length: 10000 }, (_, i) => fnd(`A-REF-${i}`, { money: '5' }));
  const ws = newWs(); const id = ws.addClient('Client A');
  const out = await ws.addPeriod(id, { label: '2026-10', report: mkReport(many), sources: [{ source: 'settlement', text: lines(10, 'A') }] });
  await assert.rejects(
    () => buildReviewPacketFromWorkspace(ws, { clientId: id, periodId: out.periodId, select: 'all', generatedAt: AT }),
    (e) => e?.code === 'TOO_MANY',
    '10,000 selected findings must be refused by the cap, not built into a packet that only looks whole',
  );
  // Even a selection small enough to fit is refused when every one of its items has no figure: nothing a reviewer could read as a figure.
  const few = many.slice(0, 200).map((f) => f.id);
  await assert.rejects(
    () => buildReviewPacketFromWorkspace(ws, { clientId: id, periodId: out.periodId, select: few, generatedAt: AT }),
    (e) => e?.code === 'ALL_HELD',
    '200 refused findings must not build a packet with no figure and no refusal',
  );
});

test('CR-R7 a repeated id: left out of a select-all packet and named, or listed once with no figure when selected', async () => {
  const dup = [fnd('A-EUR-OK', { money: 9.99 }), fnd('A-DUP', { money: 3 }), fnd('A-DUP', { money: 3 })];
  const zip = await packetFor(dup);
  const cover = entry(zip, '00-COVER-SHEET.md');
  const notChecked = entry(zip, '05-not-checked-packet.csv');
  // Select-all leaves the repeated id out, and the packet says so instead of counting fewer items in silence.
  assert.ok(!/A-DUP/.test(cover.split('## Figures')[0].replace(/A-DUP[^\n]*/g, '')), 'the repeated id is not presented as a finding in the packet');
  assert.match(notChecked, /findings whose id repeats in this run/, 'the omission is named in the packet\'s own limits');
  assert.match(notChecked, /A-DUP/, 'the left-out id is named');
  // Selecting it explicitly lists it once, gives it no figure, and never counts it.
  const ws = newWs(); const id = ws.addClient('Client A');
  const out = await ws.addPeriod(id, { label: '2026-10', report: mkReport(dup), sources: [{ source: 'settlement', text: lines(10, 'A') }] });
  const z2 = (await buildReviewPacketFromWorkspace(ws, { clientId: id, periodId: out.periodId, select: ['A-EUR-OK', 'A-DUP'], generatedAt: AT })).zip;
  const f1 = entry(z2, '01-findings.csv');
  const rows = f1.split('\n').filter((l) => l.includes('A-DUP'));
  assert.equal(rows.length, 1, 'the repeated id is listed once, never twice');
  assert.match(rows[0], /,held,no,,,/, 'it carries no figure and is counted as held');
  assert.match(rows[0], /share this identity/, 'the reason names the shared identity');
  assert.match(entry(z2, '02-figures-by-currency.csv'), /^EUR,claimable,1,999,9\.99,/m, 'only the readable finding is counted');
});
