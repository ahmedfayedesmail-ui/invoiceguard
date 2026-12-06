// report.md: the human-readable version of the same numbers, in the same order, with the claim
// state on every finding and the next step next to it. Deterministic: it prints generatedAt when
// the caller passes one, and never reads the clock itself.
import { feeTypeBreakdown, feeTypeSentence, feeTypeMismatches, KIND_WORD } from './fee-types.js';
import { blindSpotsOf, blindSpotLines } from './blindspots.js';
import { groupUnchecked, MD_HELD_PER_RULE, detailCapOf } from './bounds.js';
import { exportView } from './view.js';
import { figureFor, normCurrency } from './figure.js';
import { quotedNote, mdText, dataText, skuText, titleText, nounFor } from './text.js';
import { packCitationLines } from './citation.js';
import { REFERENCE_NOTE, referenceOf } from './reference.js';
import { KNOWN } from '../dictionary.js';
import { directionClause, directionOf, claimStateOf, reasonCodesOf, STATE_TEXT, STATE_WORD, reasonTextPlain } from './state.js';
import { resolveTotals } from './totals.js';
import { moneyText, formatMinor, groupMinor, toMinor, isUnsafeBucket, UNSAFE_TOTAL_TEXT } from './money.js';
/** A total cell as words: the unavailable sentence when it keeps no exact number (NS). */
/** A currency is shown only after the normaliser accepted it: three letters, upper case. Anything else reads as unreadable, never as the raw text. */
const showCur = (c) => normCurrency(c) ?? 'an unreadable currency';
const fig = (cell, cur) => (isUnsafeBucket(cell) ? UNSAFE_TOTAL_TEXT : formatMinor(cell?.minor ?? 0, cur));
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
import { RULE_LABELS, ruleWords } from '../engine/derive/coverage.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/**
 * One excluded line. Decision 1 (parent, 22:38) and the ruling on it (01:44): the line's job is to let a bookkeeper find the money
 * again, so it names what the money is and when it was charged, and keeps the reference. The fee name and the day are independently
 * optional, because either one alone is a usable anchor; the reference is always there. Neither is ever invented: where the finding
 * states no fee, the line carries no fee name at all rather than a plausible-sounding one.
 */
export function excludedLine(x) {
  const who = x.id == null ? 'a finding' : (referenceOf(x.rank) || 'a finding');
  const money = x.minor == null ? (x.withheld ? 'a figure withheld' : 'a figure with no currency') : `${groupMinor(x.minor, x.currency)} ${showCur(x.currency)}`;
  const what = x.fee ? ` of "${mdText(x.fee, 80)}" fees` : '';
  const when = excludedDayWords(x.dayFrom, x.dayTo);
  return `- Kept out of every total: ${money}${what}${when ? ` from ${when}` : ''} (${who}), ${mdText(x.why, 240)}`;
}
/** The days an excluded figure came from, in words: "17 September", "3-5 March", "29 September to 12 October". A date that does
 *  not exist in the calendar (2026-02-30) is not turned into words: it returns null, so the line keeps its reference alone rather
 *  than printing a day the finding does not contain. */
export function excludedDayWords(from, to) {
  const one = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '')); if (!m) return null; const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]); const dt = new Date(Date.UTC(y, mo - 1, d)); if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null; return { y, mo, d }; };
  const a = one(from); if (!a) return null;
  const b = one(to);
  if (!b || (a.y === b.y && a.mo === b.mo && a.d === b.d)) return `${a.d} ${MONTHS[a.mo - 1]}`;
  if (a.y === b.y && a.mo === b.mo) return `${a.d}-${b.d} ${MONTHS[a.mo - 1]}`;
  return `${a.d} ${MONTHS[a.mo - 1]} to ${b.d} ${MONTHS[b.mo - 1]}`;
}
export const EU_FEE_NAMES = 'This tool has not yet seen a real settlement file from your store, and it knows no fee spelling used in one. On a real file from your store, fee lines may be listed as a line type we have not seen. That is a limit of this tool, not a sign that nothing was charged.';
export function reportMarkdown(report, opts = {}) {
  report = exportView(report, opts.book, { generatedAt: opts.generatedAt });
  const L = [];
  const tool = opts.tool ?? 'InvoiceGuard Core';
  const version = opts.version ? ` ${opts.version}` : '';
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  const resolved = opts.totals ?? resolveTotals(report ?? {});
  const h = report?.health ?? { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' };

  L.push('# Settlement fee audit: evidence report', '');
  L.push(`Built by ${tool}${version} from the files you uploaded. Nothing was sent anywhere, and nothing was stored.`);
  // UX review MEDIUM 5: a marketplace name from the seller's own file prints with an escaped dot ("Amazon\\.es"), because a
  // dot inside anything host-shaped is escaped so no viewer can turn the seller's text into a link (mdText). That escape is a
  // decision, not a typo, and the report says so once instead of leaving a reader to wonder.
  L.push('Words that came from your files are printed as they are, with one change: a dot inside something that looks like a web address is written with a backslash in front of it (Amazon\\.es), so no reader or viewer turns your own text into a link. The backslash is not part of the name.');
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
    summary.push(`- ${showCur(cur)}: ${sm.headline}`);
    if (sm.deadline) summary.push(`- ${showCur(cur)}: for ${sm.deadline.count} of those ${nounFor(sm.deadline.count, 'finding')}: ${mdText(sm.deadline.text, 600)}`);
    if (part.partial) L.push(`- ${showCur(cur)}: ${mdText(part.sentence, 700)}`);
    // The same words the page uses for this figure; "claimable" stays the internal field name. Each route label is printed beside the money it applies to.
    const routeCounts = new Map();
    for (const f of findings) if (claimStateOf(f) === 'claimable' && typeof f.money === 'number' && (f.currency ?? '') === cur && f.routeLabel) routeCounts.set(f.routeLabel, (routeCounts.get(f.routeLabel) ?? 0) + 1);
    const routeText = routeCounts.size ? `: ${[...routeCounts].map(([label, n]) => (routeCounts.size === 1 && n === b.claimable.count ? label : `${n} with "${label}"`)).join(', ')}` : '';
    L.push(`- ${showCur(cur)}: money you can point to in your own files ${fig(b.claimable, cur)} (${b.claimable.count} ${nounFor(b.claimable.count, 'finding')}${routeText}); needs review ${fig(b.needsReview, cur)} (${b.needsReview.count}${dupHeldNote(findings, cur) ? ';' + dupHeldNote(findings, cur).replace(/\.$/, '') : ''}); estimate ${fig(b.estimate, cur)} (${b.estimate.count}, never counted)`);
  }
  if ((h.rulesRun ?? []).some((r) => r === 'D3' || r === 'D9') || (report?.findings ?? []).some((f) => f.rule === 'D3' || f.rule === 'D9')) L.push(`- A fee that was always wrong, with no step in its history, is shown as an estimate and never as money we can point to in your files. This is true today of the dimension and weight checks (${ruleWords('D3')}; ${ruleWords('D9')}): they are not in any claimable total until a verified fee table lets the tool compute the correct fee. A total of zero for them means 'not computed', not 'nothing is wrong'.`);
  if (currencies.length > 1) L.push('- Each currency is added up on its own. Two currencies are never added together, and nothing is converted.', '');
  if (summary.length) L.splice(summaryIdx, 0, '## In short', '', ...summary, 'The full totals, with the limits of each figure, are further down.', '');
  if (resolved.heldNoCurrency?.text) L.push(`- ${mdText(resolved.heldNoCurrency.text, 300)}`);
  for (const x of resolved.excluded) L.push(excludedLine(x));
  L.push('');

  // A3: which fees a figure is made of, and where in the file each part comes from. Three kinds of figure stay apart, and a held figure is shown with
  // its reason and said to be in no total.
  const feeBlock = feeTypeBreakdown({ findings, totals: resolved });
  const feeSaid = feeTypeSentence(feeBlock);
  if (feeBlock.checks.reportTotalsAgree === false) {
    // A figure whose agreement check failed is not printed. What each side says is.
    const mm = feeTypeMismatches(feeBlock, resolved);
    L.push('## Fees by type', '');
    // Two causes, said differently. A refused figure leaves BOTH views with no number: that is not a disagreement, and saying "they do not agree"
    // would be a claim about two figures that do not exist. The figures are still withheld, and the refusal is named.
    const refusedCur = Object.keys(feeBlock.refusedKinds ?? {});
    L.push(mdText(refusedCur.length && !mm.length
      ? `A figure in ${refusedCur.join(', ')} was refused, so neither the fee-type figures nor the report's own totals have a number for that money. No total is given for it.`
      : 'The fee-type figures are not shown, because they do not agree with the report\'s own totals. They stay out until the two say the same thing.', 400), '');
    for (const m of mm.slice(0, 12)) L.push(`- ${mdText(m.text, 300)}`);
    if (mm.length > 12) L.push(`- and ${mm.length - 12} more`);
    if (!mm.length && !refusedCur.length) L.push('- The report\'s own totals could not be matched to the fee-type figures.');
    L.push('');
  } else if (feeSaid) {
    L.push('## Fees by type', '');
    L.push(mdText(feeSaid, Math.max(1400, feeSaid.length + 10)), ''); // never cut: a cut would drop the held and no-currency clauses at the tail
    const fmtRows = (list, cap = 6) => { const byFile = new Map(); for (const r of list.filter((x) => Number.isInteger(x?.file) && x.file >= 0 && Number.isInteger(x?.line)).slice(0, cap)) byFile.set(r.file + 1, [...(byFile.get(r.file + 1) ?? []), r.line]); const t = [...byFile].map(([f, lines]) => `file ${f} ${lines.length === 1 ? `line ${lines[0]}` : `lines ${lines.join(', ')}`}`).join(', '); return t + (list.length > cap ? ` and ${list.length - cap} more` : ''); };
    for (const c of [...feeBlock.currencies, ...(feeBlock.unknownCurrency ? [feeBlock.unknownCurrency] : [])]) {
      L.push(`### ${c.currency == null ? 'No currency stated' : showCur(c.currency)}`, '');
      for (const t of c.types) {
        // Two lists, never one: the rows that make up the figure, and the rows that only show the old price it is measured against.
        const figure = t.money === 0 && t.count > 0 && !t.refs.length ? 'listed, no figure' : (c.currency == null ? 'listed, no figure' : moneyText(t.minor, c.currency));
        L.push(`- ${mdText(t.feeWords ?? t.feeLine, 120)}: ${figure} (${KIND_WORD[t.kind] ?? t.kind})${t.heldBecause.length ? `: ${mdText(t.heldBecause.join('; '), 240)}` : ''}`);
        if (t.refs.length) L.push(`  - The rows that make up this figure: ${fmtRows(t.refs)}`);
        if (t.baselineRefs.length) L.push(`  - The rows showing the old price: ${fmtRows(t.baselineRefs)}`);
      }
      L.push('');
    }
  }

  const ruleSet = [...new Set(findings.map((f) => f?.rule))];
  const lim = [...new Map(ruleSet.flatMap((r) => limitsFor(r, report?.params)).map((l) => [l.id, l])).values()];
  if (lim.length) {
    L.push('## Limits that change how to read these findings', '');
    for (const l of lim) L.push('- ' + mdText(limitLine(l), 600));
    L.push('');
  }
  if (report?.ok !== false) {
    L.push('## Findings', '');
    if (findings.length) L.push(mdText(REFERENCE_NOTE, 400), '');
    if (!findings.length) {
      L.push('No findings. That does not mean there are no errors: read what could not be checked below.', '');
    }
    const currencies = [...new Set(findings.map((f) => String(f.currency ?? '').toUpperCase()).filter(Boolean))];
    if (currencies.length > 1) L.push(`Findings are listed currency by currency (${currencies.map(showCur).join(', ')}), largest first inside each currency. Amounts in different currencies are never compared or added, so the number in a heading names the files, not a ranking across currencies.`, '');
    const detailCap = detailCapOf(opts.detailCap);
    findings.slice(0, detailCap).forEach((f, i) => {
      const rank = i + 1;
      const state = claimStateOf(f);
      const reasons = reasonCodesOf(f);
      const next = nextStep(f, { rank, state, fileNames: opts.fileNames ?? [], generatedAt: opts.generatedAt, detailCap: opts.detailCap });
      L.push(`### ${rank}. ${mdText(titleText(f, rank, 300, KNOWN), 300)}`, '');
      L.push(`- Rule ${mdText(RULE_LABELS[f.rule] ?? 'Finding', 80)}${f.sku ? `, SKU ${mdText(skuText(f.sku, rank), 80)}` : ''}${f.firstDay ? `, first posted ${mdText(f.firstDay, 20)}` : ''}${f.lastDay ? `, last posted ${mdText(f.lastDay, 20)}` : ''}`);
      L.push(`- Claim state: ${STATE_WORD[state] ?? 'not described in this report'}`);
      { const cl2 = calendarLine(f); if (cl2) L.push(`- Fee calendar: ${mdText(cl2, 700)}`); }
      { const rs = referralStatement(f, f.marketplace); if (rs) L.push(`- Referral category: ${mdText(rs, 600)}`); }
      if (reasons.length) L.push(`- Why it is flagged: ${mdText(reasonTextPlain(reasons), 600)}`);
      { // every money line goes through figureFor and the one formatter: a figure it refuses, or a currency it does not know, is said out loud, never printed
        const both = figureFor(f, state);
        const one = (v) => { const g = figureFor({ money: v, currency: f.currency }, 'needs_review'); return g.status === 'ok' ? (g.currency == null ? `${formatMinor(toMinor(v, null), null)} (no currency stated)` : `${formatMinor(g.minor, g.currency)} ${g.currency}`) : null; };
        if (both.status === 'refused') L.push(`- Money: not shown, because the finding carries ${mdText(both.why, 200)}.`);
        else {
          if (typeof f.money === 'number') { const t = one(f.money); L.push(t == null ? '- Money: not shown, because the figure or its currency is not valid data.' : `- Money: ${t}${(f.holds ?? []).some((h) => h.dupLines || h.nearDupLines) ? '; may be double counted, unverified' : ''}${directionClause(f, (x) => one(x) ?? 'an amount that is not valid data') ? `, ${directionClause(f, (x) => one(x) ?? 'an amount that is not valid data')}` : ''}`); }
          if (typeof f.extraMoney === 'number') { const t = one(f.extraMoney); L.push(t == null ? `- ${state === 'advisory' ? 'Cost observation' : 'Estimate'}: not shown, because the figure or its currency is not valid data.` : `- ${state === 'advisory' ? 'Cost observation' : 'Estimate'}: ${t} (${state === 'advisory' ? 'a cost, not money to recover; never counted in any total' : 'an estimate, never counted in any total'})`); }
        }
      }
      if (f.money == null && f.extraMoney == null) L.push('- Money: none calculated for this finding');
      if (f.units != null) L.push(`- Units affected: ${mdText(String(f.units), 20)}`);
      if (f.orders != null) L.push(`- Orders affected: ${mdText(String(f.orders), 20)}`);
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
      if (next.blockers.length) { L.push(next.paste === '' && Array.isArray(f.claimHold) && f.claimHold.length ? '- Why this is in needs review:' : '- Before sending, note:'); for (const b of next.blockers) L.push('  - ' + mdText(b, 300)); }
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
        items.slice(0, MD_HELD_PER_RULE).forEach(({ u, index }) => L.push(`- ${mdText(ruleWords(u.rule), 80)} ${u.sku ? mdText(skuText(u.sku, index + 1), 80) : ''}: ${mdText(dataText(u.reason, 300), 300)}`));
        if (items.length > MD_HELD_PER_RULE) L.push(`- ${mdText(ruleWords(rule), 80)}: and ${items.length - MD_HELD_PER_RULE} more ${nounFor(items.length - MD_HELD_PER_RULE, 'line')} held, counted in report.json (uncheckedSummary)`);
      }
      L.push('');
    }
  }

  L.push('## Report health', '');
  // What ran and what did not is printed once, under "What was read", when the engine's coverage says it per rule.
  const perRuleShown = Array.isArray(report?.coverage?.perRule) && report.coverage.perRule.length > 0;
  if (!perRuleShown) L.push(`- Checks run: ${mdText((h.rulesRun ?? []).map(ruleWords).join('; '), 400) || 'none'}`);
  if (!perRuleShown) for (const n of h.rulesNotRun ?? []) L.push(`- Not run (${mdText(n.rules.map(ruleWords).join('; '), 300)}): ${mdText(dataText(n.reason, 400), 400)}`);
  for (const n of h.rejected ?? []) L.push(`- File ${n.file + 1} rejected: ${mdText(dataText(n.message, 300), 300)}`);
  for (const n of h.notes ?? []) L.push('- ' + mdText(dataText(n, 300), 300));
  for (const n of h.blindSpots ?? []) L.push('- Blind spot: ' + mdText(dataText(n, 300), 300));
  if (h.dictionary) L.push(`- Line dictionary: ${mdText(h.dictionary, 120)}`);
  L.push('');

  if (opts.files?.length) {
    L.push('## What is in this bundle', '');
    for (const f of opts.files) L.push(`- ${mdText(f.name, 120)}: ${mdText(f.what ?? '', 240)}`);
    if (!opts.files.some((f) => f.name === 'MANIFEST.txt')) L.push('- MANIFEST.txt: the SHA-256 of every file here and of every file you uploaded, so each number can be matched back to the exact file it came from.');
    L.push('');
  }

  if (opts.reproduction?.length) {
    const exact = opts.reproduction.filter((r) => r.status === 'exact').length;
    const uncited = opts.reproduction.filter((r) => r.status === 'needs_uncited_rows');
    L.push('## Reproducibility of the numbers', '');
    L.push(`- ${exact} of ${opts.reproduction.length} ${nounFor(opts.reproduction.length, 'finding')} rebuild exactly from the rows they cite plus the inputs they state.`);
    for (const r of uncited) L.push(`- Finding ${r.rank}: the figure also needs rows it does not cite. ${mdText(r.note, 300)}`);
    const other = opts.reproduction.filter((r) => !['exact', 'needs_uncited_rows'].includes(r.status));
    // A reproduction state is a value the report passes between modules, never a word for the person reading the report.
    const REPRO_WORD = { estimate: 'the figure is an estimate, not arithmetic on the cited rows', no_money: 'the finding states no figure to rebuild', not_checked: 'the figure was not checked against the cited rows', unreadable: 'the cited rows could not be read back from the file' };
    for (const r of other) L.push(`- Finding ${r.rank}: ${REPRO_WORD[r.status] ?? 'the figure could not be rebuilt from the cited rows'}. ${mdText(r.note, 240)}`);
    L.push('');
  }

  L.push('## What to send, in order', '');
  const claimable = findings.slice(0, detailCapOf(opts.detailCap)).map((f, i) => ({ rank: i + 1, f })).filter((x) => claimStateOf(x.f) === 'claimable');
  const routed = claimable.filter((x) => hasRouteFiles(x.f));
  const anyRoute = findings.some((f) => hasRouteFiles(f));
  L.push('1. findings.csv: the list. Every row states whether it is money we can point to in your files, needs a person to decide, or is only an estimate.');
  if (claimable.length) {
    const first = claimable[0];
    L.push(`2. evidence-${first.rank}.csv: the rows behind finding ${first.rank} (${mdText(ruleWords(first.f.rule), 80)}), quoted from your own file, cell for cell. This is what answers "where does this number come from".`);
    if (routed.length) L.push(`3. case-text-${routed[0].rank}.txt: paste this into the claim description for finding ${routed[0].rank}; it carries the same figure and its limits.`);
    if (claimable.length > 1) L.push(`   The other findings with money we can point to are ${claimable.filter((x) => x.rank !== first.rank).slice(0, 50).map((x) => x.rank).join(', ')}${claimable.length > 51 ? ` and ${claimable.length - 51} more` : ''}; each has its own evidence-<n>.csv${routed.length ? ' and, where a route is verified for the store, case-text-<n>.txt' : ''}.`);
  } else {
    L.push('2. There is no money here we can point to in your files as it stands: start with the rows that need a person to decide, which say what is missing before a claim can be made.');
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
