// SYNTHETIC demo data for the Attention Inbox page and its tests. Nothing here is a real seller, file, fee or window.
// Check-card items come from the PROPOSED F1 shape through the adapter; the hand-made items carry the fields F1 does not give yet
// (confidence, a per-issue amount) so the screen can show them. A demo, not evidence of anything.
import { itemsFromChecks, coverageFromChecks, normalizeItems } from '../../src/office/attention-items.js';
import { makeCaseEvent } from '../../src/office/case-state.js';

const check = (n, over = {}) => ({ schema: 'sfa-settlement-check.v1', id: 'chk-' + n, fileIndex: 0, fileSha256: String(n).padStart(64, 'a'), settlementId: '9000000' + n, currency: 'EUR', period: null, depositDate: null, status: 'nothing_found',
  headline: { checksPassed: 6, checksTotal: 6, linesNeedingHuman: 0, text: '' }, checks: [{ id: 'ties', status: 'passed', lines: 0, text: 'Stated total matches the rows' }], needsHumanLines: [], needsHumanLinesTotal: 0, ties: { status: 'yes' }, categories: [], findings: null, cannotTell: [], fingerprint: {}, intake: { duplicate: null }, ...over });
const needsHuman = (n) => check(n, { status: 'needs_review', checks: [{ id: 'ties', status: 'passed', lines: 0, text: 'Stated total matches the rows' }, { id: 'dupes', status: 'needs_human', lines: 3, text: 'Three lines look repeated. A person needs to read them.' }, { id: 'refunds', status: 'not_checked', lines: 0, text: 'Refund rows could not be read, so they were not checked.' }] });
const ctx = (clientId, clientLabel, periodId = '2026-10') => ({ clientId, clientLabel, periodId, periodLabel: periodId, runId: 'run-' + periodId, checkedOn: '2026-12-01' });
const fin = (clientId, clientLabel, periodId, itemId, o) => ({ itemId, source: 'finding', clientId, clientLabel, periodId, periodLabel: periodId, runId: 'run-' + periodId, rowsTotal: 4, fingerprint: 'fp-' + itemId + '-' + periodId, checkedOn: '2026-12-01', ...o });

export function demoWorld() {
  const checkGroups = [[ctx('C-201', 'Acme (synthetic)'), [needsHuman(1), check(2)]], [ctx('C-202', 'Bolt (synthetic)'), [check(3), check(4)]], [ctx('C-203', 'Cato (synthetic)'), [check(5, { status: 'not_read', checks: [], cannotTell: [{ code: 'unreadable', text: 'The file could not be read, so nothing in it was checked.' }] })]]];
  const raw = [
    ...checkGroups.flatMap(([c, list]) => itemsFromChecks(list, c)),
    fin('C-204', 'Dune (synthetic)', '2026-10', 'fee-step-a', { title: 'A per-unit fee rose on 41 order lines in the same month.', evidence: 'confirmed', confidence: 'high', amount: { minor: 1248010, currency: 'GBP' }, rowsTotal: 41 }),
    fin('C-204', 'Dune (synthetic)', '2026-10', 'fee-step-b', { title: 'A second per-unit fee rose on 6 order lines.', evidence: 'confirmed', confidence: 'medium', amount: { minor: 31000, currency: 'GBP' }, rowsTotal: 6 }),
    fin('C-205', 'Echo (synthetic)', '2026-10', 'fee-step-c', { title: 'A storage fee line differs from the same line one month earlier.', evidence: 'confirmed', confidence: 'low', amount: { minor: 912000, currency: 'EUR' }, rowsTotal: 9 }),
    fin('C-205', 'Echo (synthetic)', '2026-10', 'fee-step-d', { title: 'One fee line differs from the rate you loaded.', evidence: 'confirmed', confidence: 'high', amount: { minor: 15000, currency: 'EUR' }, rowsTotal: 3 }),
    fin('C-205', 'Echo (synthetic)', '2026-10', 'repeat-1', { title: 'The same fee posted twice. One line may be a reversal.', evidence: 'needs_review', confidence: 'medium', amount: { minor: 740000, currency: 'EUR' }, rowsTotal: 12 }),
    fin('C-205', 'Echo (synthetic)', '2026-10', 'tier-est', { title: 'A size tier may differ. This needs a table you loaded.', evidence: 'estimate', confidence: 'low', amount: { minor: 90000, currency: 'EUR' }, rowsTotal: 5 }),
    fin('C-206', 'Fjord (synthetic)', '2026-10', 'known-fee', { title: 'A per-unit fee step on 12 order lines.', evidence: 'confirmed', confidence: 'high', amount: { minor: 42000, currency: 'EUR' }, rowsTotal: 12 }),
    fin('C-206', 'Fjord (synthetic)', '2026-11', 'known-fee', { title: 'A per-unit fee step on 14 order lines.', evidence: 'confirmed', confidence: 'high', amount: { minor: 51000, currency: 'EUR' }, rowsTotal: 14 }),
    fin('C-207', 'Gale (synthetic)', '2026-10', 'ask-me', { title: 'A referral fee line is higher than the rate you loaded.', evidence: 'needs_review', confidence: 'high', amount: { minor: 66000, currency: 'EUR' }, rowsTotal: 7 }),
    fin('C-208', 'Hill (synthetic)', '2026-10', 'done', { title: 'A returns fee posted on 2 lines.', evidence: 'confirmed', confidence: 'medium', amount: { minor: 8800, currency: 'EUR' }, rowsTotal: 2 }),
  ];
  const { items } = normalizeItems(raw);
  const find = (c, id, p) => items.find((i) => i.clientId === c && i.itemId === id && i.periodId === p);
  const mk = (item, input, s) => makeCaseEvent({ item, input, at: new Date(Date.UTC(2026, 10, 20, 9, 0, s)).toISOString() });
  const events = [
    mk(find('C-206', 'known-fee', '2026-10'), { action: 'accept_as_is', by: 'Demo user', reason: 'Known fee, the client agreed to it.' }, 1),
    mk(find('C-207', 'ask-me', '2026-10'), { action: 'ask_client', by: 'Demo user', reason: 'Asked the client for the contract page.', askedOn: '2026-11-20', followUpOn: '2026-12-10' }, 2),
    mk(find('C-208', 'done', '2026-10'), { action: 'resolve', by: 'Demo user', reason: 'The client sent the credit note.' }, 3),
  ];
  const coverage = [...checkGroups.map(([c, list]) => coverageFromChecks(list, c)),
    ...[['C-204', 'Dune (synthetic)'], ['C-205', 'Echo (synthetic)'], ['C-206', 'Fjord (synthetic)'], ['C-207', 'Gale (synthetic)'], ['C-208', 'Hill (synthetic)']].map(([id, l]) => ({ clientId: id, clientLabel: l, periodId: '2026-10', periodLabel: '2026-10', settlementsChecked: 1, nothingFound: 0, notRead: 0 }))];
  return { items, events, coverage, rejected: [] };
}
