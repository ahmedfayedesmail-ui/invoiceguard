// next-steps.csv: one row per finding with the concrete action, what to attach, and the deadline
// when a sourced window exists. Everything here comes from the finding and the claim window the
// seller entered; where the data does not say, the row says so.
import { exportView } from './view.js';
import { csvRow, idToken } from './text.js';
import { claimStateOf } from './state.js';
import { nextStep } from './next-step.js';

export const NEXT_STEPS_HEADER = ['rank', 'finding_id', 'rule', 'claim_state', 'claim_type', 'action', 'attach', 'deadline_date', 'deadline_days_left', 'deadline_window_passed', 'deadline_text', 'blockers', 'paste_text', 'basis'];

export function nextStepsCsv(report, opts = {}) {
  report = exportView(report, opts.book, { generatedAt: opts.generatedAt });
  const out = [csvRow(NEXT_STEPS_HEADER)];
  (report?.findings ?? []).forEach((f, i) => {
    const rank = i + 1;
    const state = claimStateOf(f);
    const n = nextStep(f, { rank, state, fileNames: opts.fileNames ?? [], generatedAt: opts.generatedAt });
    const row = {
      rank, finding_id: idToken(f.id, rank), rule: f.rule ?? '', claim_state: state, claim_type: n.claimType ?? '',
      action: n.action, attach: n.attach.join('; '),
      deadline_date: n.deadline?.date ?? '', deadline_days_left: n.deadline?.daysLeft ?? '',
      deadline_window_passed: n.deadline ? (n.deadline.windowPassed ? 'yes' : 'no') : '',
      deadline_text: n.deadlineText, blockers: n.blockers.join(' | '), paste_text: n.paste, basis: n.basis.join('; '),
    };
    out.push(csvRow(NEXT_STEPS_HEADER.map((h) => row[h])));
  });
  return out.join('\n') + '\n';
}
