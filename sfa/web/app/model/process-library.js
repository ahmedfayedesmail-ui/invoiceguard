// Five synthetic processes of different shapes, sizes and vocabularies, so one engine can be shown to read any of them.
// Nothing here is real: no company, order, invoice or person. Each process is a plan, and the log is generated from it,
// so a test knows the right answer before the engine runs.
import { SYNTHETIC_LABEL } from '../../../src/process/event-log.js';

const HOUR = 3600000, DAY = 86400000;
const mulberry32 = (a) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export const PROCESSES = [
  {
    id: 'invoice-approval', name: 'Invoice approval', cases: 420, seed: 11, baseWaitMs: 7 * HOUR,
    path: ['Invoice received', 'Invoice captured', 'Coded to a cost centre', 'Manager approval', 'Finance review', 'Payment scheduled'],
    loop: { from: 'Manager approval', to: 'Coded to a cost centre', share: 0.22 },
    slow: { at: 'Finance review', factor: 5.5 },
    minority: { at: 'Manager approval', share: 0.15, factor: 9 },
    skip: { name: 'Coded to a cost centre', share: 0.12 },
  },
  {
    id: 'procure-to-pay', name: 'Procure to pay', cases: 380, seed: 23, baseWaitMs: 9 * HOUR,
    path: ['Need raised', 'Requisition approved', 'Budget checked', 'Supplier chosen', 'Purchase order issued', 'Goods received', 'Invoice received', 'Three-way match', 'Exception review', 'Second approval', 'Payment run', 'Paid'],
    loop: { from: 'Exception review', to: 'Invoice received', share: 0.18 },
    slow: { at: 'Exception review', factor: 7 },
    minority: { at: 'Three-way match', share: 0.14, factor: 10 },
    skip: { name: 'Second approval', share: 0.25 },
  },
  {
    id: 'order-fulfilment', name: 'Order fulfilment', cases: 900, seed: 37, baseWaitMs: 4 * HOUR,
    path: ['Order placed', 'Payment authorised', 'Stock checked', 'Order released', 'Pick list created', 'Picked', 'Packed', 'Label printed', 'Handed to carrier', 'In transit', 'Out for delivery', 'Delivered', 'Return requested', 'Return received', 'Refund approved', 'Refund issued', 'Invoice raised', 'Invoice sent', 'Payment received', 'Order closed'],
    split: { a: 'Picked', b: 'Packed', share: 0.8 },
    loop: { from: 'Return received', to: 'Pick list created', share: 0.07 },
    slow: { at: 'Handed to carrier', factor: 6 },
    minority: { at: 'Pick list created', share: 0.12, factor: 30 },
    skip: { name: 'Out for delivery', share: 0.15 },
  },
  {
    id: 'accounts-payable', name: 'Accounts payable', cases: 260, seed: 41, baseWaitMs: 6 * HOUR,
    path: ['Supplier invoice arrived', 'Invoice registered', 'Supplier matched', 'Purchase order matched', 'Goods receipt matched', 'Tax code checked', 'Currency checked', 'Duplicate scan', 'Bank details checked', 'Sanctions checked', 'Contract referenced', 'Cost centre assigned', 'Project assigned', 'Approver identified', 'Approver notified', 'Approver opened', 'Approver approved', 'Second approver notified', 'Second approver approved', 'Coding locked', 'Posting prepared', 'Posting checked', 'Posting posted', 'Payment block checked', 'Payment proposal built', 'Payment proposal reviewed', 'Payment proposal approved', 'Payment file created', 'Payment file signed', 'Payment file sent', 'Bank acknowledged', 'Payment confirmed', 'Remittance prepared', 'Remittance sent', 'Supplier notified', 'Ledger reconciled', 'Accrual reversed', 'Document archived', 'Audit sample flagged', 'Case closed'],
    loop: { from: 'Second approver approved', to: 'Coding locked', share: 0.1 },
    slow: { at: 'Approver opened', factor: 8 },
    skip: { name: 'Sanctions checked', share: 0.2 },
  },
  {
    id: 'expense-management', name: 'Expense management', cases: 300, seed: 53, baseWaitMs: 5 * HOUR,
    path: ['Expense submitted', 'Receipt uploaded', 'Policy checked', 'Manager approved', 'Finance reviewed', 'Coding verified', 'Reimbursement approved', 'Payment queued', 'Paid', 'Card reconciled', 'Report closed', 'Archived'],
    split: { a: 'Receipt uploaded', b: 'Policy checked', share: 0.6 },
    loop: { from: 'Finance reviewed', to: 'Receipt uploaded', share: 0.14 },
    slow: { at: 'Manager approved', factor: 6 },
    minority: { at: 'Coding verified', share: 0.16, factor: 30 },
  },
];

export const PROCESS_IDS = PROCESSES.map((p) => p.id);
export const processById = (id) => PROCESSES.find((p) => p.id === id) || null;

/** The activities one case walked: the plan, with the planted loop, split and skip applied. */
export function planFor(spec, rnd) {
  const path = spec.path, out = [], emitted = new Set();
  let i = 0, looped = false, guard = 0;
  while (i < path.length && guard++ < 500) {
    const name = path[i];
    if (emitted.has(name)) { i += 1; continue; }
    if (spec.skip && spec.skip.name === name && rnd() < spec.skip.share) { i += 1; continue; }
    out.push({ name, with: null });
    emitted.add(name);
    if (spec.split && spec.split.a === name && rnd() < spec.split.share && !emitted.has(spec.split.b)) {
      out[out.length - 1].with = spec.split.b;
      emitted.add(spec.split.b);
    }
    if (spec.loop && spec.loop.from === name && !looped && rnd() < spec.loop.share) {
      looped = true;
      for (const k of [...emitted]) if (path.indexOf(k) >= path.indexOf(spec.loop.to) && k !== name) emitted.delete(k);
      i = path.indexOf(spec.loop.to);
      continue;
    }
    i += 1;
  }
  return out;
}

/** processLog(id, { cases }) -> an event log in the engine's shape. Deterministic for a given id and case count. */
export function processLog(id, opts = {}) {
  const spec = processById(id);
  if (!spec) return null;
  const cases = Number.isFinite(opts.cases) && opts.cases > 0 ? Math.floor(opts.cases) : spec.cases;
  const rnd = mulberry32(spec.seed), events = [];
  let line = 0;
  const start = Date.UTC(2026, 8, 1, 8, 0, 0);
  for (let i = 0; i < cases; i += 1) {
    const caseId = 'C-' + spec.id.replace(/[^a-z]/g, '').slice(0, 4).toUpperCase() + '-' + String(i + 1).padStart(5, '0');
    const steps = planFor(spec, rnd);
    let t = start + Math.floor(rnd() * 45 * DAY);
    const amount = 4000 + Math.floor(rnd() * 380000);
    steps.forEach((s, k) => {
      if (k > 0) {
        const base = spec.baseWaitMs * (0.3 + rnd() * 1.4);
        let slow = spec.slow && spec.slow.at === steps[k - 1].name ? spec.slow.factor : 1;
        // A minority of cases wait far longer at one step, which the median cannot see: this is the group the group rule exists for.
        if (spec.minority && spec.minority.at === steps[k - 1].name && rnd() < spec.minority.share) slow *= spec.minority.factor;
        t += Math.round(base * slow);
      }
      const push = (activity) => events.push({ caseId, activity, timestamp: t, precision: 'time', actor: null, amountCents: k === 0 ? amount : 0, currency: k === 0 ? 'EUR' : null, source: { file: 0, line: ++line, settlementId: 'SAMPLE-' + spec.id }, synthetic: true });
      push(s.name);
      if (s.with) push(s.with); // the same moment: the two activities are known to be concurrent, not ordered
    });
  }
  return { meta: { origin: 'synthetic', label: SYNTHETIC_LABEL, processId: spec.id, processName: spec.name }, events };
}
