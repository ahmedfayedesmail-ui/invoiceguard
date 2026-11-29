// Submission pack (R's research: docs/research/claim-submission-requirements.md and
// docs/research/data/claim-checklists.json, 46 sourced packs, 7 claim types).
//
// A finding says "this looks wrong". A submission pack says what Amazon's published requirements ask
// for, which of those this bundle already contains, and which the seller must supply or do. What
// Amazon alone decides is listed apart. Every requirement is cited to the pack it came from, and its
// status is read from R's `producedBy` data, never from the words of the requirement. Nothing here says a claim
// will be accepted: the output is requirements and evidence, not a promise.
import { clean, csvRow, dataText } from './text.js';
import { claimChecklist } from './claim-checklist.js';
import { comparisonRows } from './comparison.js';
import { marketplaceOf } from './marketplace.js';
import { refsOf } from './sources.js';

/** How a requirement is satisfied, or what the seller must do. */
export const STATUS = {
  PRESENT: 'present',
  MISSING: 'missing',
  ACTION_REQUIRED: 'action_required',
};

const clip = (t, n = 300) => clean(t ?? '', n);

/**
 * One requirement, classified from R's machine-readable `producedBy` entry and nothing else. The
 * words of the requirement are never read: a name that contains "date" or "surcharge" says nothing
 * about whether a settlement file holds it. A requirement with no entry is missing.
 *
 * `ctx.evidence` says what the evidence file for this finding actually holds (see comparison.js):
 * `{ cited, complete, gaps, previewRows }`. `present` is only ever said for something that is in
 * that file. Returns null for an `advice` entry (a step, not a requirement: no status row) and for
 * an `amazon_record` entry (Amazon decides it: it belongs to the "Amazon decides" section).
 */
export function classifyRequirement(entry, finding = {}, ctx = {}) {
  const pb = typeof entry === 'string' ? { producedBy: entry } : entry ?? {};
  const kind = String(pb.producedBy ?? '');
  const note = clip(pb.note);
  const shown = clip(ctx.text, 200); // the wording is shown to the seller, never read to decide a status
  const ev = ctx.evidence ?? { cited: 0, complete: false, gaps: [], previewRows: 0 };
  const rowsAreWhole = ev.cited > 0 && ev.complete;
  const rowsGap = ev.cited <= 0
    ? 'this finding cites no rows of your file'
    : `the evidence does not show everything this depends on: ${clip((ev.gaps ?? []).join('; '), 300)}`;
  const present = (detail, action = 'Nothing to add.') => ({ status: STATUS.PRESENT, detail, action });
  const missing = (detail, action) => ({ status: STATUS.MISSING, detail, action });
  switch (kind) {
    case 'rows':
      if (!rowsAreWhole) return missing(rowsGap, 'Do not send this case until the rows it depends on are in the evidence.');
      return present(`the cited rows carry it${note ? `: ${note}` : ''}`);
    case 'rows_partial':
      if (!rowsAreWhole) return missing(rowsGap, 'Do not send this case until the rows it depends on are in the evidence.');
      if (ev.previewRows > 0) return present(`the cited rows carry part of it and the Fee Preview line for this SKU carries the rest${note ? `: ${note}` : ''}`);
      return missing(`part of this is in the cited rows; the rest is not in this bundle${note ? `: ${note}` : ''}`, 'Upload the Fee Preview file that has this SKU, or get the missing part from Seller Central.');
    case 'rows_computed': {
      // The engine's number is a starting figure. What goes to Amazon is the seller's own statement of
      // the amount they believe is correct and why, so this is never `present`.
      const prefill = (typeof finding.money === 'number' && (finding.baselineRatePct != null || finding.baselinePerUnit != null) && rowsAreWhole)
        ? `The engine's expected amount is a starting figure for you to confirm or correct${note ? `: ${note}` : ''}.`
        : `The engine has no expected amount for this finding${rowsAreWhole ? '' : ` (${rowsGap})`}.`;
      return { status: STATUS.ACTION_REQUIRED, detail: prefill, action: `Confirm or correct the amount, and write the one-sentence reason yourself: ${shown}`, prefilled: prefill.startsWith("The engine's") };
    }
    case 'rows_check':
      return { status: STATUS.PRESENT, detail: `the bundle can be searched for this${note ? `: ${note}` : ''}`, action: 'Check it yourself before sending: Seller Central > Payments > Reimbursements for the same order or SKU in the same period.' };
    case 'fee_preview':
      if (ev.previewRows > 0) return present(`the Fee Preview line for this SKU is in the evidence file${note ? `: ${note}` : ''}`);
      return missing(`not in this evidence${note ? `: ${note}` : ''}`, 'Download the Fee Preview or Monthly Storage Fees report for this SKU and attach it unedited.');
    case 'seller_action':
      return { status: STATUS.ACTION_REQUIRED, detail: note || 'an ongoing action, not a document', action: note || 'Do this yourself after the case is open.' };
    case 'advice':
    case 'amazon_record':
      return null;
    case 'seller_statement':
      return { status: STATUS.ACTION_REQUIRED, detail: note || 'words only you can write: a belief, a reason or a review', action: `Write this yourself in the case: ${shown}` };
    case 'engine_date': case 'seller_report': case 'seller_document': case 'seller_record':
      return missing(note || 'this bundle does not hold it', kind === 'seller_report' ? `Download this report from Seller Central and attach it unedited: ${shown}` : `Supply it yourself: ${shown}`);
    default:
      return missing('this bundle does not hold it and the research does not say what produces it', `Supply it yourself: ${shown}`);
  }
}

/**
 * The submission checklist for one finding: every researched requirement, its source, and what this
 * bundle does or does not contain. `rank` names the evidence file the present items point at.
 */
export function submissionChecklist(finding, opts = {}) {
  const f = finding ?? {};
  const rank = opts.rank ?? 1;
  const checklist = opts.checklist ?? claimChecklist(f, { ...opts, marketplace: opts.marketplace ?? f.marketplace ?? marketplaceOf(f, opts.book) });
  if (!checklist.loaded) {
    return {
      loaded: false, claimType: '', route: '', packId: null, sources: [], marketplace: checklist.marketplace ?? null,
      requirements: [], amazonDecides: [], windowOnly: checklist.windowOnly ?? null,
      counts: { present: 0, missing: 0, action_required: 0 },
      note: checklist.note ?? 'No researched claim pack covers this case, so no submission requirement is stated here. Read the claim form before sending.',
    };
  }
  let evidence = opts.evidence ?? null;
  if (!evidence && opts.book) {
    const refs = refsOf(f, opts.book);
    const cmp = comparisonRows(f, opts.book, refs);
    evidence = { cited: refs.length, complete: cmp.complete, gaps: cmp.gaps, previewRows: cmp.counts?.fee_preview_baseline ?? 0 };
  }
  const requirements = [];
  const decides = (checklist.amazonDecides ?? []).slice();
  const take = (list, produced, kind) => {
    // R's row dependency: a row with `appliesOnlyIfAbsent: <id>` is not required while the row with that id is
    // present in this bundle, and is required (shown with its own status) when that row is not present.
    const byId = new Map(); produced.forEach((p, i) => { if (p?.id) byId.set(p.id, i); });
    const statusOfRow = (i) => classifyRequirement(produced[i], f, { evidence, text: list[i] })?.status ?? null;
    list.forEach((r, i) => {
      const dep = produced[i]?.appliesOnlyIfAbsent;
      if (dep && byId.has(dep) && statusOfRow(byId.get(dep)) === STATUS.PRESENT) return;
      const c = classifyRequirement(produced[i], f, { evidence, text: r });
      if (!c) {
        if (produced[i]?.producedBy === 'amazon_record') decides.push({ text: clean(r, 300), source: checklist.sources?.[0] ?? '' });
        return;
      }
      requirements.push({ requirement: clean(r, 400), kind, ...c, source: checklist.sources?.[0] ?? '', packId: checklist.id, evidence: c.status === STATUS.PRESENT ? `evidence-${rank}.csv` : '' });
    });
  };
  take(checklist.required, checklist.requiredProducedBy ?? [], 'required');
  take(checklist.recommended, checklist.recommendedProducedBy ?? [], 'recommended');
  const counts = { present: 0, missing: 0, action_required: 0 };
  for (const r of requirements) counts[r.status] += 1;
  return {
    loaded: true,
    claimType: checklist.title,
    route: checklist.route,
    packId: checklist.id,
    marketplace: checklist.marketplace ?? null,
    sources: checklist.sources ?? [],
    window: checklist.window,
    windowConflict: checklist.windowConflict,
    rejections: checklist.rejections ?? [],
    checkYourself: checklist.checkYourself ?? [],
    requirements,
    amazonDecides: decides,
    counts,
    note: 'What Amazon\'s published requirements ask for, and what this bundle does or does not contain. Nothing here says a claim will be accepted.',
  };
}

export const SUBMISSION_HEADER = ['rank', 'pack_id', 'claim_type', 'requirement', 'kind', 'status', 'what_this_bundle_has', 'what_to_do', 'evidence_file', 'source_url'];

/** The checklist as a CSV a seller can work through line by line. */
export function submissionCsv(finding, opts = {}) {
  const rank = opts.rank ?? 1;
  const sub = opts.submission ?? submissionChecklist(finding, opts);
  const rows = [csvRow(SUBMISSION_HEADER)];
  for (const r of sub.requirements) {
    rows.push(csvRow(SUBMISSION_HEADER.map((h) => ({
      rank,
      pack_id: sub.packId ?? '',
      claim_type: sub.claimType ?? '',
      requirement: r.requirement,
      kind: r.kind,
      status: r.status,
      what_this_bundle_has: r.detail,
      what_to_do: r.action,
      evidence_file: r.evidence ?? '',
      source_url: r.source ?? '',
    })[h])));
  }
  if (!sub.requirements.length && sub.loaded) {
    rows.push(csvRow(SUBMISSION_HEADER.map((h) => ({ rank, pack_id: sub.packId ?? '', claim_type: sub.claimType ?? '', requirement: 'what to attach is not stated here', kind: '', status: STATUS.MISSING, what_this_bundle_has: 'We found no Amazon page that states what to attach for this claim in your store.', what_to_do: 'Confirm in Seller Central.', evidence_file: '', source_url: (sub.sources ?? [])[0] ?? '' })[h])));
  } else if (!sub.requirements.length) {
    rows.push(csvRow(SUBMISSION_HEADER.map((h) => ({ rank, pack_id: '', claim_type: '', requirement: 'no researched checklist covers this case yet', kind: '', status: STATUS.MISSING, what_this_bundle_has: sub.note ?? '', what_to_do: 'Read the claim form before sending.', evidence_file: '', source_url: '' })[h])));
  }
  return rows.join('\n') + '\n';
}

/** One paragraph for report.md: counts, then the requirements that need the seller to act. */
export function submissionSummary(finding, opts = {}) {
  const sub = opts.submission ?? submissionChecklist(finding, opts);
  if (!sub.loaded) {
    const out = [dataText(sub.note ?? 'No researched claim pack covers this case.', 700)];
    if (sub.windowOnly?.lines?.length) for (const l of sub.windowOnly.lines) out.push(dataText(l, 900));
    return out;
  }
  const out = [`Claim type: ${dataText(sub.claimType, 200)} (pack ${sub.packId}). ${sub.requirements.length} published requirement(s): ${sub.counts.present} already in this bundle, ${sub.counts.missing} you must supply, ${sub.counts.action_required} are actions for you.`];
  if (sub.route) out.push(`Where to open this claim: ${dataText(sub.route, 1700)}`);
  if (sub.window) out.push(`Claim window: ${dataText(sub.window, 700)}`);
  for (const r of sub.requirements.filter((x) => x.status !== STATUS.PRESENT)) out.push(`- ${r.status === STATUS.ACTION_REQUIRED ? 'Action for you' : 'You must supply'}: ${dataText(r.requirement, 240)} - ${dataText(r.action, 200)}`);
  if (sub.checkYourself?.length) out.push(`Check these yourself before you raise this. A settlement file cannot show them, and this report does not say the product is eligible: ${dataText(sub.checkYourself.join('; '), 600)}.`);
  if (sub.amazonDecides?.length) {
    out.push('Amazon decides this - you cannot supply it:');
    for (const d of sub.amazonDecides) out.push(`- ${dataText(d.text, 240)}`);
  }
  return out;
}
