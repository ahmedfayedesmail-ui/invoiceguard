// UX review HIGH 1, the exact repro the reviewer described: four EUR settlement files plus one USD file whose settlement id restarts at
// SYN-SET-100000 in its own export, all checked in one run. Before the fix the two files with the same id were combined across
// currencies, the EUR file was told its lines did not add up (expected 4157.76, actual 4157.76 + the USD total), and its findings were
// held. A settlement is one currency, so parts are combined only inside their own currency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runCheck } from '../../src/server/check-run.js';

const faults = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 30, newFee: 800 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 31, newRate: 0.17 }];
const eur = generate({ seed: 11, skus: 6, days: 56, currency: 'EUR', marketplace: 'Amazon.es (SYNTHETIC)', faults });
const usd = generate({ seed: 77, skus: 6, days: 56, currency: 'USD', marketplace: 'Amazon.com (SYNTHETIC)', faults });

test('XF-1 a settlement id that restarts in another file\'s export is never added across currencies', async () => {
  const settlements = [...eur.files, usd.files[0]].map((b) => ({ bytes: Buffer.from(b) }));
  const out = await runCheck({ settlements, feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const files = out.report.health.files;
  // Re-based on the agreed contract: one settlement id in two currencies is a currency conflict, held for that reason before anything is joined. The EUR
  // file still reconciles against its own total, digit for digit - what changed is only that the run now says why it is held instead of calling the EUR
  // file ok while a USD file shares its id. Every property this test was written for is asserted below, unchanged.
  const eurRec = files[0].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.equal(eurRec.status, 'split_unverified', 'the EUR settlement is not held with its own record: ' + JSON.stringify(eurRec));
  assert.equal(eurRec.hold, 'currencies', 'the hold does not name the currency conflict: ' + JSON.stringify(eurRec));
  assert.equal(eurRec.expected, 4157.76);
  assert.equal(eurRec.actual, 4157.76, 'the EUR total is not the EUR total: another currency was added to it');
  // No reconcile entry anywhere may carry a total that is the sum of two currencies.
  const usdTotal = files[4].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.ok(usdTotal, 'the USD file has no reconcile entry for its own settlement id');
  assert.notEqual(usdTotal.actual, eurRec.actual + (usdTotal.expected ?? 0), 'the USD file was checked against a cross-currency sum');
  // The plain-words file report must not tell either file that its lines do not add up because of the other file's currency.
  const said = JSON.stringify(out.report.dataQuality ?? {});
  assert.equal(said.includes('lines add to 7553.25'), false, 'the cross-currency sum is still reported to the office');
});

// Re-review finding 1 (MEDIUM, money): a part whose summary row states no currency used to be attributed to whatever single currency
// the other parts of that settlement id named, so a USD file with a blank currency cell was combined with a EUR settlement and both
// were told "lines add to 7553.25, file says 4157.76". A part's currency now comes from its own summary row, else from its own rows;
// with neither, it is never combined with anything.
test('XF-2 a part with no summary currency is read from its own rows, never from another file\'s currency', async () => {
  const lines = usd.files[0].split('\n');
  const cells = lines[1].split('\t'); cells[5] = ''; lines[1] = cells.join('\t'); // the summary row loses its currency cell
  const settlements = [{ bytes: Buffer.from(eur.files[0]) }, { bytes: Buffer.from(lines.join('\n')) }];
  const out = await runCheck({ settlements, feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const files = out.report.health.files;
  const said = JSON.stringify(out.report.dataQuality ?? {});
  assert.equal(said.includes('7553.25'), false, 'the two currencies are still added together: ' + said.slice(0, 400));
  const usdRec = files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.ok(usdRec, 'the USD file has no reconcile entry for its own settlement');
  assert.notEqual(usdRec.expected, 4157.76, 'the USD file was checked against the EUR settlement total');
  assert.equal(usdRec.expected, 3395.49, 'the USD file is not checked against its own stated total');
  assert.equal(usdRec.actual, 3395.49, 'the USD file rows do not add to its own total');
});

// Re-review findings 2 and 3 (MEDIUM and LOW, money): two same-currency files that share a settlement id and each state their own
// subtotal were reported "does not add up (1458.5 vs 840.69)" and held, blaming a file with a number that is not its total. The same
// shape is what two unrelated settlements that share an id look like. The run cannot tell a split from a restart, so it must say so
// instead of picking one file's total and calling the other one wrong.
test('XF-3 parts that state different totals are called unverifiable, never a mismatch with someone else\'s number', async () => {
  const text = usd.files[0].split('\n');
  const header = text[0]; const summary = text[1].split('\t'); const rows = text.slice(2).filter((l) => l.trim());
  const half = Math.ceil(rows.length / 2);
  const part = (rs) => {
    const s = summary.slice(); const cents = rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0);
    s[4] = (cents / 100).toFixed(2);
    return [header, s.join('\t'), ...rs].join('\n');
  };
  const a = part(rows.slice(0, half)); const b = part(rows.slice(half));
  const out = await runCheck({ settlements: [{ bytes: Buffer.from(a) }, { bytes: Buffer.from(b) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const said = JSON.stringify(out.report.dataQuality ?? {});
  assert.equal(said.includes('does NOT add up'), false, 'a file is still told it does not add up to another file\'s total: ' + said.slice(0, 500));
  // Re-based: the hold is split_unverified with hold totals_differ, and its sentence says the files state different totals, names each file's own, and says
  // the run cannot tell whether these files are two halves of one settlement, or two settlements that happen to share an id. The properties below are unchanged.
  assert.match(said, /the files state different totals for it/, 'the run does not say the files state different totals: ' + said.slice(0, 500));
  assert.match(said, /file 1 states [0-9.]+, file 2 states [0-9.]+/, 'the run does not name which file states which total: ' + said.slice(0, 500));
  assert.match(said, /cannot tell whether these files are two halves of one settlement, or two settlements that happen to share an id/, 'the run does not say it cannot tell a split from an id that restarts: ' + said.slice(0, 500));
  for (const [i, file] of out.report.health.files.entries()) {
    const rec = file.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.equal(rec.status, 'split_unverified', `file ${i + 1} is not reported as unverifiable together: ` + JSON.stringify(rec));
    assert.equal(rec.hold, 'totals_differ', `file ${i + 1} is held for the wrong reason: ` + JSON.stringify(rec));
    // Re-based: a held part is now compared with its own stated total, so it keeps a figure of its own; what it must never
    // carry is the other file's number. The property below is the one the test was written for.
    const own = (rec.statedBy ?? []).find((x) => x.file === i + 1);
    assert.ok(own && own.stated != null, `file ${i + 1} no longer states a total of its own: ` + JSON.stringify(rec));
    assert.equal(rec.expected, own.stated, `file ${i + 1} carries a total that is not its own as its expectation: ` + JSON.stringify(rec));
  }
  // Held as unverified, not as unreliable: nothing in these files is proven wrong, only unprovable together.
  const states = new Set((out.report.findings ?? []).map((f) => f.claimState));
  assert.equal(states.has('unreliable_file'), false, 'the files are marked unreliable when the run only could not verify them together');
});

// Diff review of c90be08c, finding 1 (MEDIUM, money): the group key took the summary currency while the per-id sum added rows of every
// currency. A USD export whose summary currency cell was edited to EUR was combined with a real EUR settlement: both were told
// "lines add to 7553.25, file says 4157.76". The rows decide the currency now, and a file whose summary and rows disagree is left alone
// with its own reason instead of being blamed with another file's number.
test('XF-4 a file whose summary currency was edited is not added to a settlement in that currency', async () => {
  const lines = usd.files[0].split('\n'); const cells = lines[1].split('\t'); cells[5] = 'EUR'; lines[1] = cells.join('\t');
  const out = await runCheck({ settlements: [{ bytes: Buffer.from(eur.files[0]) }, { bytes: Buffer.from(lines.join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const files = out.report.health.files; const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.equal(said.includes('7553.25'), false, 'the USD rows were added to the EUR total: ' + said.slice(0, 400));
  const eurRec = files[0].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.equal(eurRec.status, 'ok', 'the untouched EUR settlement is no longer reconciled on its own: ' + JSON.stringify(eurRec));
  assert.equal(eurRec.actual, 4157.76, 'the EUR file is still given a total that includes another currency');
  const usdRec = files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.ok(typeof usdRec === 'object' && usdRec !== null, 'shape: usdRec is a real object, so a missing key is a missing key'); assert.equal(usdRec.expected, undefined, 'the edited file is given the EUR settlement total as its own');
  assert.match(String(usdRec.reason ?? ''), /another currency/, 'the edited file lost its own reason');
  assert.equal(said.includes('does NOT add up'), false, 'the edited file is still told its rows do not add up, when its summary is what disagrees');
  assert.match(said, /cannot be checked against the total written in the file itself/, 'the file is not told plainly that its total cannot be checked');
});

// Diff review of c90be08c, finding 2 (LOW): a legitimate split whose second part states no summary and no currency anywhere was reported
// on the first file as "does NOT add up (1575.55 vs 3395.49)". The two files are joined only when the arithmetic proves it (their lines
// add up to the stated total to the cent), and the note says the currency of those lines was not stated in their own file.
// DECISION 6 (docs/platform/STATE.md): a tie on the total is no longer evidence that two files are one settlement, so a continuation
// with no summary and no currency is not combined with the file that states the total. Both parts are held, with one sentence that says
// what is known and what is missing, and nothing from either part is counted.
test('XF-5 a continuation with no summary and no currency is held with the other file, never counted as one settlement', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1];
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const blanked = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; return c.join('\t'); });
  const a = [header, summary, ...rows.slice(0, half)].join('\n'); const b = [header, ...blanked].join('\n');
  const out = await runCheck({ settlements: [{ bytes: Buffer.from(a) }, { bytes: Buffer.from(b) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.equal(said.includes('does NOT add up'), false, 'a legitimate split is blamed for not adding up: ' + said.slice(0, 400));
  assert.match(said, /Nothing here is called wrong|held as unverified/, 'the run does not hold the parts together: ' + said.slice(0, 400));
  assert.match(said, /nothing in the files says they are all of it/, 'the sentence does not say what is missing: ' + said.slice(0, 400));
  for (const [i, f] of out.report.health.files.entries()) {
    const rec = f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.equal(rec.status, 'split_unverified', `file ${i + 1} is not held as a part of one settlement: ` + JSON.stringify(rec));
    assert.notEqual(rec.actual, 3395.49, `file ${i + 1} carries the combined total as its own: ` + JSON.stringify(rec));
  }
  assert.equal(out.report.reliable, false, 'a run holding a split settlement is reported as reliable');
});

// Diff review of c90be08c, finding 3 (LOW): a clean split was told "does not add up together", the same words a part 50.00 off its own
// subtotal got. Each part is checked against its own subtotal first: the clean part says the files cannot be checked together and names
// which file states which total, and the part that is off keeps its own numbers. Nothing from such a run is counted, and the run is
// reported as not reliable and not complete.
test('XF-6 a clean split is told the files cannot be checked together, with each file\'s own total named', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const part = (rs, adjust = 0) => { const s = summary.slice(); s[4] = (sumOf(rs) + adjust).toFixed(2); return [header, s.join('\t'), ...rs].join('\n'); };
  const run = (b) => runCheck({ settlements: [{ bytes: Buffer.from(part(rows.slice(0, half))) }, { bytes: Buffer.from(b) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const clean = await run(part(rows.slice(half)));
  const said = JSON.stringify(clean.report.dataQuality ?? []);
  assert.equal(said.includes('does NOT add up'), false, 'a clean split is told it does not add up: ' + said.slice(0, 500));
  // Re-based: a clean split is held as unverified with the confirmation sentence, which states what the files show (the lines add to the stated total) and
  // what they do not say (that they are all of it). The properties below are unchanged.
  // Re-based: with each part stating its own subtotal, the two stated totals now differ, so the hold names that (and the
  // reason a subtotal set cannot be told from a restarted id) instead of the earlier "lines add to the stated total" sentence.
  assert.match(said, /the files state different totals for it/, 'the run does not name the differing stated totals: ' + said.slice(0, 500));
  assert.match(said, new RegExp(`file 1 states ${sumOf(rows.slice(0, half)).toFixed(2)}, file 2 states ${sumOf(rows.slice(half)).toFixed(2)}`), 'the run does not name which file states which total');
  assert.match(said, /cannot tell whether these files are two halves of one settlement, or two settlements that happen to share an id/, 'the run does not say why the set cannot be read: ' + said.slice(0, 500));
  assert.match(said, /[Nn]othing here can be claimed or counted in a total/, 'the run does not say the money is uncountable: ' + said.slice(0, 500));
  assert.equal(clean.report.reliable, false, 'a run whose files cannot be checked together is reported as reliable');
  assert.equal(clean.report.completenessChecked, false, 'a run whose files cannot be checked together is reported as complete');
  for (const f of clean.report.health.files) {
    const rec = f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
    assert.equal(rec.status, 'split_unverified');
    const ownPart = (rec.statedBy ?? []).find((x) => x.file === clean.report.health.files.indexOf(f) + 1);
    assert.ok(ownPart && ownPart.stated != null, 'a part no longer states a total of its own: ' + JSON.stringify(rec));
    assert.equal(rec.expected, ownPart.stated, 'a part carries a total that is not its own as its expectation: ' + JSON.stringify(rec));
  }
  // The same shape with one part 50.00 off its own subtotal: that part keeps its own numbers, the other part is not blamed with them.
  const off = await run(part(rows.slice(half), 50)); // the second file states 50.00 more than its own lines
  const offSaid = JSON.stringify(off.report.dataQuality ?? []);
  const rec1 = off.report.health.files[0].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.equal(rec1.status, 'split_unverified', 'the clean part is not told the files cannot be checked together');
  const rec2 = off.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.equal(rec2.status, 'mismatch', 'the part that is off its own subtotal is not reported as its own mismatch: ' + JSON.stringify(rec2));
  assert.equal(rec2.expected, Number((sumOf(rows.slice(half)) + 50).toFixed(2)), 'the part that is off is not compared with its own stated total');
  assert.equal(rec2.actual, sumOf(rows.slice(half)), 'the part that is off does not report its own lines as its actual');
  assert.match(offSaid, /does NOT add up/, 'the part that is off is not told it does not add up');
  assert.match(offSaid, /file 1: 1 settlement is held: more than one file carries part of it/, 'the clean part is not given the together sentence');
});

// Third review of 6a6fcef7, M1: a continuation whose rows name two currencies is not a file that "states no currency". It must never be
// joined to a settlement in one currency, and the note must not claim its lines state no currency at all.
test('XF-7 a continuation whose rows name two currencies is never joined, and is not called currency-less', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const mixed = rows.slice(half).map((l, i) => { const c = l.split('\t'); if (i % 2 === 0) c[5] = 'EUR'; return c.join('\t'); });
  const hostSummary = summary.slice(); hostSummary[4] = (sumOf(rows.slice(0, half)) + sumOf(mixed)).toFixed(2); // a tie that a naive sum would satisfy
  const a = [header, hostSummary.join('\t'), ...rows.slice(0, half)].join('\n');
  const b = [header, ...mixed].join('\n');
  const out = await runCheck({ settlements: [{ bytes: Buffer.from(a) }, { bytes: Buffer.from(b) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.equal(said.includes('states no currency'), false, 'a file whose rows name two currencies is called currency-less: ' + said.slice(0, 400));
  const recB = out.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.notEqual(recB.status, 'ok', 'the two-currency continuation was reconciled as if it were part of one currency: ' + JSON.stringify(recB));
  assert.notEqual(recB.actual, 3395.49, 'the two-currency continuation was given the host settlement total');
});

// Third review of 6a6fcef7, M2: a part whose stated total cannot be read keeps its own unreadable_total status and sentence. It is never
// absorbed by a join, because a file whose own total is unreadable says nothing about the settlement it would be joined to.
test('XF-8 a part with an unreadable stated total is never absorbed by a join', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const hostSummary = summary.slice(); hostSummary[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half))).toFixed(2);
  const unreadable = summary.slice(); unreadable[4] = 'not a number'; unreadable[5] = ''; // the continuation states no readable total
  const cont = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; return c.join('\t'); });
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, hostSummary.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, unreadable.join('\t'), ...cont].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const recB = out.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.ok(recB, 'the continuation has no reconcile entry at all');
  assert.notEqual(recB.status, 'ok', 'a part with an unreadable total was absorbed into a joined settlement: ' + JSON.stringify(recB));
  assert.equal(recB.expected, undefined, 'a part with an unreadable total was given the host settlement total');
});

// Third review of 6a6fcef7, M3: a tie on the cent is not enough to prove two files are one settlement. The continuation's rows must fall
// inside the host settlement's own dates and be in the same marketplace. Otherwise nothing is joined, and the host file's figures stay
// held rather than being checked against a total that may belong to someone else.
test('XF-9 holding two parts together still needs the same marketplace and dates, not only a tie on the total', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const hostSummary = summary.slice(); hostSummary[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half))).toFixed(2);
  const host = [header, hostSummary.join('\t'), ...rows.slice(0, half)].join('\n');
  const cont = (edit) => [header, ...rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; edit(c); return c.join('\t'); })].join('\n');
  const run = async (text2) => runCheck({ settlements: [{ bytes: Buffer.from(host) }, { bytes: Buffer.from(text2) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const joined = await run(cont(() => {}));
  assert.equal(joined.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000').status, 'split_unverified', 'the plain continuation is not held with the settlement, so this test cannot tell the two cases apart');
  const otherMarket = await run(cont((c) => { c[11] = 'Amazon.co.uk (SYNTHETIC)'; }));
  const mRec = otherMarket.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  // Re-based: the continuation still is not joined to the settlement, but the reason is now named as the contradiction it is (a different marketplace under
  // one settlement id), rather than the weaker "no readable summary total". The property - never joined, never given the host's total - is unchanged.
  assert.notEqual(mRec.status, 'ok', 'a continuation from another marketplace was joined to the settlement: ' + JSON.stringify(mRec));
  // The reason has to be in the sentence, not only in the status: a status assertion alone lets the reason rot into something generic later.
  const mSaid = JSON.stringify(otherMarket.report.dataQuality ?? []);
  assert.ok(mSaid.includes('name different marketplaces for it'), 'the sentence does not name the differing marketplace as the cause: ' + mSaid.slice(0, 500));
  assert.ok(mSaid.includes('this is a contradiction and not a split'), 'the sentence does not say it is a contradiction rather than a split: ' + mSaid.slice(0, 500));
  assert.ok(mSaid.includes('Amazon.co.uk (SYNTHETIC)'), 'the sentence does not name the marketplace that disagrees: ' + mSaid.slice(0, 500));
  assert.ok(['no_summary', 'split_unverified'].includes(mRec.status), 'unexpected status for a continuation from another marketplace: ' + JSON.stringify(mRec));
  const otherDates = await run(cont((c) => { c[16] = '2027-03-01'; c[17] = '2027-03-01T10:00:00+00:00'; }));
  const dRec = otherDates.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.notEqual(dRec.status, 'ok', 'a continuation dated outside the settlement window was joined to it: ' + JSON.stringify(dRec));
});

// Third review of 6a6fcef7, M4: the currency-conflict sentence said only the settlement's figures were left out, while the run holds the
// whole file. The sentence now says what actually happens: the whole file is held, not one settlement of it.
test('XF-10 the currency-conflict sentence says the whole file is held, because it is', async () => {
  const lines = usd.files[0].split('\n'); const cells = lines[1].split('\t'); cells[5] = 'EUR'; lines[1] = cells.join('\t');
  const out = await runCheck({ settlements: [{ bytes: Buffer.from(eur.files[0]) }, { bytes: Buffer.from(lines.join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.equal(out.report.reliable, false, 'the whole file is held, so the run must not be reliable');
  assert.match(said, /whole file is held/, 'the sentence does not say the whole file is held: ' + said.slice(0, 400));
  assert.equal(/figures from this settlement are left out of the totals/.test(said), false, 'the sentence still says only the settlement is left out');
});

// Third review of 6a6fcef7, L1: the note must name the file that actually states the total, not simply the first part of the host group.
// Here the host group is two files, the first of which states no readable total, and a third file continues the settlement with no
// currency of its own.
test('XF-11 the hold sentence names the files that carry the parts, and no part borrows another file\'s currency', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const s2 = summary.slice(); s2[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half))).toFixed(2);
  const blanked = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; return c.join('\t'); });
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, s2.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, ...blanked].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.match(said, /files 1 and 2/, 'the sentence does not name the files that carry the parts: ' + said.slice(0, 500));
  assert.equal(/states no currency/.test(said), false, 'a part is still described as having borrowed a currency: ' + said.slice(0, 500));
});

// Join review of 2cb86fd3, L2, kept after decision 6: the two files that carry one settlement are named in the sentence, whichever shape
// the totals are in. Here the host states 100.00 less than its own lines, so the set does not tie at all: it is still held, never called
// a mismatch of one file against another's number, and the sentence still names both files.
test('XF-12 the sentence names the files that carry the parts, even when the totals do not tie', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const short = summary.slice(); short[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half)) - 100).toFixed(2); // 100.00 short of the lines
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, short.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, short.join('\t'), ...rows.slice(half)].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.match(said, /Nothing here can be claimed or counted in a total|Nothing here is called wrong|held as unverified/, 'the run does not hold the parts: ' + said.slice(0, 400));
  assert.match(said, /files 1 and 2/, 'the sentence does not say which files carry the parts: ' + said.slice(0, 500));
  assert.equal(out.report.reliable, false, 'a run holding a split settlement is reported as reliable');
});

// Third review of 6a6fcef7, L3: three or more files. A split with two continuations joins all of them or none: joining them one at a time
// makes the answer depend on the order the files were read in, and lets a continuation that does not belong ride on one that does.
test('XF-13 two continuations are held with the host together, never one at a time', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim());
  const third = Math.ceil(rows.length / 3);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const a = rows.slice(0, third), b = rows.slice(third, 2 * third), c = rows.slice(2 * third);
  const blank = (rs) => rs.map((l) => { const x = l.split('\t'); x[5] = ''; return x.join('\t'); });
  const run = async (adjust = 0) => {
    const s = summary.slice(); s[4] = (sumOf(a) + sumOf(b) + sumOf(c) + adjust).toFixed(2);
    return runCheck({ settlements: [{ bytes: Buffer.from([header, s.join('\t'), ...a].join('\n')) }, { bytes: Buffer.from([header, ...blank(b)].join('\n')) }, { bytes: Buffer.from([header, ...blank(c)].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  };
  const ok = await run();
  const recs = ok.report.health.files.map((f) => f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000'));
  assert.equal(recs.every((r) => r.status === 'split_unverified'), true, 'a three-file split is not held together: ' + JSON.stringify(recs));
  assert.equal(recs[0].actual, sumOf(a), 'the host file carries another file\'s total as its own');
  const off = await run(-100); // the total is 100.00 short: neither continuation may join on its own
  const recsOff = off.report.health.files.map((f) => f.reconcile.find((r) => r.settlementId === 'SYN-SET-100000'));
  assert.equal(recsOff.every((r) => r.status === 'split_unverified'), true, 'a part of the three-file set is not held: ' + JSON.stringify(recsOff));
  const said = JSON.stringify(off.report.dataQuality ?? []);
  assert.equal(said.includes('states no currency'), false, 'a continuation is still described as joined when the total does not tie: ' + said.slice(0, 400));
});

// Join review of 2cb86fd3, HIGH-1: a part the ingest already held (its summary says EUR while its lines are USD) was absorbed by the join,
// its conflict sentence erased, the run marked reliable and its USD rows counted inside a EUR total. Only a part whose own reconciliation
// is no_summary may ever be a candidate: any part with a hold of its own keeps its own key and its own sentence.
test('XF-14 a part the ingest already held is never joined, and the run stays held', async () => {
  const eurText = eur.files[0].split('\n'); const eurHeader = eurText[0]; const eurSummary = eurText[1].split('\t');
  const eurRows = eurText.slice(2).filter((l) => l.trim()); const eurMarket = eurRows[0].split('\t')[11];
  const usdText = usd.files[0].split('\n'); const usdHeader = usdText[0]; const usdSummary = usdText[1].split('\t');
  const usdRows = usdText.slice(2).filter((l) => l.trim()); const half = Math.ceil(usdRows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const hostSummary = eurSummary.slice(); hostSummary[4] = (sumOf(eurRows) + sumOf(usdRows.slice(half))).toFixed(2);
  const contSummary = usdSummary.slice(); contSummary[4] = '999.99'; contSummary[5] = 'EUR';
  const cont = usdRows.slice(half).map((l) => { const c = l.split('\t'); c[11] = eurMarket; return c.join('\t'); });
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([eurHeader, hostSummary.join('\t'), ...eurRows].join('\n')) }, { bytes: Buffer.from([usdHeader, contSummary.join('\t'), ...cont].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  assert.equal(out.ok, true);
  const recB = out.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.notEqual(recB.status, 'ok', 'a part the ingest held was joined and marked ok: ' + JSON.stringify(recB));
  assert.equal(recB.expected, undefined, 'a part the ingest held was given the host settlement total');
  assert.match(String(recB.reason ?? ''), /another currency/, 'the held part lost its own conflict sentence');
  assert.equal(out.report.reliable, false, 'the run is reported reliable while a part of it is held');
});

// Join review of 2cb86fd3, MEDIUM-2: a marketplace the host never states proves nothing, so it cannot be a reason to join.
test('XF-15 a host that states no marketplace is not a reason to join', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const blank = (l) => { const c = l.split('\t'); c[11] = ''; return c.join('\t'); };
  const hostRows = rows.slice(0, half).map(blank); const contRows = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; return c.join('\t'); });
  const s = summary.slice(); s[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half))).toFixed(2);
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, s.join('\t'), ...hostRows].join('\n')) }, { bytes: Buffer.from([header, ...contRows].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const recB = out.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.notEqual(recB.status, 'ok', 'a file joined a settlement whose marketplace it never stated: ' + JSON.stringify(recB));
});

// Join review of 2cb86fd3, MEDIUM-3: a part that states no total of its own keeps no_summary and is never given the other file's number as
// its own expectation. It is told only that the files together cannot be verified.
test('XF-16 a part with no total of its own is held and never given the other file\'s total', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const s = summary.slice(); s[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half)) + 100).toFixed(2); // deliberately does not tie
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, s.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, ...rows.slice(half)].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const recB = out.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.equal(recB.status, 'split_unverified', 'a part with no total of its own was given another status: ' + JSON.stringify(recB));
  assert.equal(recB.expected, undefined, 'a part with no total of its own was given the other file\'s total');
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.match(said, /Nothing here can be claimed or counted in a total|Nothing here is called wrong|held as unverified/, 'the run does not hold the two files together: ' + said.slice(0, 500));
  assert.equal(/file 2: 1 settlement does NOT add up/.test(said), false, 'the part with no total is told it does not add up to a total it never wrote');
});

// Join review of 2cb86fd3, LOW-1: the period rule allows one day of slack (US Pacific vs UTC), so the join uses the same window, or a
// legitimate continuation posted on the last day at 23:30-05:00 never joins.
test('XF-17 a continuation posted one day past the settlement end is still held with it, the same slack the period rule allows', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const sumOf = (rs) => rs.reduce((a, l) => a + Math.round(Number(l.split('\t')[14] || 0) * 100), 0) / 100;
  const endDay = String(summary[2]);
  const next = new Date(Date.parse(endDay + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const shifted = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; c[16] = next; c[17] = next + 'T23:30:00+00:00'; return c.join('\t'); });
  const s = summary.slice(); s[4] = (sumOf(rows.slice(0, half)) + sumOf(rows.slice(half))).toFixed(2);
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, s.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, ...shifted].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const recB = out.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  assert.equal(recB.status, 'split_unverified', 'a continuation inside the period rule\'s slack is not even held with the settlement: ' + JSON.stringify(recB));
  // Outside the slack the same file is not a candidate at all: the two files are not even seen together.
  const far = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; c[16] = '2027-06-01'; c[17] = '2027-06-01T10:00:00+00:00'; return c.join('\t'); });
  const outFar = await runCheck({ settlements: [{ bytes: Buffer.from([header, s.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, ...far].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const recFar = outFar.report.health.files[1].reconcile.find((r) => r.settlementId === 'SYN-SET-100000');
  // Re-based: the continuation's own summary row is absent, so it states no period at all, and an unknown period is not a
  // conflict (owner rule: a file that omits the dates is unknown, not in conflict). It is therefore now held with the host
  // instead of being dropped as unreadable. The property is unchanged: it is held, and its money is never the host's.
  assert.notEqual(recFar.status, 'ok', 'a continuation far outside the window was counted with the settlement: ' + JSON.stringify(recFar));
  assert.equal(recFar.hold, 'split', 'the far continuation is held for a reason that is not the split: ' + JSON.stringify(recFar));
});

// Join review of 2cb86fd3, LOW-3: the tolerance is one cent, so the sentence says so rather than claiming an exact match.
test('XF-18 the run no longer claims a tie within one cent proves the files are one settlement', async () => {
  const text = usd.files[0].split('\n'); const header = text[0]; const summary = text[1].split('\t');
  const rows = text.slice(2).filter((l) => l.trim()); const half = Math.ceil(rows.length / 2);
  const blanked = rows.slice(half).map((l) => { const c = l.split('\t'); c[5] = ''; return c.join('\t'); });
  const out = await runCheck({ settlements: [{ bytes: Buffer.from([header, summary.join('\t'), ...rows.slice(0, half)].join('\n')) }, { bytes: Buffer.from([header, ...blanked].join('\n')) }], feePreview: null, generatedAt: '2026-12-05T00:00:00.000Z' });
  const said = JSON.stringify(out.report.dataQuality ?? []);
  assert.equal(/within one cent/.test(said), false, 'the run still claims a tie within one cent proves the two files are one settlement: ' + said.slice(0, 500));
  assert.match(said, /Nothing here can be claimed or counted in a total|Nothing here is called wrong|held as unverified/, 'the run does not hold the parts: ' + said.slice(0, 500));
});
