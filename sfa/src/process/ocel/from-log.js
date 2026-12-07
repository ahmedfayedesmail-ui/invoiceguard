// Adapter: the case-centric event log the existing reader produces -> the object-centric input analyzeOCEL reads.
// One case id becomes an Order object. The settlement a row came from becomes a Settlement object. Nothing else is
// invented: an event links the order it happened to and, when the row names one, its settlement. No relation is derived
// from co-occurrence, because two rows sharing an order is not a typed relation.
import { validateLog } from '../event-log.js';

export const ORDER_TYPE = 'Order';
export const SETTLEMENT_TYPE = 'Settlement';
export const ROLE_ORDER = 'subject';
export const ROLE_SETTLEMENT = 'source_settlement';

/**
 * logToOCEL(log) -> { ok:false, problems } | { ok:true, input:{ objects, events, relations }, mapping }
 * The log is validated first; an invalid log is refused, never adapted. Each event keeps the precision the reader gave
 * it ('time' or 'day'), and its id points at the physical row it came from (file and line), so every result can be
 * traced back to a line of the file.
 */
export function logToOCEL(log, opts = {}) {
  /* settlementObjects: false keeps the orders only. The settlement is a real object, but its trace is every row of the
     file in posting order, so a wait between two of its events is a gap between two unrelated orders. Both shapes are
     honest; which one to use is the reader's question, not the engine's. */
  const withSettlement = opts.settlementObjects !== false;
  const v = validateLog(log);
  if (!v.ok) return { ok: false, problems: v.problems };

  const objects = new Map();
  const events = [];
  let withoutSettlement = 0;

  for (const e of log.events) {
    objects.set(ORDER_TYPE + ':' + e.caseId, { id: e.caseId, type: ORDER_TYPE });
    const links = [{ id: e.caseId, type: ORDER_TYPE, role: ROLE_ORDER }];
    const settlementId = e.source && typeof e.source.settlementId === 'string' ? e.source.settlementId.trim() : '';
    if (settlementId && withSettlement) {
      objects.set(SETTLEMENT_TYPE + ':' + settlementId, { id: settlementId, type: SETTLEMENT_TYPE });
      links.push({ id: settlementId, type: SETTLEMENT_TYPE, role: ROLE_SETTLEMENT });
    } else {
      withoutSettlement += 1;
    }
    events.push({
      id: 'F' + e.source.file + 'L' + e.source.line,
      activity: e.activity,
      timestamp: new Date(e.timestamp).toISOString(),
      precision: e.precision,
      objects: links
    });
  }

  let orders = 0;
  for (const key of objects.keys()) if (key.startsWith(ORDER_TYPE + ':')) orders += 1;

  return {
    ok: true,
    input: { objects: Array.from(objects.values()), events: events, relations: [] },
    mapping: {
      origin: log.meta.origin,
      synthetic: log.meta.origin === 'synthetic',
      label: log.meta.label ?? null,
      orders: orders,
      settlements: objects.size - orders,
      events: events.length,
      eventsWithoutSettlement: withoutSettlement,
      settlementObjects: withSettlement,
      relations: 0,
      relationsNote: 'The log carries no typed relation, so none was invented from co-occurrence.'
    }
  };
}
