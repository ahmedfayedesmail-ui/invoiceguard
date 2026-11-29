// The "next logical step" layer. Every word here is derived from data the engine already holds:
// the rule and kind, the claim state and its reason codes, the rows cited, and the claim window
// the seller entered (if any). Nothing is invented, and when the data does not say, the export
// says that it does not say.
import { STATE_TEXT, reasonCodesOf, reasonLine, claimLanguageAllowed } from './state.js';
import { dataText, skuText, titleText, nounFor } from './text.js';
import { KNOWN } from '../dictionary.js';
import { EU_STORES } from './eu.js';
import { marketOf, EU_UNVERIFIED, claimChecklist, attachFor, reimbursedCheck, windowConflict, statedWindow, duplicateClaimWarning } from './claim-checklist.js';

const ACTIONS = {
  D1: {
    claimType: 'Fulfilment fee correction',
    action: 'Ask Seller Support to check the fulfilment fee on the order items listed and to correct the fee that was charged.',
    needs: 'the rows below, the date the higher per-unit fee first appears, and the earlier per-unit fee it replaced',
  },
  D2: {
    claimType: 'Fee schedule question (account level)',
    action: 'Ask Seller Support which fee change took effect on that date and to send the fee schedule it came from. This is a question about the change, not a per-order correction.',
    needs: 'the date the change appears, the items it covers, and the percentage change',
  },
  D3: {
    claimType: 'Product dimension or weight correction',
    action: 'Check the product dimensions and weight in Seller Central against the measurements you entered, and ask for a re-measure if they differ.',
    needs: 'your own measurements, the Fee Preview row, and a dated size-tier table if a fee tier is to be named',
  },
  D4: {
    claimType: 'Charged fee vs Fee Preview',
    action: 'Ask Seller Support why the charged fulfilment fee is higher than the Fee Preview figure for these SKUs.',
    needs: 'the Fee Preview row for the SKU, the charged fee lines, and the date the Fee Preview was downloaded',
  },
  D5: {
    claimType: 'Referral fee correction',
    action: 'Ask Seller Support why the referral rate changed at a similar item price, and to correct the commission charged on the order lines listed.',
    needs: 'the order lines on both sides of the change and the item price in each',
  },
  D6: {
    claimType: 'Surcharge correction',
    action: 'Compare what you were charged with and without the surcharge against the rate and start date you entered, and ask Seller Support to explain or correct the difference. We do not know whether Amazon shows the surcharge as its own settlement line or inside the fulfilment fee line, so check both.',
    needs: 'the fulfilment fee lines for the period, any separate surcharge line you find, and the source of the rate you entered',
  },
  D7: {
    claimType: 'Line classification question',
    action: 'Ask Seller Support what these lines are and which order they belong to, before treating them as a fee problem.',
    needs: 'the lines below with their amount type and description',
  },
  D8: {
    claimType: 'Duplicate charge investigation',
    action: 'Ask Seller Support whether every field being identical means the line was charged twice, and to reverse one if it was.',
    needs: 'every identical line, with its shipment and adjustment ids',
  },
  D9: {
    claimType: 'Size tier review',
    action: 'Confirm your measurements first. Only then ask whether the size tier used for the fee differs from the tier your measurements fall in.',
    needs: 'your measurements, the tier table you loaded with its source and dates, and the Fee Preview dimensions',
  },
};

const BLOCKERS = {
  needs_review: 'Do not treat the figure as settled yet: confirm the condition named above first.',
  estimate_only: 'This figure needs a table you load and your own measurements. It is not a charge found in your file.',
  unreliable_file: 'Re-download the settlement report first: the copy you uploaded does not add up to its own total.',
  unverified_file: 'Re-download the settlement report with its summary row, so completeness can be checked before anything is sent.',
  listing_only: 'There is no money figure here to act on; this is a list to review.',
  advisory: 'This is a cost observation, not an amount to claim. Do not open a case for it.',
};

// The days left are counted from an as-of date the audit was given, not from today. The as-of date is date minus daysLeft
// (exact arithmetic on the engine's own two fields), and it is printed, with a warning when it is before the day this report
// was generated.
function asOfText(d, ctx) {
  const t = Date.parse(`${d.date}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isInteger(d.daysLeft)) return ' on the window you entered, counted from a date this report cannot state';
  const asOf = new Date(t - d.daysLeft * 86400000).toISOString().slice(0, 10);
  const gen = ctx?.generatedAt ? String(ctx.generatedAt).slice(0, 10) : null;
  const stale = gen && /^\d{4}-\d{2}-\d{2}$/.test(gen) && asOf < gen ? ` That as-of date is before this report was generated on ${gen}, so the real time left is shorter${d.date < gen ? ' and this deadline date has already passed' : ''}.` : '';
  return `, counted from ${asOf}, the as-of date given with the window${stale ? '.' + stale.replace(/\.$/, '') : ''}`;
}

export function nextStep(finding, ctx = {}) {
  const rank = ctx.rank ?? 1;
  const state = ctx.state ?? finding.claimState ?? 'needs_review';
  const reasons = reasonCodesOf(finding);
  const map = ACTIONS[finding.rule] ?? null;
  const mk = marketOf(finding, ctx); const eu = !!mk && EU_STORES.includes(mk);
  const attach = [`evidence-${rank}.csv (the rows this finding is built from)`];
  // Neutral names: a case goes to a third party, and a file named after the seller's company would tell them who he is.
  // The real uploaded names stay in MANIFEST.txt and in the evidence CSV's file_name column.
  (ctx.fileNames ?? []).forEach((_name, i) => attach.push(`your uploaded file ${i + 1} (listed in MANIFEST.txt with its SHA-256)`));
  if (finding.rule === 'D3' || finding.rule === 'D9') attach.push('your own measurements (the values you entered)');
  if (finding.rule === 'D9' || finding.rule === 'D6') attach.push('the dated source of the rate or tier table you loaded');
  // What the seller must supply themselves: our bundle is their own data, never proof that Amazon erred.
  for (const item of attachFor(finding, { marketplace: ctx.marketplace, checklists: ctx.checklists })) if (!attach.includes(item)) attach.push(item);
  if (mk && EU_STORES.includes(mk)) attach.length = 0; // no attach list for a store with no verified route

  const d = finding.deadline;
  let deadline = null;
  let deadlineText;
  if (d && d.date) {
    deadline = { date: d.date, daysLeft: d.daysLeft ?? null, windowPassed: !!d.windowPassed, basis: d.basis ?? '' };
    deadlineText = d.windowPassed
      ? `The window you entered passed on ${d.date}. You can still ask, but state the date the fee posted and that the window you were using has passed.`
      : `Aim to send this by ${d.date} (${d.daysLeft} ${nounFor(d.daysLeft, 'day')} left${asOfText(d, ctx)}). ${d.basis ?? ''}`.trim();
  } else {
    deadlineText = 'We have not confirmed a deadline for this claim: no claim window was entered and this tool does not know the real one. Check Seller Central.';
  }

  const action = eu ? EU_UNVERIFIED(mk) : map ? map.action : `No specific next step is defined for rule ${finding.rule ?? 'unknown'}. Read the rows below and decide whether to ask Seller Support about them.`;
  const blockers = [];
  const stateBlocker = BLOCKERS[state];
  if (stateBlocker) blockers.push(stateBlocker);
  for (const r of reasons) blockers.push(reasonLine(r));
  if (finding.windowNote) blockers.push(finding.windowNote);
  if (finding.refsTruncated) blockers.push(`Only the first ${finding.refs?.length ?? 0} of ${finding.refsTotal} rows are listed; the rest are counted, not shown.`);
  const checklist = claimChecklist(finding, { checklists: ctx.checklists, marketplace: ctx.marketplace });
  const conflict = windowConflict(finding, { checklist });
  if (conflict?.holds) blockers.push(`HELD_CLAIM_WINDOW_CONFLICT: ${conflict.text}`);

  // The claim window the researched page states, counted from the earliest charge in the finding: that is the deadline that runs out first.
  const sw = statedWindow(finding, { checklist, asOf: ctx.asOf });
  if (sw?.chargeDate && sw.latestDate) {
    const left = sw.daysLeft == null ? ' Days left need a reference date, so none is counted here.' : sw.passed ? ` As of ${sw.asOf} that date has passed by ${Math.abs(sw.daysLeft)} ${nounFor(Math.abs(sw.daysLeft), 'day')}.` : ` As of ${sw.asOf}, ${sw.daysLeft} ${nounFor(sw.daysLeft, 'day')} remain.`;
    deadlineText = `Amazon's page for this claim gives ${sw.text}. The earliest charge in this finding posted on ${sw.chargeDate}, so the earliest deadline is ${sw.latestDate}; later charges in the finding run out later, not on the same day.${left} Confirm the window in Seller Central. ${deadlineText}`;
  }

  const money = typeof finding.money === 'number' ? `${finding.money.toFixed(2)} ${finding.currency ?? ''}`.trim() : null;
  const estimate = typeof finding.extraMoney === 'number' ? `${finding.extraMoney.toFixed(2)} ${finding.currency ?? ''}`.trim() : null;
  const canClaim = claimLanguageAllowed(finding, state);
  const figure = canClaim ? (money ? `Calculated difference: ${money}.` : '') : state === 'advisory' ? (estimate ? `Cost observation (not an amount to claim): ${estimate}.` : '') : state === 'estimate_only' ? (estimate ? `Estimate (not claimable): ${estimate}.` : '') : money ? `Amount in question, not claimable as it stands: ${money}.` : estimate ? `Amount in question, not claimable as it stands: ${estimate}.` : '';

  const paste = [
    `About ${finding.sku ? `SKU ${skuText(finding.sku, rank)}` : 'these lines'}${finding.firstDay ? `, first posted ${finding.firstDay}` : ''}: ${titleText(finding, rank, 200, KNOWN)}.`,
    figure,
    map && !eu ? `What I am asking for: ${map.claimType.toLowerCase()}.` : '',
    map && !eu ? `Attached: ${map.needs}.` : '',
  ].filter(Boolean).join(' ');

  return {
    claimType: eu ? null : map?.claimType ?? null,
    action,
    attach,
    needs: eu ? null : map?.needs ?? null,
    deadline,
    deadlineText,
    blockers,
    paste,
    state,
    stateText: STATE_TEXT[state] ?? '',
    checklist,
    conflict,
    attachBySeller: eu ? [] : attachFor(finding, { marketplace: ctx.marketplace, checklists: ctx.checklists }),
    statedWindow: statedWindow(finding, { checklist, asOf: ctx.asOf }),
    duplicateWarning: duplicateClaimWarning(checklist),
    reimbursedCheck: reimbursedCheck(),
    basis: [`rule ${finding.rule ?? 'unknown'}`, `claim state ${state}`, finding.deadline?.basis ? 'claim window entered by the seller' : 'no claim window in the data'],
  };
}
