// report.md: the human-readable version of the same numbers, in the same order, with the claim
// state on every finding and the next step next to it. Deterministic: it prints generatedAt when
// the caller passes one, and never reads the clock itself.
import { blindSpotsOf, blindSpotLines } from './blindspots.js';
import { exportView } from './view.js';
import { mdText, dataText, skuText, titleText, idToken } from './text.js';
import { KNOWN } from '../dictionary.js';
import { directionOf, claimStateOf, reasonCodesOf, STATE_TEXT, reasonText } from './state.js';
import { resolveTotals } from './totals.js';
import { formatMinor, groupMinor, toMinor } from './money.js';
import { nextStep } from './next-step.js';
import { submissionSummary } from './submission.js';
import { limitsFor, limitLine } from './limits.js';
import { referralStatement } from './referral.js';
import { coverageLines } from './coverage.js';
import { partialInfo } from './partial.js';
import { marketplaceOf } from './marketplace.js';
import { READY_NO_DEADLINE } from './claim-form.js';
import { refsOf, refsLabel, neutralFileName, baselineLabel } from './sources.js';

const NOT_REFUND = 'What this does not prove: this does not prove Amazon owes you money, and it is not a refund claim. It is evidence built from your own files.';

export const EU_FEE_NAMES = 'Amazon does not publish the fee names for your store, and this tool has not yet seen a real file from it. Amazon publishes no list of the description values used in settlement files for any European store, so this tool knows no European fee spelling. On a real file from your store, fee lines may be listed as a line type we have not seen. That is a limit of this tool, not a sign that nothing was charged.';
export function reportMarkdown(report, opts = {}) {
  report = exportView(report, opts.book, { generatedAt: opts.generatedAt });
  const L = [];
  const tool = opts.tool ?? 'Settlement Fee Auditor';
  const version = opts.version ? ` ${opts.version}` : '';
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  const resolved = opts.totals ?? resolveTotals(report ?? {});
  const h = report?.health ?? { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' };

  L.push('# Settlement fee audit: evidence report', '');
  L.push(`Built by ${tool}${version} from the files you uploaded. Nothing was sent anywhere, and nothing was stored.`);
  if (opts.generatedAt) L.push(`Generated at: ${opts.generatedAt}`);
  if (opts.fileNames?.length) L.push(`Files used: ${(opts.book ? opts.book.all().map((e) => neutralFileName(e.source, e.index, e.fileName)) : opts.fileNames.map((n, i) => neutralFileName('settlement', i, n))).join(', ')} (named by role; MANIFEST.txt ties each to its exact bytes by SHA-256)`);
  L.push('');

  const part = partialInfo(report, opts.book);
  if (part.partial) {
    L.push('## Partial run: read this before any number', '');
    L.push(mdText(part.sentence, 700));
    for (const n of part.notRead) if (n.error) L.push(`- ${mdText(n.name, 60)}: ${mdText(n.error, 240)}`);
    L.push('');
  }
  if (report?.dataQuality?.length) {
    L.push('## Read this first: problems with your file', '');
    for (const d of report.dataQuality) L.push('- ' + mdText(d, 700));
    L.push('');
  }

  if (report?.ok === false) {
    L.push('## The audit did not run', '');
    L.push(mdText(report.message ?? 'No reason was given.', 500), '');
    L.push('No finding was produced, so this bundle contains no evidence about individual rows. Fix the input and run again.', '');
  }

  const summaryIdx = L.length; // the summary is filled from the totals below and placed here, above what was read
  L.push('## What was read', '');
  for (const line of coverageLines(report, opts.book)) L.push(line);
  // Said once, where the seller reads it before concluding the tool found nothing. It does not claim an EU file is read correctly.
  const nonUs = findings.some((f) => { const m = f?.marketplace ?? (opts.book ? marketplaceOf(f, opts.book) : null); return m && m !== 'US'; });
  if (nonUs) L.push(`- ${EU_FEE_NAMES}`);
  L.push('');

  const blind = blindSpotsOf(report);
  L.push('## What this audit did not check', '');
  if (blind.length) {
    L.push('Read this before the findings. Each line is something the audit could not see, why, and what would let it look.', '');
    for (const line of blindSpotLines(blind)) L.push(mdText(line, 1400));
  } else {
    L.push('The audit knows of nothing it held back. That does not mean nothing was missed: it only reads the files you gave it, and a fee Amazon charged outside them is invisible to it.');
  }
  L.push('')
  L.push('## Totals, one currency at a time', '');
  // Caveats come before the figures: a caveat under a number is read after the number has been believed.
  L.push('- ' + NOT_REFUND);
  if (resolved.note) L.push('- ' + mdText(resolved.note, 600));
  const summary = [];
  const currencies = Object.keys(resolved.byCurrency);
  if (!currencies.length) L.push('- No money figure could be placed in a currency total.', '');
  for (const cur of currencies) {
    const b = resolved.byCurrency[cur];
    const sumStart = L.length;
    const heldCodes = Object.keys(b.filing?.heldBy ?? {});
    const heldWhy = heldCodes.length ? heldCodes.join(', ') : 'the named hold is cleared';
    const cl = b.claimable; const fl = b.filing ?? {};
    const rd = fl.ready ?? { minor: 0, count: 0 }; const hd = fl.held ?? { minor: 0, count: 0 }; const nr = fl.noRoute ?? cl; const pw = fl.pastWindow ?? { minor: 0, count: 0 };
    const notClaimed = `${b.needsReview.count || b.needsReview.minor ? `${formatMinor(b.needsReview.minor, cur)} is not claimed (${b.needsReview.count}). ` : 'Nothing is held as not claimed. '}These figures are separate and are not added together.`;
    // The figure and what can be said about it stay together. A single number labelled ready never includes money we cannot tell the seller how to claim.
    const parts = [];
    if (rd.count || rd.minor) parts.push(`${formatMinor(rd.minor, cur)} worth chasing (${rd.count})`);
    if (hd.count || hd.minor) parts.push(`${formatMinor(hd.minor, cur)} that you cannot file yet, held until ${heldWhy} (${hd.count})`);
    if (pw.count || pw.minor) parts.push(`${formatMinor(pw.minor, cur)} that is past the window you entered, so it cannot be claimed now on that window (${pw.count})`);
    if (nr.count || nr.minor) parts.push(`${formatMinor(nr.minor, cur)} where we could not find a documented way to claim it, so the claim requirements are not stated here (${nr.count})`);
    if (!cl.count && !cl.minor) L.push(`- ${cur}: nothing claimable. ${notClaimed}`);
    else if (parts.length === 1 && (rd.count || rd.minor)) L.push(`- ${cur}: ${formatMinor(rd.minor, cur)} worth chasing (${rd.count} finding(s)). ${notClaimed}`);
    else if (parts.length === 1 && (hd.count || hd.minor)) L.push(`- ${cur}: ${formatMinor(hd.minor, cur)} found in ${hd.count} finding(s), and none of it can be filed yet: it is held until ${heldWhy}. ${notClaimed}`);
    else if (parts.length === 1 && (pw.count || pw.minor)) L.push(`- ${cur}: ${formatMinor(pw.minor, cur)} found in ${pw.count} finding(s), and none of it can be claimed now: the window you entered has passed. ${notClaimed}`);
    else if (parts.length === 1) L.push(`- ${cur}: ${formatMinor(nr.minor, cur)} found in ${nr.count} finding(s). We could not find a documented way to claim any of it, so the claim requirements are not stated here. This is a limit on what we know, not a finding that the charges are fine. ${notClaimed}`);
    else L.push(`- ${cur}: ${formatMinor(cl.minor, cur)} found in ${cl.count} finding(s). Of that: ${parts.join('; ')}. ${notClaimed}`);
    // A ready figure whose store states no deadline says so in the same block, so it does not read as having time.
    const noDl = findings.filter((f) => f.filingState === 'ready' && f.deadlineUnconfirmed && String(f.currency ?? '').toUpperCase() === cur).length;
    if (noDl) L.push(`- ${cur}: ${noDl} of the worth-chasing finding(s): ${READY_NO_DEADLINE}`);
    summary.push(...L.slice(sumStart));
    if (part.partial) L.push(`- ${cur}: ${mdText(part.sentence, 700)}`);
    L.push(`- ${cur}: claimable ${formatMinor(b.claimable.minor, cur)} (${b.claimable.count} finding(s)); needs review ${formatMinor(b.needsReview.minor, cur)} (${b.needsReview.count}); estimate ${formatMinor(b.estimate.minor, cur)} (${b.estimate.count}, never counted)`);
  }
  L.push('- A fee that was always wrong, with no step in its history, is shown as an estimate and never as claimable money. This is true today of dimension and weight findings (D3 and D9): they are not in any claimable total until a verified fee table lets the tool compute the correct fee. A total of zero for them means \'not computed\', not \'nothing is wrong\'.');
  if (currencies.length) L.push('- Amounts are added in whole minor units within one currency. Two currencies are never added together, and nothing is converted.', '');
  if (summary.length) L.splice(summaryIdx, 0, '## In short', '', ...summary, 'The full totals, with what each figure does not prove, are further down.', '');
  for (const x of resolved.excluded) {
    L.push(`- Kept out of every total: ${x.minor == null ? 'a figure with no currency' : `${groupMinor(x.minor, x.currency)} ${x.currency}`} from ${x.id == null ? 'a finding' : mdText(idToken(x.id, x.rank ?? 0), 120)}: ${mdText(x.why, 240)}`);
  }
  L.push('');

  const ruleSet = [...new Set(findings.map((f) => f?.rule))];
  const lim = [...new Map(ruleSet.flatMap((r) => limitsFor(r, report?.params)).map((l) => [l.id, l])).values()];
  if (lim.length) {
    L.push('## Limits that change how to read these findings', '');
    for (const l of lim) L.push('- ' + mdText(limitLine(l), 600));
    L.push('');
  }
  if (report?.ok !== false) {
    L.push('## Findings', '');
    if (!findings.length) {
      L.push('No findings. That does not mean there are no errors: read what could not be checked below.', '');
    }
    const currencies = [...new Set(findings.map((f) => String(f.currency ?? '').toUpperCase()).filter(Boolean))];
    if (currencies.length > 1) L.push(`Findings are listed currency by currency (${currencies.join(', ')}), largest first inside each currency. Amounts in different currencies are never compared or added, so the number in a heading names the files, not a ranking across currencies.`, '');
    findings.forEach((f, i) => {
      const rank = i + 1;
      const state = claimStateOf(f);
      const reasons = reasonCodesOf(f);
      const next = nextStep(f, { rank, state, fileNames: opts.fileNames ?? [], generatedAt: opts.generatedAt });
      L.push(`### ${rank}. ${mdText(titleText(f, rank, 300, KNOWN), 300)}`, '');
      L.push(`- Rule ${f.rule}${f.kind ? ` (${f.kind})` : ''}${f.sku ? `, SKU ${mdText(skuText(f.sku, rank), 80)}` : ''}${f.firstDay ? `, first posted ${f.firstDay}` : ''}${f.lastDay ? `, last posted ${f.lastDay}` : ''}`);
      L.push(`- Claim state: ${state} - ${STATE_TEXT[state] ?? 'state not described'}`);
      { const rs = referralStatement(f, f.marketplace); if (rs) L.push(`- Referral category: ${mdText(rs, 600)}`); }
      if (reasons.length) L.push(`- Reason codes: ${mdText(reasonText(reasons), 600)}`);
      if (typeof f.money === 'number') L.push(`- Money: ${formatMinor(toMinor(f.money, f.currency), f.currency)} ${f.currency ?? ''} (${state})${directionOf(f) ? `, ${directionOf(f) === 'charged' ? 'an amount charged to you' : 'an amount credited to you'}${typeof f.netAmount === 'number' ? `; the lines net to ${formatMinor(toMinor(f.netAmount, f.currency), f.currency)} ${f.currency ?? ''}` : ''}` : ''}`.trim());
      if (typeof f.extraMoney === 'number') L.push(`- ${state === 'advisory' ? 'Cost observation' : 'Estimate'}: ${formatMinor(toMinor(f.extraMoney, f.currency), f.currency)} ${f.currency ?? ''} (${state === 'advisory' ? 'a cost, not money to recover; never counted in any total' : 'never counted as claimable'})`.trim());
      if (typeof f.money !== 'number' && typeof f.extraMoney !== 'number') L.push('- Money: none calculated for this finding');
      if (f.units != null) L.push(`- Units affected: ${f.units}`);
      if (f.orders != null) L.push(`- Orders affected: ${f.orders}`);
      L.push(`- Confidence: ${mdText(f.confidence ?? '', 80)}`);
      L.push(`- Formula: ${mdText(f.formula, 700)}`);
      L.push(`- Rows: ${f.refsTotal ?? (f.refs ?? []).length} line(s)${f.refsTruncated ? `, first ${(f.refs ?? []).length} listed` : ''}; ${mdText(refsLabel(refsOf(f, opts.book)), 400) || 'no rows cited'}`);
      if (f.baselineRefs?.length) L.push(`- Earlier level (baseline) read from: ${mdText(baselineLabel(f, opts.book), 400)}. These rows are listed apart from the rows above, which are the ones carrying the difference.`);
      L.push(`- Next step: ${mdText(next.action, 400)}`);
      if (next.claimType) L.push(`- What to ask for: ${mdText(next.claimType, 120)}`);
      if (next.attach.length) L.push(`- Attach: ${mdText(next.attach.join('; '), 400)}`);
      L.push(`- Timing: ${mdText(next.deadlineText, 400)}`);
      if (next.blockers.length) { L.push('- Before sending, note:'); for (const b of next.blockers) L.push('  - ' + mdText(b, 300)); }
      if (f.windowNote) L.push(`- Note: ${mdText(f.windowNote, 400)}`);
      for (const line of submissionSummary(f, { rank, asOf: opts.asOf, book: opts.book })) L.push('- ' + mdText(line, 700));
      L.push(`- What this does not prove: ${mdText(f.doesNotProve, 600)}`);
      L.push('');
    });

    if (report.explained?.length) { L.push('## Seen but not flagged', ''); for (const e of report.explained) L.push('- ' + mdText(e.text, 500)); L.push(''); }
    if (report.unchecked?.length) {
      L.push('## What could not be checked', '');
      for (const u of report.unchecked.slice(0, 200)) L.push(`- ${u.rule} ${mdText(u.sku ?? '', 80)}: ${mdText(dataText(u.reason, 300), 300)}`);
      if (report.unchecked.length > 200) L.push(`- ... and ${report.unchecked.length - 200} more line(s) held`);
      L.push('');
    }
  }

  L.push('## Report health', '');
  L.push(`- Rules run: ${(h.rulesRun ?? []).join(', ') || 'none'}`);
  for (const n of h.rulesNotRun ?? []) L.push(`- Not run (${n.rules.join(', ')}): ${mdText(dataText(n.reason, 400), 400)}`);
  for (const n of h.rejected ?? []) L.push(`- File ${n.file + 1} rejected: ${mdText(dataText(n.message, 300), 300)}`);
  for (const n of h.notes ?? []) L.push('- ' + mdText(dataText(n, 300), 300));
  for (const n of h.blindSpots ?? []) L.push('- Blind spot: ' + mdText(dataText(n, 300), 300));
  if (h.dictionary) L.push(`- Line dictionary: ${mdText(h.dictionary, 120)}`);
  L.push('');

  if (opts.files?.length) {
    L.push('## What is in this bundle', '');
    for (const f of opts.files) L.push(`- ${f.name}: ${mdText(f.what ?? '', 240)}`);
    if (!opts.files.some((f) => f.name === 'MANIFEST.txt')) L.push('- MANIFEST.txt: the SHA-256 of every file here and of every file you uploaded, so each number can be matched back to the exact file it came from.');
    L.push('');
  }

  if (opts.reproduction?.length) {
    const exact = opts.reproduction.filter((r) => r.status === 'exact').length;
    const uncited = opts.reproduction.filter((r) => r.status === 'needs_uncited_rows');
    L.push('## Reproducibility of the numbers', '');
    L.push(`- ${exact} of ${opts.reproduction.length} finding(s) rebuild exactly from the rows they cite plus the inputs they state.`);
    for (const r of uncited) L.push(`- Finding ${r.rank} (${r.rule}): the figure also needs rows it does not cite. ${mdText(r.note, 300)}`);
    const other = opts.reproduction.filter((r) => !['exact', 'needs_uncited_rows'].includes(r.status));
    for (const r of other) L.push(`- Finding ${r.rank} (${r.rule}): ${r.status}. ${mdText(r.note, 240)}`);
    L.push('');
  }

  L.push('## What to send, in order', '');
  const claimable = findings.map((f, i) => ({ rank: i + 1, f })).filter((x) => claimStateOf(x.f) === 'claimable');
  L.push('1. findings.csv: the list. Every row states whether it is claimable, needs a person to decide, or is only an estimate.');
  if (claimable.length) {
    const first = claimable[0];
    L.push(`2. evidence-${first.rank}.csv: the rows behind finding ${first.rank} (rule ${mdText(first.f.rule, 20)}), quoted from your own file, cell for cell. This is what answers "where does this number come from".`);
    L.push(`3. case-text-${first.rank}.txt: paste this into the claim description for finding ${first.rank}; it carries the same figure and its limits.`);
    if (claimable.length > 1) L.push(`   The other claimable findings are ${claimable.slice(1).map((x) => x.rank).join(', ')}; each has its own evidence-<n>.csv and case-text-<n>.txt.`);
  } else {
    L.push('2. Nothing here is claimable as it stands: start with the rows marked needs_review, which say what is missing before a claim can be made.');
  }
  L.push('4. report.md: this file, if a reviewer asks how a figure was reached or what was not checked.');
  L.push('5. report.json: only if you are handing the bundle to a program; it carries the same numbers for a machine.');
  L.push('6. MANIFEST.txt: keep it with the bundle. It is how anyone checks that no file changed after export.', '');

  L.push('## How to use this bundle', '');
  L.push('- findings.csv is the list; report.md is this file; report.json is the same data for a program.');
  L.push('- evidence-<n>.csv quotes the original line from your own file for every row a finding is built on, under that file\'s own column names.');
  L.push('- submission-<n>.csv is the checklist for that claim type: what Amazon publishes as required, what this bundle already contains, what you must supply, and what no seller file can produce, each cited to its source.');
  L.push('- case-text-<n>.txt is paste-ready text for one finding, with the formula and its limits.');
  L.push('- MANIFEST.txt carries the hashes. Anyone can check that a file was not changed after it was exported.');
  L.push('- ' + NOT_REFUND, '');
  return L.join('\n');
}
