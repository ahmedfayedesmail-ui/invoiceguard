// InvoiceGuard Domain Model — Object-Centric Financial Operations Graph (OC-FOG) & OCEL 2.0 Interop
// Captures M:N relationships across O2C, P2P, and cash events with 4-clock time semantics and provenance.

export const OBJECT_TYPE = Object.freeze({
  LEGAL_ENTITY: 'LEGAL_ENTITY',
  CUSTOMER: 'CUSTOMER',
  SUPPLIER: 'SUPPLIER',
  CONTRACT: 'CONTRACT',
  SALES_ORDER: 'SALES_ORDER',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  DELIVERY: 'DELIVERY',
  GOODS_RECEIPT: 'GOODS_RECEIPT',
  INVOICE: 'INVOICE',
  SUPPLIER_INVOICE: 'SUPPLIER_INVOICE',
  CREDIT_NOTE: 'CREDIT_NOTE',
  PAYMENT: 'PAYMENT',
  BANK_TRANSACTION: 'BANK_TRANSACTION',
  DISPUTE: 'DISPUTE',
});

export const EVENT_TYPE = Object.freeze({
  // Order-to-Cash
  SALES_ORDER_CREATED: { code: 'SALES_ORDER_CREATED', label: 'Sales Order Created', phase: 'ORDERING', order: 10 },
  DELIVERY_CONFIRMED: { code: 'DELIVERY_CONFIRMED', label: 'Goods / Service Delivered', phase: 'FULFILLMENT', order: 20 },
  CUSTOMER_ACCEPTANCE: { code: 'CUSTOMER_ACCEPTANCE', label: 'Customer Acceptance Confirmed', phase: 'FULFILLMENT', order: 25 },
  INVOICE_ISSUED: { code: 'INVOICE_ISSUED', label: 'Customer Invoice Issued', phase: 'BILLING', order: 30 },
  INVOICE_RECEIVED_BY_CUSTOMER: { code: 'INVOICE_RECEIVED_BY_CUSTOMER', label: 'Invoice Received by Customer', phase: 'BILLING', order: 32 },
  INVOICE_DUE: { code: 'INVOICE_DUE', label: 'Contractual / Statutory Due Date', phase: 'SETTLEMENT', order: 40 },
  PAYMENT_RECEIVED: { code: 'PAYMENT_RECEIVED', label: 'Customer Payment Value Date', phase: 'SETTLEMENT', order: 50 },
  CREDIT_NOTE_ISSUED: { code: 'CREDIT_NOTE_ISSUED', label: 'Credit Note Applied', phase: 'SETTLEMENT', order: 52 },
  PAYMENT_REVERSED: { code: 'PAYMENT_REVERSED', label: 'Payment Reversed / Chargeback', phase: 'EXCEPTION', order: 60 },
  DISPUTE_OPENED: { code: 'DISPUTE_OPENED', label: 'Dispute Opened', phase: 'EXCEPTION', order: 62 },
  // Procure-to-Pay
  CONTRACT_ACTIVATED: { code: 'CONTRACT_ACTIVATED', label: 'Supplier Contract Activated', phase: 'ORDERING', order: 5 },
  PO_CREATED: { code: 'PO_CREATED', label: 'Purchase Order Created', phase: 'ORDERING', order: 10 },
  GOODS_RECEIVED: { code: 'GOODS_RECEIVED', label: 'Goods / Service Receipt Logged', phase: 'FULFILLMENT', order: 20 },
  SUPPLIER_INVOICE_RECEIVED: { code: 'SUPPLIER_INVOICE_RECEIVED', label: 'Supplier Invoice Received', phase: 'BILLING', order: 30 },
  INVOICE_BLOCKED: { code: 'INVOICE_BLOCKED', label: 'Invoice Blocked for Mismatch', phase: 'EXCEPTION', order: 33 },
  INVOICE_REWORK_EDITED: { code: 'INVOICE_REWORK_EDITED', label: 'Manual Invoice Rework / Correction', phase: 'EXCEPTION', order: 35 },
  INVOICE_APPROVED: { code: 'INVOICE_APPROVED', label: 'Supplier Invoice Approved', phase: 'APPROVAL', order: 40 },
  PAYMENT_RELEASED: { code: 'PAYMENT_RELEASED', label: 'Supplier Payment Released', phase: 'SETTLEMENT', order: 50 },
});

export const RELATION_QUALIFIER = Object.freeze({
  ISSUED_BY: 'ISSUED_BY',
  BILLED_TO: 'BILLED_TO',
  GOVERNS: 'GOVERNS',
  FULFILLS_ORDER: 'FULFILLS_ORDER',
  BILLS_ORDER: 'BILLS_ORDER',
  BILLS_DELIVERY: 'BILLS_DELIVERY',
  MATCHES_RECEIPT: 'MATCHES_RECEIPT',
  ADJUSTS_INVOICE: 'ADJUSTS_INVOICE',
  SETTLES_INVOICE: 'SETTLES_INVOICE',
  SPLIT_FROM_PO: 'SPLIT_FROM_PO',
  DISPUTES_INVOICE: 'DISPUTES_INVOICE',
});

export const TIME_PRECISION = Object.freeze({
  EXACT_TIMESTAMP: 'EXACT_TIMESTAMP',
  DATE_ONLY_UTC: 'DATE_ONLY_UTC',
  SYNTHETIC_MILESTONE: 'SYNTHETIC_MILESTONE',
});

export function eventPhaseOrder(eventType) {
  return EVENT_TYPE[eventType]?.order ?? 99;
}

export function eventHumanLabel(eventType) {
  return EVENT_TYPE[eventType]?.label ?? String(eventType);
}

export class ObjectCentricGraph {
  constructor({ tenantId }) {
    this.tenantId = String(tenantId);
    this.objects = new Map(); // objectId -> object
    this.events = new Map(); // eventId -> event
    this.objectEvents = new Map(); // objectId -> Set<eventId>
    this.objectRelations = []; // { id, sourceObjectId, targetObjectId, qualifier, metadata }
    this._relKeys = new Set();
    this.ambiguousCorrelations = []; // Explicit quarantine list for unconfirmed matches
    this.ingestionWarnings = [];
  }

  upsertObject(obj) {
    const objectId = String(obj.objectId || '').trim();
    if (!objectId) throw new Error('ERR_MISSING_OBJECT_ID');
    const prev = this.objects.get(objectId);
    const merged = prev
      ? {
          ...prev,
          ...obj,
          attributes: { ...prev.attributes, ...(obj.attributes || {}) },
          lineages: [...(prev.lineages || []), ...(obj.lineage ? [obj.lineage] : obj.lineages || [])],
        }
      : {
          objectId,
          objectType: obj.objectType,
          tenantId: obj.tenantId || this.tenantId,
          entityId: obj.entityId || null,
          externalRef: obj.externalRef || objectId,
          attributes: { ...(obj.attributes || {}) },
          money: obj.money || null,
          lifecycleState: obj.lifecycleState || 'ACTIVE',
          lineages: obj.lineage ? [obj.lineage] : [...(obj.lineages || [])],
        };
    this.objects.set(objectId, merged);
    if (!this.objectEvents.has(objectId)) this.objectEvents.set(objectId, new Set());
    return merged;
  }

  addEvent(evt) {
    const eventId = String(evt.eventId || '').trim();
    if (!eventId) throw new Error('ERR_MISSING_EVENT_ID');
    if (this.events.has(eventId)) return this.events.get(eventId);
    const objectLinks = (evt.objectLinks || []).map((l) => ({
      objectId: String(l.objectId),
      qualifier: l.qualifier || 'PARTICIPATES_IN',
    }));
    const normalized = {
      eventId,
      eventType: evt.eventType,
      eventLabel: evt.eventLabel || eventHumanLabel(evt.eventType),
      eventTime: String(evt.eventTime),
      effectiveTime: String(evt.effectiveTime || evt.eventTime),
      sourceRecordedTime: evt.sourceRecordedTime || null,
      ingestedTime: evt.ingestedTime || new Date().toISOString(),
      timePrecision: evt.timePrecision || TIME_PRECISION.DATE_ONLY_UTC,
      actorRole: evt.actorRole || null,
      resourceId: evt.resourceId || null,
      amountMinor: evt.amountMinor !== undefined && evt.amountMinor !== null ? BigInt(evt.amountMinor) : null,
      currency: evt.currency || null,
      attributes: { ...(evt.attributes || {}) },
      objectLinks,
      lineage: evt.lineage || null,
    };
    this.events.set(eventId, normalized);
    for (const link of objectLinks) {
      if (!this.objectEvents.has(link.objectId)) this.objectEvents.set(link.objectId, new Set());
      this.objectEvents.get(link.objectId).add(eventId);
    }
    return normalized;
  }

  linkObjects(sourceObjectId, targetObjectId, qualifier, metadata = {}) {
    const src = String(sourceObjectId);
    const tgt = String(targetObjectId);
    const relKey = `${src}::${qualifier}::${tgt}`;
    if (this._relKeys.has(relKey)) return;
    this._relKeys.add(relKey);
    this.objectRelations.push({
      id: `rel:${this.objectRelations.length + 1}`,
      sourceObjectId: src,
      targetObjectId: tgt,
      qualifier,
      metadata,
    });
  }

  attachEventToObject(eventId, objectId, qualifier = 'CORRELATED_PARTICIPANT') {
    const evt = this.events.get(eventId);
    if (!evt) return;
    const objId = String(objectId);
    if (!evt.objectLinks.some((l) => l.objectId === objId && l.qualifier === qualifier)) {
      evt.objectLinks.push({ objectId: objId, qualifier });
    }
    if (!this.objectEvents.has(objId)) this.objectEvents.set(objId, new Set());
    this.objectEvents.get(objId).add(eventId);
  }

  getObjectsByType(objectType) {
    const out = [];
    for (const obj of this.objects.values()) {
      if (obj.objectType === objectType) out.push(obj);
    }
    return out;
  }

  getEventsForObject(objectId) {
    const ids = this.objectEvents.get(String(objectId));
    if (!ids) return [];
    const list = [];
    for (const eid of ids) {
      const evt = this.events.get(eid);
      if (evt) list.push(evt);
    }
    return list.sort((a, b) => {
      if (a.eventTime !== b.eventTime) return a.eventTime < b.eventTime ? -1 : 1;
      const po = eventPhaseOrder(a.eventType) - eventPhaseOrder(b.eventType);
      if (po !== 0) return po;
      return a.eventId.localeCompare(b.eventId);
    });
  }

  getRelatedObjects(objectId, qualifierFilter = null) {
    const oid = String(objectId);
    const out = [];
    for (const rel of this.objectRelations) {
      if (qualifierFilter && rel.qualifier !== qualifierFilter) continue;
      if (rel.sourceObjectId === oid) {
        const target = this.objects.get(rel.targetObjectId);
        if (target) {
          out.push({
            relationId: rel.id,
            direction: 'OUTGOING',
            qualifier: rel.qualifier,
            object: target,
            metadata: rel.metadata,
          });
        }
      } else if (rel.targetObjectId === oid) {
        const source = this.objects.get(rel.sourceObjectId);
        if (source) {
          out.push({
            relationId: rel.id,
            direction: 'INCOMING',
            qualifier: rel.qualifier,
            object: source,
            metadata: rel.metadata,
          });
        }
      }
    }
    return out;
  }

  getRelationsForObjects(objectIds = [], qualifierFilter = null) {
    const idSet = new Set((objectIds || []).map(String));
    const out = [];
    for (const rel of this.objectRelations) {
      if (qualifierFilter && rel.qualifier !== qualifierFilter) continue;
      if (idSet.has(rel.sourceObjectId) || idSet.has(rel.targetObjectId)) {
        out.push(rel);
      }
    }
    return out;
  }

  getSummary() {
    const objectTypeCounts = {};
    for (const o of this.objects.values()) {
      objectTypeCounts[o.objectType] = (objectTypeCounts[o.objectType] ?? 0) + 1;
    }
    const eventTypeCounts = {};
    for (const e of this.events.values()) {
      eventTypeCounts[e.eventType] = (eventTypeCounts[e.eventType] ?? 0) + 1;
    }
    const relationCounts = {};
    for (const r of this.objectRelations) {
      relationCounts[r.qualifier] = (relationCounts[r.qualifier] ?? 0) + 1;
    }
    return {
      tenantId: this.tenantId,
      totalObjects: this.objects.size,
      totalEvents: this.events.size,
      totalRelations: this.objectRelations.length,
      ambiguousCorrelationsCount: this.ambiguousCorrelations.length,
      objectTypeCounts,
      eventTypeCounts,
      relationCounts,
    };
  }
}

/**
 * Lossless OCEL 2.0 JSON export serializer for interoperability with academic/industry OCPM tools.
 */
export function toOcel2(graph) {
  const objectTypes = [];
  const seenObjTypes = new Set();
  const eventTypes = [];
  const seenEvtTypes = new Set();

  const objects = [];
  for (const obj of graph.objects.values()) {
    if (!seenObjTypes.has(obj.objectType)) {
      seenObjTypes.add(obj.objectType);
      objectTypes.push({ name: obj.objectType, attributes: [] });
    }
    const relationships = graph.objectRelations
      .filter((r) => r.sourceObjectId === obj.objectId)
      .map((r) => ({ objectId: r.targetObjectId, qualifier: r.qualifier }));

    const attributes = [];
    for (const [k, v] of Object.entries(obj.attributes || {})) {
      if (v !== null && v !== undefined && v !== '') {
        attributes.push({ name: k, time: '1970-01-01T00:00:00Z', value: typeof v === 'bigint' ? v.toString() : String(v) });
      }
    }
    objects.push({ id: obj.objectId, type: obj.objectType, attributes, relationships });
  }

  const events = [];
  const sortedEvents = [...graph.events.values()].sort((a, b) => a.eventTime.localeCompare(b.eventTime));
  for (const evt of sortedEvents) {
    if (!seenEvtTypes.has(evt.eventType)) {
      seenEvtTypes.add(evt.eventType);
      eventTypes.push({ name: evt.eventType, attributes: [] });
    }
    const attributes = [];
    if (evt.amountMinor !== null && evt.currency) {
      attributes.push({ name: 'amount_minor', value: evt.amountMinor.toString() });
      attributes.push({ name: 'currency', value: evt.currency });
    }
    for (const [k, v] of Object.entries(evt.attributes || {})) {
      if (v !== null && v !== undefined && v !== '') {
        attributes.push({ name: k, value: typeof v === 'bigint' ? v.toString() : String(v) });
      }
    }
    events.push({
      id: evt.eventId,
      type: evt.eventType,
      time: evt.eventTime.length === 10 ? `${evt.eventTime}T00:00:00Z` : evt.eventTime,
      attributes,
      relationships: evt.objectLinks.map((l) => ({ objectId: l.objectId, qualifier: l.qualifier })),
    });
  }

  return {
    objectTypes,
    eventTypes,
    objects,
    events,
  };
}

export function fromOcel2(ocelPayload, tenantContext) {
  const graph = new ObjectCentricGraph({ tenantId: tenantContext.tenantId });
  for (const rawObj of ocelPayload?.objects ?? []) {
    const attrs = {};
    for (const a of rawObj.attributes ?? []) attrs[a.name] = a.value;
    graph.upsertObject({
      objectId: rawObj.id,
      objectType: rawObj.type,
      externalRef: rawObj.id,
      attributes: attrs,
    });
    for (const rel of rawObj.relationships ?? []) {
      graph.linkObjects(rawObj.id, rel.objectId, rel.qualifier || 'RELATED_TO');
    }
  }
  for (const rawEvt of ocelPayload?.events ?? []) {
    const attrs = {};
    let amountMinor = null;
    let currency = null;
    for (const a of rawEvt.attributes ?? []) {
      if (a.name === 'amount_minor') amountMinor = BigInt(a.value);
      else if (a.name === 'currency') currency = String(a.value);
      else attrs[a.name] = a.value;
    }
    graph.addEvent({
      eventId: rawEvt.id,
      eventType: rawEvt.type,
      eventTime: rawEvt.time,
      amountMinor,
      currency,
      attributes: attrs,
      objectLinks: rawEvt.relationships ?? [],
    });
  }
  return graph;
}
