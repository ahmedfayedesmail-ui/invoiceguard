// Synthetic event logs with a KNOWN number of variants, for tests and demos only. Always labelled synthetic.
import { SYNTHETIC_LABEL } from './event-log.js';
const DAY = 86400000, T0 = Date.UTC(2026, 0, 5, 9, 0, 0);

/**
 * makeSyntheticLog(plan) -> log. plan = [{ count, steps: [[activity, amountCents], ...] }]: every case of a plan entry has one event per step, one hour apart unless the step gives its own wait in ms as a third value.
 * The number of variants is exactly the number of plan entries with count > 0 and a different step list, so a test knows the right answer in advance.
 */
export function makeSyntheticLog(plan) {
  const events = []; let n = 0;
  for (const p of plan) for (let i = 0; i < p.count; i++) {
    n++; const caseId = 'SYN-' + String(n).padStart(5, '0'); const base = T0 + (n % 28) * DAY;
    let at = base; p.steps.forEach(([activity, amountCents, gap], s) => { if (s > 0) at += gap ?? 3600000; events.push({ caseId, activity, timestamp: at, precision: 'time', actor: null, amountCents, currency: 'EUR', source: { file: 0, line: events.length + 2, settlementId: 'SYN-S1' }, synthetic: true }); });
  }
  return { meta: { origin: 'synthetic', label: SYNTHETIC_LABEL }, events };
}
