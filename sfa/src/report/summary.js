// The "In short" figures, derived once. report.md renders from this and so does the page: nothing else computes them.
// Every figure here already exists in the totals (report.json) or the findings; this view invents no total.
import { resolveTotals } from './totals.js';
import { exportView } from './view.js';
import { formatMinor, fromMinor, isUnsafeBucket, UNSAFE_TOTAL_TEXT } from './money.js';
/** A bucket's figure as words: the unavailable sentence when it keeps no exact number, else the exact figure. */
const fig = (cell, cur) => (isUnsafeBucket(cell) ? UNSAFE_TOTAL_TEXT : formatMinor(cell?.minor ?? 0, cur));
const cellOut = (cell, cur) => (isUnsafeBucket(cell) ? { minor: null, money: null, count: cell.count ?? 0, unsafe: true } : { minor: cell.minor, money: fromMinor(cell.minor, cur), count: cell.count });
import { partialInfo } from './partial.js';
import { clean, nounFor } from './text.js';
import { READY_NO_DEADLINE } from './claim-form.js';

/**
 * summaryOf(report, { book, totals, generatedAt }) ->
 *  {
 *    warnings: { partial: string|null, dataQuality: string[] },          // to sit above everything else
 *    byCurrency: { <CUR>: {
 *      claimable: { minor, money, count },                               // the gate's figure, unchanged
 *      notClaimed: { minor, money, count },                              // needsReview
 *      parts: [{ key: 'ready'|'held'|'pastWindow'|'noRoute', minor, money, count, heldBy? }],  // non-empty parts only; they add to claimable.minor
 *      mixed: boolean,                                                   // more than one part
 *      headline: string,                                                 // the sentence, without the currency prefix
 *      deadline: { count, text } | null,                                 // the no-deadline sentence for you-can-ask-Amazon-about findings, or null
 *    } },
 *    note: string|null
 *  }
 * `key: 'ready'` is the internal name; the seller-facing word is "you can ask Amazon about" and the sentences already say it.
 */
import { dupHeldNote } from './dup-label.js';
import { heldUntilText } from './state.js';
export function summaryOf(report, opts = {}) {
  const view = exportView(report ?? {}, opts.book, { generatedAt: opts.generatedAt });
  const findings = Array.isArray(view?.findings) ? view.findings : [];
  const resolved = opts.totals ?? resolveTotals(view ?? {});
  const part = partialInfo(view, opts.book);
  const byCurrency = {};
  for (const [cur, b] of Object.entries(resolved.byCurrency)) {
    let headline = ''; let deadline = null;
    const heldCodes = Object.keys(b.filing?.heldBy ?? {});
    const heldWhy = heldUntilText(heldCodes);
    const cl = b.claimable; const fl = b.filing ?? {};
    const rd = fl.ready ?? { minor: 0, count: 0 }; const hd = fl.held ?? { minor: 0, count: 0 }; const nr = fl.noRoute ?? cl; /* deliberate, fail closed: with no filing data every claimable figure is listed as no claim route stated and none as ready (pinned by test/final-review/summary-missing-filing.test.js) */ const pw = fl.pastWindow ?? { minor: 0, count: 0 };
    const notClaimed = `${b.needsReview.count || b.needsReview.minor ? `${fig(b.needsReview, cur)} is not claimed (${b.needsReview.count}).${dupHeldNote(findings, cur)} ` : 'None of this money is set aside as not claimed. '}These figures are separate and are not added together.`;
    // The figure and what can be said about it stay together. A single number labelled ready never includes money we cannot tell the seller how to claim.
    const parts = [];
    if (rd.count || rd.minor) parts.push(`${fig(rd, cur)} you can ask Amazon about (${rd.count})`);
    if (hd.count || hd.minor) parts.push(`${fig(hd, cur)} that you cannot file yet, held until ${heldWhy} (${hd.count})`);
    if (pw.count || pw.minor) parts.push(`${fig(pw, cur)} that is past the window you entered, so it cannot be claimed now on that window (${pw.count})`);
    if (nr.count || nr.minor) parts.push(`${fig(nr, cur)} with no claim route stated, so the claim requirements are not stated here (${nr.count})`);
    if (!cl.count && !cl.minor && !isUnsafeBucket(cl)) headline = (`no money we can point to in your files. ${notClaimed}`);
    else if (isUnsafeBucket(cl)) headline = (`${UNSAFE_TOTAL_TEXT} in ${cl.count} ${nounFor(cl.count, 'finding')}${parts.length ? `. Of that: ${parts.join('; ')}` : ''}. ${notClaimed}`);
    else if (parts.length === 1 && (rd.count || rd.minor)) headline = (`${fig(rd, cur)} you can ask Amazon about (${rd.count} ${nounFor(rd.count, 'finding')}). ${notClaimed}`);
    else if (parts.length === 1 && (hd.count || hd.minor)) headline = (`${fig(hd, cur)} found in ${hd.count} ${nounFor(hd.count, 'finding')}, and none of it can be filed yet: it is held until ${heldWhy}. ${notClaimed}`);
    else if (parts.length === 1 && (pw.count || pw.minor)) headline = (`${fig(pw, cur)} found in ${pw.count} ${nounFor(pw.count, 'finding')}, and none of it can be claimed now: the window you entered has passed. ${notClaimed}`);
    else if (parts.length === 1) headline = (`${fig(nr, cur)} found in ${nr.count} ${nounFor(nr.count, 'finding')}. No claim route is stated for any of it, so the claim requirements are not stated here. This is a limit on what we know, not a finding that the charges are fine. ${notClaimed}`);
    else headline = (`${fig(cl, cur)} found in ${cl.count} ${nounFor(cl.count, 'finding')}. Of that: ${parts.join('; ')}. ${notClaimed}`);
    // A ready figure whose store states no deadline says so in the same block, so it does not read as having time.
    const noDl = findings.filter((f) => f.filingState === 'ready' && f.deadlineUnconfirmed && String(f.currency ?? '').toUpperCase() === cur).length;
    if (noDl) deadline = { count: noDl, text: READY_NO_DEADLINE };
    const mk = (key, v) => ({ key, ...cellOut(v, cur) });
    const partsOut = [['ready', rd], ['held', hd], ['pastWindow', pw], ['noRoute', nr]].filter(([, v]) => v.count || v.minor || isUnsafeBucket(v)).map(([k, v]) => (k === 'held' ? { ...mk(k, v), heldBy: fl.heldBy ?? {} } : mk(k, v)));
    byCurrency[cur] = {
      claimable: cellOut(cl, cur),
      notClaimed: cellOut(b.needsReview, cur),
      parts: partsOut, mixed: partsOut.length > 1, headline, deadline,
    };
  }
  return {
    warnings: { partial: part.partial ? clean(part.sentence, 700) : null, dataQuality: (Array.isArray(view?.dataQuality) ? view.dataQuality : []).map((d) => clean(d, 700)) },
    byCurrency,
    note: resolved.note ? clean(resolved.note, 600) : null,
  };
}
