// next-steps.csv: one row per finding with the concrete action, what to attach, and the deadline
// when a sourced window exists. Everything here comes from the finding and the claim window the
// seller entered; where the data does not say, the row says so.
import { exportView } from './view.js';
import { csvRow, idToken, keyOf } from './text.js';
import { claimStateOf } from './state.js';
import { nextStep } from './next-step.js';
import { referenceOf } from './reference.js';
import { feeTypeOf } from './fee-types.js';

export const NEXT_STEPS_HEADER = ['rank', 'finding_id', 'finding_key', 'rule', 'field_id', 'claim_state', 'claim_type', 'action', 'attach', 'deadline_date', 'deadline_window_passed', 'deadline_text', 'blockers', 'paste_text', 'basis'];

const NO_AMOUNT_COLUMNS = NEXT_STEPS_HEADER.map(() => false); // this file carries no amount column: every cell is text from the file or from us
export function nextStepsCsv(report, opts = {}) {
  report = exportView(report, opts.book, { generatedAt: opts.generatedAt });
  const out = [csvRow(NEXT_STEPS_HEADER, NO_AMOUNT_COLUMNS)];
  (report?.findings ?? []).forEach((f, i) => {
    const rank = i + 1;
    const state = claimStateOf(f);
    const n = nextStep(f, { rank, state, fileNames: opts.fileNames ?? [], generatedAt: opts.generatedAt, detailCap: opts.detailCap });
    const row = {
      // The client reference, not the engine's id.
      rank, finding_id: referenceOf(rank), finding_key: keyOf(f.id), rule: f.rule ?? '', field_id: feeTypeOf(f), claim_state: state, claim_type: n.claimType ?? '',
      action: n.action, attach: n.attach.join('; '),
      deadline_date: n.deadline?.date ?? '',
      deadline_window_passed: n.deadline ? (n.deadline.windowPassed ? 'yes' : 'no') : '',
      deadline_text: n.deadlineText, blockers: n.blockers.join(' | '), paste_text: n.paste, basis: n.basis.join('; '),
    };
    out.push(csvRow(NEXT_STEPS_HEADER.map((h) => row[h]), NO_AMOUNT_COLUMNS));
  });
  return out.join('\n') + '\n';
}
