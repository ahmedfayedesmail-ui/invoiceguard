// The "next logical step" layer. Every word here is derived from data the engine already holds:
// the rule and kind, the claim state and its reason codes, the rows cited, and the claim window
// the seller entered (if any). Nothing is invented, and when the data does not say, the export
// says that it does not say.
import { STATE_TEXT, reasonCodesOf, reasonLinePlain, claimLanguageAllowed } from './state.js';
import { quotedNote, dataText, skuText, titleText, nounFor } from './text.js';
import { KNOWN } from '../dictionary.js';
import { routeVerified } from './routes.js';
import { detailCapOf } from './bounds.js';
import { marketOf, EU_UNVERIFIED, claimChecklist, windowSettled, windowNotConfirmedLine, attachFor, reimbursedCheck, windowConflict, statedWindow, duplicateClaimWarning } from './claim-checklist.js';
import { amountText } from './money.js';
import { ruleWords } from '../engine/derive/coverage.js';

const ACTIONS = {
  D1: {
    claimType: 'Fulfilment fee correction',
    action: 'Before you ask, check that Amazon did not announce a fee change that covers these dates; this tool does not compare the step with Amazon\'s published rates. Then ask Seller Support to check the fulfilment fee on the order items listed and to correct the fee that was charged.',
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

// ES, FR, IT and UK, rule D1: what the fee step may be and what is documented, never a claim route or a window stated as fact.
// The widget sentence prints only for a store the cited EU policy document names. DE has its own Amazon PDF with the same two
// sentences, but the owner's scope note holds the DE text back; NL, PL, SE, BE and IE have no source at all and get the
// not-verified line only. The sources are in docs/research/eu-fba-fee-dispute-routes.md; none is named in code a browser loads.
const D1_EU_WIDGET_STORES = ['ES', 'FR', 'IT', 'UK'];
const D1_EU_ACTION = 'This fee step may be a measurement or size-tier effect: compare your measurements with the dimensions Amazon used. If they differ, the documented EU route is the remeasure widget described in Amazon\'s EU policy documents (for dimensions and size tier only; type \"remeasure\" into the search bar). For the EU stores we found no public Amazon source, in anything we could read, on refunds of past fees or how far back. It may also be a published rate-card change, not an overcharge.';
// The next-step sentence prints whole in report.md, evidence.txt and on the page. One cap for all of them, because the page
// shows what the export writes: a longer sentence must never be cut in one place and shown in full in the other (S-18).
export const NEXT_STEP_CAP = 700;
export function nextStep(finding, ctx = {}) {
  const rank = ctx.rank ?? 1;
  const state = ctx.state ?? finding.claimState ?? 'needs_review';
  const reasons = reasonCodesOf(finding);
  const map = ACTIONS[finding.rule] ?? null;
  const mk = marketOf(finding, ctx); const eu = !routeVerified(mk); // eu: no verified route for this store, including a blank or unknown one
  // Past the detail cap no evidence file is written for the finding, so none is named.
  const attach = rank <= detailCapOf(ctx.detailCap) ? [`evidence-${rank}.csv (the rows this finding is built from)`] : [];
  // Neutral names: a case goes to a third party, and a file named after the seller's company would tell them who he is.
  // The real uploaded names stay in MANIFEST.txt and in the evidence CSV's file_name column.
  (ctx.fileNames ?? []).forEach((_name, i) => attach.push(`your uploaded file ${i + 1} (listed in MANIFEST.txt with its SHA-256)`));
  if (finding.rule === 'D3' || finding.rule === 'D9') attach.push('your own measurements (the values you entered)');
  if (finding.rule === 'D9' || finding.rule === 'D6') attach.push('the dated source of the rate or tier table you loaded');
  // What the seller must supply themselves: our bundle is their own data, never proof that Amazon erred.
  for (const item of attachFor(finding, { marketplace: ctx.marketplace, checklists: ctx.checklists })) if (!attach.includes(item)) attach.push(item);
  if (eu) attach.length = 0; // no attach list for a store with no verified route

  const d = finding.deadline;
  let deadline = null;
  let deadlineText;
  if (d && d.date) {
    const se = d.sellerEntered === true;
    deadline = { date: d.date, windowPassed: !!d.windowPassed, sellerEntered: se, basis: d.basis ?? '' };
    // A date the seller typed always prints with the engine's basis sentence (it says this tool does not know the real window). A date from a
    // researched window prints under its own wording, so it never reads "you entered".
    const who = se ? 'The window you entered' : 'The window read from the cited source';
    const tail = d.windowPassed ? ' You can still ask, but state the date the fee posted and that the window has passed.' : '';
    deadlineText = `${who} ${d.windowPassed ? "passed" : "ends"} on ${d.date}.${tail} ${d.basis ?? ''}`.replace(/\s+/g, ' ').trim();
  } else {
    deadlineText = 'We have not confirmed a deadline for this claim: no claim window was entered and this tool does not know the real one. Check Seller Central.';
  }

  const action = eu ? (finding.rule === 'D1' && D1_EU_WIDGET_STORES.includes(String(mk ?? '').toUpperCase()) ? `${EU_UNVERIFIED(mk)} ${D1_EU_ACTION}` : EU_UNVERIFIED(mk)) : map ? map.action : `No specific next step is defined for ${ruleWords(finding.rule ?? null)}. Read the rows below and decide whether to ask Seller Support about them.`;
  const blockers = [];
  // BREAK 2: a set held for completeness is not a file with a missing summary row, so its blocker is the remedy that can help. The finding carries
  // the marker the gate set, never a phrase read back out of prose.
  const stateBlocker = state === 'unverified_file' && finding.splitHeld ? 'Bring the rest of the settlement, or confirm that these files are all of it. Until then nothing from them is counted.' : BLOCKERS[state];
  if (stateBlocker) blockers.push(stateBlocker);
  for (const r of reasons) blockers.push(reasonLinePlain(r));
  if (finding.windowNote) blockers.push(finding.windowNote);
  if (finding.refsTruncated) blockers.push(`Only the first ${finding.refs?.length ?? 0} of ${finding.refsTotal} rows are listed; the rest are counted, not shown.`);
  const checklist = claimChecklist(finding, { checklists: ctx.checklists, marketplace: ctx.marketplace });
  // Whether the window is settled is said beside the date the seller entered, so a date never reads as a deadline we stand behind.
  if (deadline) deadlineText += deadline.sellerEntered ? ' This is the date you entered, not a deadline we confirm.' : windowSettled(checklist) ? ' The Amazon pages we hold state this window as settled.' : ' We have not settled the real window for this claim, so treat this as an estimate, not a deadline we confirm.';
  { const nc = windowNotConfirmedLine(checklist); if (nc && !deadlineText.includes(nc)) deadlineText += ` ${nc}`; }
  const conflict = windowConflict(finding, { checklist });
  if (conflict?.holds) blockers.push(`HELD_CLAIM_WINDOW_CONFLICT: ${conflict.text}`);

  // The claim window the researched page states, counted from the earliest charge in the finding: that is the deadline that runs out first.
  const sw = statedWindow(finding, { checklist, asOf: ctx.asOf });
  if (sw?.chargeDate && sw.latestDate) {
    deadlineText = `Amazon's page for this claim gives ${sw.text}. The earliest charge in this finding posted on ${sw.chargeDate}, so the window counted from it ends on ${sw.latestDate}; later charges in the finding run out later, not on the same day. Confirm the window in Seller Central. ${deadlineText}`;
  }

  const money = typeof finding.money === 'number' ? `${amountText(finding.money, finding.currency)} ${finding.currency ?? ''}`.trim() : null;
  const estimate = typeof finding.extraMoney === 'number' ? `${amountText(finding.extraMoney, finding.currency)} ${finding.currency ?? ''}`.trim() : null;
  const canClaim = claimLanguageAllowed(finding, state);
  const figure = canClaim ? (money ? `Calculated difference: ${money}.` : '') : state === 'advisory' ? (estimate ? `Cost observation (not an amount to claim): ${estimate}.` : '') : state === 'estimate_only' ? (estimate ? `Estimate (not money we can point to in your files): ${estimate}.` : '') : money ? `Amount in question, not money we can point to in your files as it stands: ${money}.` : estimate ? `Amount in question, not money we can point to in your files as it stands: ${estimate}.` : '';

  // No paste text for a store with no verified route: a paste instruction is an action.
  const paste = eu ? '' : [
    `About ${finding.sku ? `SKU ${skuText(finding.sku, rank)}` : 'these lines'}${finding.firstDay ? `, first posted ${finding.firstDay}` : ''}: ${titleText(finding, rank, 200, KNOWN)}.`,
    figure,
    map && !eu ? `What I am asking for: ${map.claimType.toLowerCase()}.` : '',
    map && !eu ? `Attached: ${map.needs}.` : '',
  ].filter(Boolean).join(' ');

  // A finding held for evidence is review-only: no ask, no route, no window, no paste text, no checklist. It says what is missing.
  if (Array.isArray(finding.claimHold) && finding.claimHold.length) {
    const why = finding.claimHold.map((h) => String(h.text ?? '').trim()).filter(Boolean).join(' ');
    const reviewAction = `Not ready to file. ${why}`.replace(/\s+/g, ' ').trim();
    return {
      sourceNote: null, hasRoute: false, claimType: null, action: reviewAction, attach: attach.filter((a) => a.startsWith('evidence-')), needs: null, deadline: null,
      deadlineText: 'No claim window is shown while this is in needs review.', blockers, paste: '', state, stateText: STATE_TEXT[state] ?? '',
      checklist: { loaded: false, note: reviewAction }, conflict, attachBySeller: [], statedWindow: null, duplicateWarning: null, reimbursedCheck: null,
      basis: [`rule ${finding.rule ?? 'unknown'}`, `state ${state}`, 'held for evidence'],
    };
  }

  return {
    sourceNote: quotedNote(finding.deadline?.sourceNote) || null,
    hasRoute: !eu,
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
    basis: [`rule ${finding.rule ?? 'unknown'}`, `state ${state}`, finding.deadline?.basis ? 'window entered by the seller' : 'no window entered'],
  };
}
