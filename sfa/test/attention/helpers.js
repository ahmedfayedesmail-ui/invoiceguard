// Synthetic helpers for the Attention Inbox tests. Nothing here is a real fee, client or file.
export const T = (i = 0) => new Date(Date.UTC(2026, 11, 2, 9, 0, i)).toISOString();
let n = 0;
/** An inbox item in the shape documented in src/office/attention-items.js (ITEM_SHAPE). */
export function mkItem(over = {}) {
  n += 1;
  return { itemId: `issue-${n}`, source: 'finding', clientId: 'C-001', clientLabel: 'Synthetic one', periodId: '2026-10', periodLabel: '2026-10', runId: 'run-1',
    title: 'synthetic issue ' + n, evidence: 'confirmed', confidence: 'high', amount: { minor: 10050, currency: 'EUR' }, rowsTotal: 2, nextStep: 'Read the cited rows.', fingerprint: 'fp-' + n, checkedOn: null, ...over };
}
/** A SettlementCheck in F1's PROPOSED published shape (sfa-settlement-check.v1). Synthetic. */
export function mkCheck(over = {}) {
  n += 1;
  return { schema: 'sfa-settlement-check.v1', id: 'chk-' + n, fileIndex: 0, fileSha256: 'a'.repeat(63) + (n % 10), settlementId: '1000000' + n, currency: 'EUR', period: { start: '2026-10-01', end: '2026-10-14' }, depositDate: null, status: 'nothing_found',
    headline: { checksPassed: 6, checksTotal: 6, linesNeedingHuman: 0, text: '6 of 6 checks passed. 0 lines need a human.' },
    checks: [{ id: 'ties', status: 'passed', lines: 0, text: 'Stated total matches the rows' }, { id: 'dupes', status: 'passed', lines: 0, text: 'No repeated lines' }],
    needsHumanLines: [], needsHumanLinesTotal: 0, ties: { status: 'yes', reason: '', statedMinor: 100, computedMinor: 100, diffMinor: 0, summaryLine: 5 }, categories: [], findings: null, cannotTell: [],
    fingerprint: { fileSha256: 'x', engineVersion: 'e', id: 'i' }, intake: { duplicate: null }, ...over };
}
export const needsHumanCheck = (over = {}) => mkCheck({ status: 'needs_review', headline: { checksPassed: 4, checksTotal: 6, linesNeedingHuman: 3, text: '4 of 6 checks passed. 3 lines need a human.' },
  checks: [{ id: 'ties', status: 'passed', lines: 0, text: 'Stated total matches the rows' }, { id: 'dupes', status: 'needs_human', lines: 3, text: 'Three lines look repeated' }, { id: 'refunds', status: 'not_checked', lines: 0, text: 'Refund rows could not be read' }],
  needsHumanLines: [{ file: 0, line: 4, why: 'repeated' }], needsHumanLinesTotal: 3, ...over });
