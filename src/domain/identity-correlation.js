// InvoiceGuard Identity & Cross-System Relationship Correlation Engine
// Resolves 1:1, 1:N, and M:N links across Orders, Deliveries/Receipts, Invoices, Credit Notes, Contracts, and Payments.
// Explicitly quarantines ambiguous correlations rather than silently mutating ledger state.

import { EVENT_TYPE, OBJECT_TYPE, RELATION_QUALIFIER } from './canonical-model.js';
import { CONFIDENCE_LEVEL } from '../platform/contracts.js';

export function normalizeDocRef(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s]+/g, '');
}

export function splitMultiRefs(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(normalizeDocRef).filter(Boolean);
  return String(raw)
    .split(/[;|,\s]+/)
    .map(normalizeDocRef)
    .filter(Boolean);
}

export function normalizePartyKey(taxId, name) {
  const cleanTax = normalizeDocRef(taxId).replace(/[^A-Z0-9]/g, '');
  if (cleanTax) return `TAX:${cleanTax}`;
  const cleanName = String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  return cleanName ? `NAME:${cleanName}` : null;
}

export function correlateObjectCentricGraph(graph) {
  // Build lookup indices by normalized externalRef / docNumber per objectType
  const indexByTypeAndRef = new Map();
  const counterpartyIndex = new Map();

  const registerRef = (type, ref, objectId) => {
    const norm = normalizeDocRef(ref);
    if (!norm) return;
    const key = `${type}::${norm}`;
    if (!indexByTypeAndRef.has(key)) indexByTypeAndRef.set(key, []);
    indexByTypeAndRef.get(key).push(objectId);
  };

  for (const obj of graph.objects.values()) {
    registerRef(obj.objectType, obj.externalRef, obj.objectId);
    if (obj.attributes?.docId) registerRef(obj.objectType, obj.attributes.docId, obj.objectId);

    if (obj.objectType === OBJECT_TYPE.CUSTOMER || obj.objectType === OBJECT_TYPE.SUPPLIER) {
      const pKey = normalizePartyKey(obj.attributes?.taxId, obj.attributes?.name);
      if (pKey) counterpartyIndex.set(`${obj.objectType}::${pKey}`, obj.objectId);
    }
  }

  const findObjects = (types, ref) => {
    const norm = normalizeDocRef(ref);
    if (!norm) return [];
    const results = [];
    for (const t of types) {
      const ids = indexByTypeAndRef.get(`${t}::${norm}`) ?? [];
      for (const id of ids) results.push(id);
    }
    return [...new Set(results)];
  };

  const propagateEventsTo = (sourceObjectId, targetObjectId, qualifier, eventFilter = null) => {
    const events = graph.getEventsForObject(sourceObjectId);
    for (const evt of events) {
      if (eventFilter && !eventFilter(evt)) continue;
      graph.attachEventToObject(evt.eventId, targetObjectId, qualifier);
    }
  };

  // Pass 1: Link invoices (AR & AP), credit notes, deliveries, goods receipts, orders, contracts
  for (const obj of graph.objects.values()) {
    const a = obj.attributes || {};

    // Link party entities
    if (a.counterpartyName || a.counterpartyTaxId) {
      const partyType =
        obj.objectType === OBJECT_TYPE.SUPPLIER_INVOICE ||
        obj.objectType === OBJECT_TYPE.PURCHASE_ORDER ||
        obj.objectType === OBJECT_TYPE.GOODS_RECEIPT
          ? OBJECT_TYPE.SUPPLIER
          : OBJECT_TYPE.CUSTOMER;
      const pKey = normalizePartyKey(a.counterpartyTaxId, a.counterpartyName);
      if (pKey && counterpartyIndex.has(`${partyType}::${pKey}`)) {
        const partyObjId = counterpartyIndex.get(`${partyType}::${pKey}`);
        graph.linkObjects(obj.objectId, partyObjId, RELATION_QUALIFIER.BILLED_TO);
      }
    }

    // Link Contract -> Orders / Invoices
    for (const cRef of splitMultiRefs(a.contractRef)) {
      const targets = findObjects([OBJECT_TYPE.CONTRACT], cRef);
      for (const tid of targets) {
        graph.linkObjects(tid, obj.objectId, RELATION_QUALIFIER.GOVERNS);
      }
    }

    // Link Deliveries -> Sales Orders
    if (obj.objectType === OBJECT_TYPE.DELIVERY) {
      for (const oRef of splitMultiRefs(a.orderRef)) {
        const targets = findObjects([OBJECT_TYPE.SALES_ORDER], oRef);
        for (const tid of targets) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
        }
      }
    }

    // Link Goods Receipts -> Purchase Orders
    if (obj.objectType === OBJECT_TYPE.GOODS_RECEIPT) {
      for (const oRef of splitMultiRefs(a.orderRef)) {
        const targets = findObjects([OBJECT_TYPE.PURCHASE_ORDER], oRef);
        for (const tid of targets) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
        }
      }
    }

    // Link AR Invoices -> Sales Orders & Deliveries
    if (obj.objectType === OBJECT_TYPE.INVOICE) {
      for (const oRef of splitMultiRefs(a.orderRef)) {
        for (const tid of findObjects([OBJECT_TYPE.SALES_ORDER], oRef)) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.BILLS_ORDER);
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.BILLS_ORDER);
        }
      }
      for (const dRef of splitMultiRefs(a.deliveryRef)) {
        for (const tid of findObjects([OBJECT_TYPE.DELIVERY], dRef)) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.BILLS_DELIVERY);
          propagateEventsTo(tid, obj.objectId, RELATION_QUALIFIER.BILLS_DELIVERY);
        }
      }
    }

    // Link AP Supplier Invoices -> Purchase Orders & Goods Receipts
    if (obj.objectType === OBJECT_TYPE.SUPPLIER_INVOICE) {
      for (const oRef of splitMultiRefs(a.orderRef)) {
        for (const tid of findObjects([OBJECT_TYPE.PURCHASE_ORDER], oRef)) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.BILLS_ORDER);
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.BILLS_ORDER);
        }
      }
      for (const rRef of splitMultiRefs(a.deliveryRef)) {
        for (const tid of findObjects([OBJECT_TYPE.GOODS_RECEIPT], rRef)) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.MATCHES_RECEIPT);
          propagateEventsTo(tid, obj.objectId, RELATION_QUALIFIER.MATCHES_RECEIPT);
        }
      }
    }

    // Link Credit Notes -> Original Invoice / Supplier Invoice
    if (obj.objectType === OBJECT_TYPE.CREDIT_NOTE) {
      const refs = [...splitMultiRefs(a.originalInvoiceRef), ...splitMultiRefs(a.invoiceRefs)];
      for (const iRef of refs) {
        const targets = findObjects([OBJECT_TYPE.INVOICE, OBJECT_TYPE.SUPPLIER_INVOICE], iRef);
        for (const tid of targets) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.ADJUSTS_INVOICE, {
            amountMinor: obj.money?.grossMinor ?? null,
            currency: obj.money?.currency ?? null,
          });
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.ADJUSTS_INVOICE);
        }
      }
    }
  }

  // Pass 2: Link Payments -> Invoices (supporting 1:N lump-sum remittances, N:1 partials, or explicit ambiguity)
  const openInvoicesByParty = new Map();
  const settledMinorByInvoice = new Map();

  for (const inv of [
    ...graph.getObjectsByType(OBJECT_TYPE.INVOICE),
    ...graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE),
  ]) {
    const pKey = normalizePartyKey(inv.attributes?.counterpartyTaxId, inv.attributes?.counterpartyName);
    if (pKey) {
      if (!openInvoicesByParty.has(pKey)) openInvoicesByParty.set(pKey, []);
      openInvoicesByParty.get(pKey).push(inv);
    }
  }

  const payments = graph.getObjectsByType(OBJECT_TYPE.PAYMENT);
  for (const pay of payments) {
    const a = pay.attributes || {};
    const refs = splitMultiRefs(a.invoiceRefs);
    const direction = String(a.direction || 'AR').toUpperCase();
    const candidateInvoiceTypes =
      direction === 'AP' ? [OBJECT_TYPE.SUPPLIER_INVOICE] : [OBJECT_TYPE.INVOICE, OBJECT_TYPE.SUPPLIER_INVOICE];

    if (refs.length > 0) {
      const matchedIds = [];
      for (const r of refs) {
        for (const tid of findObjects(candidateInvoiceTypes, r)) matchedIds.push(tid);
      }
      const uniqueTargets = [...new Set(matchedIds)];
      if (uniqueTargets.length > 0) {
        // Explicit reference allocation: if 1 payment -> 1 invoice, allocate full payment (capped or tracked);
        // if 1 payment -> N invoices, allocate explicitly if allocation table supplied or mark prorated hint
        const isOneToMany = uniqueTargets.length > 1;
        for (const tid of uniqueTargets) {
          const targetInv = graph.objects.get(tid);
          const allocatedMinor =
            !isOneToMany && pay.money?.grossMinor !== undefined
              ? pay.money.grossMinor
              : a.allocatedMinorByRef?.[normalizeDocRef(targetInv?.attributes?.docId)] ?? null;
          graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
            allocationBasis: allocatedMinor !== null ? 'EXPLICIT_REFERENCE' : 'GROUPED_REMITTANCE_UNSPLIT',
            allocatedMinor: allocatedMinor !== null ? allocatedMinor.toString() : null,
            currency: pay.money?.currency ?? null,
            settlementDate: a.settlementValueDate || a.postingDate || null,
          });
          propagateEventsTo(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE);
          if (allocatedMinor !== null) {
            settledMinorByInvoice.set(tid, (settledMinorByInvoice.get(tid) ?? 0n) + BigInt(allocatedMinor));
          }
          // Back-propagate to SalesOrder / PO when payment settles invoice
          for (const rel of graph.getRelatedObjects(tid, RELATION_QUALIFIER.BILLS_ORDER)) {
            propagateEventsTo(pay.objectId, rel.object.objectId, RELATION_QUALIFIER.SETTLES_INVOICE);
          }
        }
        if (isOneToMany && !a.allocatedMinorByRef) {
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}`,
            type: 'UNSPLIT_MULTI_INVOICE_REMITTANCE',
            paymentObjectId: pay.objectId,
            candidateInvoiceIds: uniqueTargets,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Single payment ${pay.externalRef} references ${uniqueTargets.length} invoices without explicit per-invoice allocation.`,
          });
        }
      } else {
        graph.ambiguousCorrelations.push({
          correlationId: `amb:${pay.objectId}`,
          type: 'UNMATCHED_PAYMENT_REFERENCE',
          paymentObjectId: pay.objectId,
          referencedDocs: refs,
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          reason: `Payment ${pay.externalRef} references [${refs.join(', ')}], which was not found in loaded invoices.`,
        });
      }
      continue;
    }

    // No explicit invoice reference on payment -> check ambiguous heuristic candidates without auto-settling
    const pKey = normalizePartyKey(a.counterpartyTaxId, a.counterpartyName);
    const samePartyInvoices = pKey ? openInvoicesByParty.get(pKey) ?? [] : [];
    const exactAmountMatches = samePartyInvoices.filter(
      (inv) =>
        inv.money?.currency === pay.money?.currency &&
        inv.money?.grossMinor !== undefined &&
        pay.money?.grossMinor !== undefined &&
        inv.money.grossMinor === pay.money.grossMinor
    );

    graph.ambiguousCorrelations.push({
      correlationId: `amb:${pay.objectId}`,
      type: exactAmountMatches.length ? 'HEURISTIC_UNREFERENCED_MATCH_CANDIDATE' : 'UNALLOCATED_CASH_RECEIPT',
      paymentObjectId: pay.objectId,
      counterpartyName: a.counterpartyName || null,
      amountMinor: pay.money?.grossMinor?.toString() ?? null,
      currency: pay.money?.currency ?? null,
      candidateInvoiceIds: exactAmountMatches.map((m) => m.objectId),
      confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
      reason: exactAmountMatches.length
        ? `Unreferenced payment matches amount of ${exactAmountMatches.length} open invoice(s); human allocation confirmation required (Art. 1173 CC / unapplied cash risk).`
        : 'Payment has no invoice reference and cannot be automatically allocated.',
    });
  }

  return graph;
}

export const CORRELATION_PHASE_MARKERS = Object.freeze({
  UNREFERENCED_PAYMENT_AUTO_ALLOCATION_FORBIDDEN: true,
  REVERSAL_EVENT_CODE: EVENT_TYPE.PAYMENT_REVERSED.code,
});
