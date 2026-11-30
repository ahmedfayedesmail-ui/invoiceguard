// report.md: the human-readable version of the same numbers, in the same order, with the claim
// state on every finding and the next step next to it. Deterministic: it prints generatedAt when
// the caller passes one, and never reads the clock itself.
import { blindSpotsOf, blindSpotLines } from './blindspots.js';
import { groupUnchecked, MD_HELD_PER_RULE, detailCapOf } from './bounds.js';
import { exportView } from './view.js';
import { quotedNote, mdText, dataText, skuText, titleText, idToken, nounFor } from './text.js';
import { packCitationLines } from './citation.js';
import { KNOWN } from '../dictionary.js';
import { directionClause, directionOf, claimStateOf, reasonCodesOf, STATE_TEXT, reasonTextPlain } from './state.js';
import { resolveTotals } from './totals.js';
import { formatMinor, groupMinor, toMinor } from './money.js';
import { nextStep, NEXT_STEP_CAP } from './next-step.js';
import { hasRouteFiles } from './claim-checklist.js';
import { submissionSummary } from './submission.js';
import { limitsFor, limitLine } from './limits.js';
import { referralStatement } from './referral.js';
import { coverageLines } from './coverage.js';
import { partialInfo } from './partial.js';
import { marketplaceOf } from './marketplace.js';
import { READY_NO_DEADLINE } from './claim-form.js';
import { summaryOf } from './summary.js';
import { calendarLine } from './calendar-line.js';
import { refsOf, refsLabel, neutralFileName, baselineLabel } from './sources.js';

const NOT_REFUND = 'What this does not prove: these figures are arithmetic on rows in your own files. They are not the view Amazon takes of those charges.';

import { dupHeldNote } from './dup-label.js';
export const EU_FEE_NAMES = 'This tool has not yet seen a real settlement file from your store, and it knows no fee spelling used in one. On a real file from your store, fee lines may be listed as a line type we have not seen. That is a limit of this tool, not a sign that nothing was charged.';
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
    L.push(mdText(part.sentence, 1400));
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
  const smry = summaryOf(report, { book: opts.book, totals: resolved, generatedAt: opts.generatedAt });
  const currencies = Object.keys(resolved.byCurrency);
  if (!currencies.length) L.push('- No money figure could be placed in a currency total.', '');
  for (const cur of currencies) {
    const b = resolved.byCurrency[cur];
    const sm = smry.byCurrency[cur];
    summary.push(`- ${cur}: ${sm.headline}`);
    if (sm.deadline) summary.push(`- ${cur}: for ${sm.deadline.count} of those ${nounFor(sm.deadline.count, 'finding')}: ${mdText(sm.deadline.text, 600)}`);
    if (part.partial) L.push(`- ${cur}: ${mdText(part.sentence, 700)}`);
    // The same words the page uses for this figure; "claimable" stays the internal field name. Each route label is printed beside the money it applies to.
    const routeCounts = new Map();
    for (const f of findings) if (claimStateOf(f) === 'claimable' && typeof f.money === 'number' && (f.currency ?? '') === cur && f.routeLabel) routeCounts.set(f.routeLabel, (routeCounts.get(f.routeLabel) ?? 0) + 1);
    const routeText = routeCounts.size ? `: ${[...routeCounts].map(([label, n]) => (routeCounts.size === 1 && n === b.claimable.count ? label : `${n} with "${label}"`)).join(', ')}` : '';
    L.push(`- ${cur}: money you can point to in your own files ${formatMinor(b.claimable.minor, cur)} (${b.claimable.count} ${nounFor(b.claimable.count, 'finding')}${routeText}); needs review ${formatMinor(b.needsReview.minor, cur)} (${b.needsReview.count}${dupHeldNote(findings, cur) ? ';' + dupHeldNote(findings, cur).replace(/\.$/, '') : ''}); estimate ${formatMinor(b.estimate.minor, cur)} (${b.estimate.count}, never counted)`);
  }
  if ((h.rulesRun ?? []).some((r) => r === 'D3' || r === 'D9') || (report?.findings ?? []).some((f) => f.rule === 'D3' || f.rule === 'D9')) L.push('- A fee that was always wrong, with no step in its history, is shown as an estimate and never as money we can point to in your files. This is true today of dimension and weight findings (D3 and D9): they are not in any claimable total until a verified fee table lets the tool compute the correct fee. A total of zero for them means \'not computed\', not \'nothing is wrong\'.');
  if (currencies.length > 1) L.push('- Each currency is added up on its own. Two currencies are never added together, and nothing is converted.', '');
  if (summary.length) L.splice(summaryIdx, 0, '## In short', '', ...summary, 'The full totals, with the limits of each figure, are further down.', '');
  if (resolved.heldNoCurrency?.text) L.push(`- ${mdText(resolved.heldNoCurrency.text, 300)}`);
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
    const detailCap = detailCapOf(opts.detailCap);
    findings.slice(0, detailCap).forEach((f, i) => {
      const rank = i + 1;
      const state = claimStateOf(f);
      const reasons = reasonCodesOf(f);
      const next = nextStep(f, { rank, state, fileNames: opts.fileNames ?? [], generatedAt: opts.generatedAt, detailCap: opts.detailCap });
      L.push(`### ${rank}. ${mdText(titleText(f, rank, 300, KNOWN), 300)}`, '');
      L.push(`- Rule ${f.rule}${f.kind ? ` (${f.kind})` : ''}${f.sku ? `, SKU ${mdText(skuText(f.sku, rank), 80)}` : ''}${f.firstDay ? `, first posted ${f.firstDay}` : ''}${f.lastDay ? `, last posted ${f.lastDay}` : ''}`);
      L.push(`- Claim state: ${state} - ${STATE_TEXT[state] ?? 'state not described'}`);
      { const cl2 = calendarLine(f); if (cl2) L.push(`- Fee calendar: ${mdText(cl2, 700)}`); }
      { const rs = referralStatement(f, f.marketplace); if (rs) L.push(`- Referral category: ${mdText(rs, 600)}`); }
      if (reasons.length) L.push(`- Reason codes: ${mdText(reasonTextPlain(reasons), 600)}`);
      if (typeof f.money === 'number') L.push(`- Money: ${formatMinor(toMinor(f.money, f.currency), f.currency)} ${f.currency ?? ''} (${state}${(f.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? '; may be double counted, unverified' : ''})${directionClause(f, (x) => `${formatMinor(toMinor(x, f.currency), f.currency)} ${f.currency ?? ''}`.trim()) ? `, ${directionClause(f, (x) => `${formatMinor(toMinor(x, f.currency), f.currency)} ${f.currency ?? ''}`.trim())}` : ''}`.trim());
      if (typeof f.extraMoney === 'number') L.push(`- ${state === 'advisory' ? 'Cost observation' : 'Estimate'}: ${formatMinor(toMinor(f.extraMoney, f.currency), f.currency)} ${f.currency ?? ''} (${state === 'advisory' ? 'a cost, not money to recover; never counted in any total' : 'an estimate, never counted in any total'})`.trim());
      if (typeof f.money !== 'number' && typeof f.extraMoney !== 'number') L.push('- Money: none calculated for this finding');
      if (f.units != null) L.push(`- Units affected: ${f.units}`);
      if (f.orders != null) L.push(`- Orders affected: ${f.orders}`);
      L.push(`- Confidence: ${mdText(f.confidence ?? '', 80)}`);
      for (const cl of packCitationLines(f)) L.push(`- ${mdText(cl, 700)}`);
      // The gate names the finding that already counts a shared line (overlapsWith). It prints as that finding's position in this report, never as the id.
      if (typeof f.overlapsWith === 'string' && f.overlapsWith) {
        const at = findings.findIndex((x) => x?.id === f.overlapsWith);
        L.push(at >= 0 ? `- This finding and finding ${at + 1} point at the same charge line. Finding ${at + 1} is the one counted; this one is held and not added again.` : '- This finding and another finding point at the same charge line. The other one is counted; this one is held and not added again. The other finding is not in this report, so it cannot be named here.');
      }
      L.push(`- Formula: ${mdText(f.formula, 700)}${(f.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? ' (the amount may be double counted, unverified)' : ''}`);
      L.push(`- Rows: ${f.refsTotal ?? (f.refs ?? []).length} ${nounFor(f.refsTotal ?? (f.refs ?? []).length, 'line')}${f.refsTruncated ? `, first ${(f.refs ?? []).length} listed` : ''}; ${mdText(refsLabel(refsOf(f, opts.book)), 400) || 'no rows cited'}`);
      if (f.baselineRefs?.length) L.push(`- Earlier level (baseline) read from: ${mdText(baselineLabel(f, opts.book), 400)}. These rows are listed apart from the rows above, which are the ones carrying the difference.`);
      L.push(`- Next step: ${mdText(next.action, NEXT_STEP_CAP)}`);
      if (next.claimType) L.push(`- What to ask for: ${mdText(next.claimType, 120)}`);
      if (next.attach.length) L.push(`- Attach: ${mdText(next.attach.join('; '), 400)}`);
      L.push(`- Timing: ${mdText(next.deadlineText, 1100)}`);
      if (next.blockers.length) { L.push('- Before sending, note:'); for (const b of next.blockers) L.push('  - ' + mdText(b, 300)); }
      if (f.windowNote) L.push(`- Note: ${mdText(f.windowNote, 400)}`);
      if (quotedNote(f.deadline?.sourceNote)) L.push(`- ${mdText(quotedNote(f.deadline.sourceNote), 400)}`);
      for (const line of submissionSummary(f, { rank, asOf: opts.asOf, book: opts.book })) if (line !== next.action) L.push('- ' + mdText(line, 700));
      L.push(`- What this does not prove: ${mdText(f.doesNotProve, 600)}`);
      L.push('');
    });
    if (findings.length > detailCap) L.push(`Findings ${detailCap + 1} to ${findings.length} (${findings.length - detailCap} more) are not written out here and have no evidence file. Each is a full row in findings.csv and next-steps.csv with its state, reasons and figure, and a short entry in report.json. The totals count every one.`, '');

    if (report.explained?.length) { L.push('## Seen but not flagged', ''); for (const e of report.explained) L.push('- ' + mdText(e.text, 500)); L.push(''); }
    if (report.unchecked?.length) {
      L.push('## What could not be checked', '');
      for (const [rule, items] of groupUnchecked(report)) {
        items.slice(0, MD_HELD_PER_RULE).forEach(({ u, index }) => L.push(`- ${u.rule} ${u.sku ? mdText(skuText(u.sku, index + 1), 80) : ''}: ${mdText(dataText(u.reason, 300), 300)}`));
        if (items.length > MD_HELD_PER_RULE) L.push(`- ${rule}: and ${items.length - MD_HELD_PER_RULE} more ${nounFor(items.length - MD_HELD_PER_RULE, 'line')} held, counted in report.json (uncheckedSummary)`);
      }
      L.push('');
    }
  }

  L.push('## Report health', '');
  // What ran and what did not is printed once, under "What was read", when the engine's coverage says it per rule.
  const perRuleShown = Array.isArray(report?.coverage?.perRule) && report.coverage.perRule.length > 0;
  if (!perRuleShown) L.push(`- Rules run: ${(h.rulesRun ?? []).join(', ') || 'none'}`);
  if (!perRuleShown) for (const n of h.rulesNotRun ?? []) L.push(`- Not run (${n.rules.join(', ')}): ${mdText(dataText(n.reason, 400), 400)}`);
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
    L.push(`- ${exact} of ${opts.reproduction.length} ${nounFor(opts.reproduction.length, 'finding')} rebuild exactly from the rows they cite plus the inputs they state.`);
    for (const r of uncited) L.push(`- Finding ${r.rank} (${r.rule}): the figure also needs rows it does not cite. ${mdText(r.note, 300)}`);
    const other = opts.reproduction.filter((r) => !['exact', 'needs_uncited_rows'].includes(r.status));
    for (const r of other) L.push(`- Finding ${r.rank} (${r.rule}): ${r.status}. ${mdText(r.note, 240)}`);
    L.push('');
  }

  L.push('## What to send, in order', '');
  const claimable = findings.slice(0, detailCapOf(opts.detailCap)).map((f, i) => ({ rank: i + 1, f })).filter((x) => claimStateOf(x.f) === 'claimable');
  const routed = claimable.filter((x) => hasRouteFiles(x.f));
  const anyRoute = findings.some((f) => hasRouteFiles(f));
  L.push('1. findings.csv: the list. Every row states whether it is money we can point to in your files, needs a person to decide, or is only an estimate.');
  if (claimable.length) {
    const first = claimable[0];
    L.push(`2. evidence-${first.rank}.csv: the rows behind finding ${first.rank} (rule ${mdText(first.f.rule, 20)}), quoted from your own file, cell for cell. This is what answers "where does this number come from".`);
    if (routed.length) L.push(`3. case-text-${routed[0].rank}.txt: paste this into the claim description for finding ${routed[0].rank}; it carries the same figure and its limits.`);
    if (claimable.length > 1) L.push(`   The other findings with money we can point to are ${claimable.filter((x) => x.rank !== first.rank).slice(0, 50).map((x) => x.rank).join(', ')}${claimable.length > 51 ? ` and ${claimable.length - 51} more` : ''}; each has its own evidence-<n>.csv${routed.length ? ' and, where a route is verified for the store, case-text-<n>.txt' : ''}.`);
  } else {
    L.push('2. There is no money here we can point to in your files as it stands: start with the rows marked needs_review, which say what is missing before a claim can be made.');
  }
  L.push('4. report\\.md: this file, if a reviewer asks how a figure was reached or what was not checked.');
  L.push('5. report.json: only if you are handing the bundle to a program; it carries the same numbers for a machine.');
  L.push('6. MANIFEST.txt: keep it with the bundle. It is how anyone checks that no file changed after export.', '');

  L.push('## How to use this bundle', '');
  L.push('- findings.csv is the list; report\\.md is this file; report.json is the same data for a program.');
  L.push('- evidence-<n>.csv quotes the original line from your own file for every row a finding is built on, under that file\'s own column names.');
  if (anyRoute) L.push('- submission-<n>.csv (written only for a finding with a researched claim route) is the checklist for that claim type: what the researched requirements ask for, what this bundle already contains, what you must supply, and what no seller file can produce, each cited to its source.');
  if (anyRoute) L.push('- case-text-<n>.txt is paste-ready text for one finding, with the formula and its limits.');
  L.push('- MANIFEST.txt carries the hashes. Anyone can check that a file was not changed after it was exported.');
  L.push('- ' + NOT_REFUND, '');
  return L.join('\n');
}
