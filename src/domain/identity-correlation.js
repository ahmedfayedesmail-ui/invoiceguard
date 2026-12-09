// InvoiceGuard Identity & Cross-System Relationship Correlation Engine
// Resolves 1:1, 1:N, N:1, and M:N links across Orders, Deliveries/Receipts, Invoices, Credit Notes, Contracts, and Payments.
// Enforces:
// - Explicit per-invoice allocations preserved without dropping secondary invoices
// - Unsplit grouped remittances remain ambiguous (never auto-assigned to first invoice)
// - Allocated totals never exceed available payment amount without explicit discrepancy quarantine
// - Duplicate payment allocations detected without duplicating financial value
// - Cross-currency payment/invoice mismatches quarantined (never added across currencies)
// - Bank value date, settlement date, and posting date kept strictly distinct

import { EVENT_TYPE, OBJECT_TYPE, RELATION_QUALIFIER } from './canonical-model.js';
import { CONFIDENCE_LEVEL, formatMinorWithCurrency } from '../platform/contracts.js';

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

    for (const cRef of splitMultiRefs(a.contractRef)) {
      const targets = findObjects([OBJECT_TYPE.CONTRACT], cRef);
      for (const tid of targets) {
        graph.linkObjects(tid, obj.objectId, RELATION_QUALIFIER.GOVERNS);
      }
    }

    if (obj.objectType === OBJECT_TYPE.DELIVERY) {
      for (const oRef of splitMultiRefs(a.orderRef)) {
        const targets = findObjects([OBJECT_TYPE.SALES_ORDER], oRef);
        for (const tid of targets) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
        }
      }
    }

    if (obj.objectType === OBJECT_TYPE.GOODS_RECEIPT) {
      for (const oRef of splitMultiRefs(a.orderRef)) {
        const targets = findObjects([OBJECT_TYPE.PURCHASE_ORDER], oRef);
        for (const tid of targets) {
          graph.linkObjects(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
          propagateEventsTo(obj.objectId, tid, RELATION_QUALIFIER.FULFILLS_ORDER);
        }
      }
    }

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

  // Pass 2: Full M:N Payment Allocation Engine (1:1, 1:N, N:1, M:N) with strict conservation & date semantics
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
    const direction = String(a.direction || 'AR').toUpperCase();
    const candidateInvoiceTypes =
      direction === 'AP' ? [OBJECT_TYPE.SUPPLIER_INVOICE] : [OBJECT_TYPE.INVOICE, OBJECT_TYPE.SUPPLIER_INVOICE];
    const payAvailableMinor = pay.money?.grossMinor !== undefined && pay.money?.grossMinor !== null ? BigInt(pay.money.grossMinor) : null;
    const payCurrency = pay.money?.currency ?? null;

    // Strictly separate bank value date, settlement date, and posting date — NEVER substitute postingDate!
    const bankValueDate = a.bankValueDate || null;
    const settlementDate = a.settlementValueDate || null;
    const postingDate = a.postingDate || null;
    const missingBankValueDate = !bankValueDate && !settlementDate;

    // Track C: Multi-row payment with inconsistent currencies -> quarantine entire payment (NEVER sum or credit)
    if (a.multiRowCurrencyConflict) {
      const refsConflict = splitMultiRefs(a.invoiceRefs);
      const conflictTargets = [];
      for (const r of refsConflict) {
        for (const tid of findObjects(candidateInvoiceTypes, r)) conflictTargets.push(tid);
      }
      const uniqueConflictTargets = [...new Set(conflictTargets)];
      graph.ambiguousCorrelations.push({
        correlationId: `amb:${pay.objectId}:multi_row_currency_conflict`,
        type: 'MULTI_ROW_PAYMENT_CURRENCY_CONFLICT',
        paymentObjectId: pay.objectId,
        candidateInvoiceIds: uniqueConflictTargets,
        conflictingCurrencies: a.conflictingCurrencies || [],
        amountMinor: null,
        currency: null,
        confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        reason: `Payment ${pay.externalRef} spans multiple rows with conflicting currencies [${(a.conflictingCurrencies || []).join(', ')}]; rows were NOT summed and payment is quarantined.`,
      });
      for (const tid of uniqueConflictTargets) {
        graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
          allocationBasis: 'CROSS_CURRENCY_MISMATCH_BLOCKED',
          allocatedMinor: null,
          currency: null,
          conflictingCurrencies: a.conflictingCurrencies || [],
          bankValueDate,
          settlementDate,
          postingDate,
          missingBankValueDate,
        });
      }
      continue;
    }

    // Normalize explicit per-invoice allocations (from explicitAllocations array or legacy allocatedMinorByRef map)
    const rawExplicitAllocs = [];
    if (Array.isArray(a.explicitAllocations) && a.explicitAllocations.length > 0) {
      for (const entry of a.explicitAllocations) {
        if (entry?.invoiceRef && entry.allocatedMinor !== null && entry.allocatedMinor !== undefined) {
          rawExplicitAllocs.push({
            invoiceRef: normalizeDocRef(entry.invoiceRef),
            allocatedMinor: BigInt(entry.allocatedMinor),
            currency: entry.currency || payCurrency,
            componentKey: entry.componentId || entry.componentType || entry.lineItemId || null,
            rowNumber: entry.rowNumber ?? null,
            sourceId: entry.sourceId ?? null,
          });
        }
      }
    } else if (a.allocatedMinorByRef && typeof a.allocatedMinorByRef === 'object') {
      for (const [k, v] of Object.entries(a.allocatedMinorByRef)) {
        if (v !== null && v !== undefined) {
          rawExplicitAllocs.push({
            invoiceRef: normalizeDocRef(k),
            allocatedMinor: BigInt(v),
            currency: payCurrency,
            componentKey: null,
            rowNumber: null,
            sourceId: null,
          });
        }
      }
    }

    const refs = [...new Set([...splitMultiRefs(a.invoiceRefs), ...rawExplicitAllocs.map((x) => x.invoiceRef)])];

    if (refs.length > 0) {
      // Resolve every referenced invoice & detect unmatched references
      const refToTargetId = new Map();
      const unmatchedRefs = [];
      for (const r of refs) {
        const hits = findObjects(candidateInvoiceTypes, r);
        if (hits.length === 1) {
          refToTargetId.set(r, hits[0]);
        } else if (hits.length > 1) {
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:multi_target:${r}`,
            type: 'AMBIGUOUS_DUPLICATE_INVOICE_REF_TARGET',
            paymentObjectId: pay.objectId,
            referencedDocs: [r],
            candidateInvoiceIds: hits,
            amountMinor: payAvailableMinor?.toString() ?? null,
            currency: payCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} references "${r}", which matched ${hits.length} distinct invoices.`,
          });
        } else {
          unmatchedRefs.push(r);
        }
      }

      if (unmatchedRefs.length > 0) {
        graph.ambiguousCorrelations.push({
          correlationId: `amb:${pay.objectId}:unmatched`,
          type: 'UNMATCHED_PAYMENT_REFERENCE',
          paymentObjectId: pay.objectId,
          referencedDocs: unmatchedRefs,
          amountMinor: payAvailableMinor?.toString() ?? null,
          currency: payCurrency,
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          reason: `Payment ${pay.externalRef} references [${unmatchedRefs.join(', ')}], which was not found in loaded invoices.`,
        });
      }

      const uniqueTargets = [...new Set(refToTargetId.values())];
      if (uniqueTargets.length === 0) continue;

      // Case 1: Explicit per-invoice allocations provided (supports 1:1, 1:N, N:1, M:N)
      if (rawExplicitAllocs.length > 0) {
        // Track C: Distinguish true duplicates from legitimate multi-component allocations,
        // quarantine negative allocations (NEVER active), and validate allocation currency vs BOTH payment & invoice currency.
        const validAllocByTargetId = new Map();
        const negativeTargets = [];
        const crossCurrencyTargets = [];
        const duplicateTargets = [];

        for (const alloc of rawExplicitAllocs) {
          const tid = refToTargetId.get(alloc.invoiceRef);
          if (!tid) continue;
          const targetInv = graph.objects.get(tid);
          const invCurrency = targetInv?.money?.currency ?? null;
          const allocCurrency = alloc.currency || payCurrency;

          // 1. Negative allocation -> quarantine immediately, NEVER active
          if (alloc.allocatedMinor < 0n) {
            negativeTargets.push({ tid, alloc });
            graph.ambiguousCorrelations.push({
              correlationId: `amb:${pay.objectId}:neg_alloc:${tid}`,
              type: 'INVALID_NEGATIVE_ALLOCATION',
              paymentObjectId: pay.objectId,
              candidateInvoiceIds: [tid],
              amountMinor: alloc.allocatedMinor.toString(),
              currency: allocCurrency,
              confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
              reason: `Payment ${pay.externalRef} has negative allocation (${alloc.allocatedMinor.toString()}) for invoice ${targetInv?.externalRef}; quarantined and excluded from active settlement.`,
            });
            graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
              allocationBasis: 'NEGATIVE_ALLOCATION_QUARANTINED',
              allocatedMinor: null,
              attemptedAllocatedMinor: alloc.allocatedMinor.toString(),
              currency: allocCurrency,
              bankValueDate,
              settlementDate,
              postingDate,
              missingBankValueDate,
              allocationRowNumber: alloc.rowNumber,
              allocationSourceId: alloc.sourceId,
            });
            continue;
          }

          // 2. Currency validation: allocation currency MUST match BOTH payment currency AND invoice currency
          const allocVsPayMismatch = Boolean(payCurrency && allocCurrency && allocCurrency !== payCurrency);
          const allocVsInvMismatch = Boolean(invCurrency && allocCurrency && allocCurrency !== invCurrency);
          const payVsInvMismatch = Boolean(payCurrency && invCurrency && payCurrency !== invCurrency);
          if (allocVsPayMismatch || allocVsInvMismatch || payVsInvMismatch) {
            crossCurrencyTargets.push({ tid, alloc, invCurrency, allocCurrency });
            graph.ambiguousCorrelations.push({
              correlationId: `amb:${pay.objectId}:fx:${tid}`,
              type: 'CROSS_CURRENCY_PAYMENT_MISMATCH',
              paymentObjectId: pay.objectId,
              candidateInvoiceIds: [tid],
              amountMinor: alloc.allocatedMinor.toString(),
              currency: allocCurrency,
              paymentCurrency: payCurrency,
              targetCurrency: invCurrency,
              confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
              reason: `Allocation on payment ${pay.externalRef} (pay=${payCurrency}, alloc=${allocCurrency}) cannot settle invoice ${targetInv?.externalRef} (${invCurrency}) without an explicit evidenced FX conversion model.`,
            });
            graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
              allocationBasis: 'CROSS_CURRENCY_MISMATCH_BLOCKED',
              allocatedMinor: null,
              attemptedAllocatedMinor: alloc.allocatedMinor.toString(),
              currency: allocCurrency,
              paymentCurrency: payCurrency,
              targetCurrency: invCurrency,
              bankValueDate,
              settlementDate,
              postingDate,
              missingBankValueDate,
            });
            continue;
          }

          // 3. Duplicate vs legitimate multiple allocation components (distinct non-null componentKey)
          if (validAllocByTargetId.has(tid)) {
            const existing = validAllocByTargetId.get(tid);
            const hasDistinctComponent =
              Boolean(alloc.componentKey) &&
              existing.componentKeys.size > 0 &&
              !existing.componentKeys.has(alloc.componentKey);

            if (hasDistinctComponent) {
              existing.allocatedMinor += alloc.allocatedMinor;
              existing.componentKeys.add(alloc.componentKey);
              existing.components.push({
                componentKey: alloc.componentKey,
                allocatedMinor: alloc.allocatedMinor.toString(),
                rowNumber: alloc.rowNumber,
                sourceId: alloc.sourceId,
              });
            } else {
              duplicateTargets.push({
                targetInvoiceId: tid,
                invoiceRef: alloc.invoiceRef,
                duplicateAmountMinor: alloc.allocatedMinor.toString(),
                componentKey: alloc.componentKey,
                rowNumber: alloc.rowNumber,
              });
            }
            continue;
          }

          validAllocByTargetId.set(tid, {
            ...alloc,
            componentKeys: new Set(alloc.componentKey ? [alloc.componentKey] : []),
            components: [
              {
                componentKey: alloc.componentKey || 'PRIMARY',
                allocatedMinor: alloc.allocatedMinor.toString(),
                rowNumber: alloc.rowNumber,
                sourceId: alloc.sourceId,
              },
            ],
          });
        }

        if (duplicateTargets.length > 0) {
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:dup_alloc`,
            type: 'DUPLICATE_PAYMENT_ALLOCATION',
            paymentObjectId: pay.objectId,
            candidateInvoiceIds: duplicateTargets.map((d) => d.targetInvoiceId),
            duplicateEntries: duplicateTargets,
            amountMinor: payAvailableMinor?.toString() ?? null,
            currency: payCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} contains ${duplicateTargets.length} duplicate allocation record(s) to the same invoice; duplicate ignored to prevent value duplication.`,
          });
        }

        // Conservation check: SUM(valid explicit allocations) must NOT exceed available payment amount
        let totalAllocatedMinor = 0n;
        for (const alloc of validAllocByTargetId.values()) {
          totalAllocatedMinor += alloc.allocatedMinor;
        }

        const isNegativePayment = payAvailableMinor !== null && payAvailableMinor < 0n;
        const isExcessiveAllocation = !isNegativePayment && payAvailableMinor !== null && totalAllocatedMinor > payAvailableMinor;
        if (isNegativePayment) {
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:neg_payment`,
            type: 'INVALID_NEGATIVE_ALLOCATION',
            paymentObjectId: pay.objectId,
            candidateInvoiceIds: [...validAllocByTargetId.keys()],
            amountMinor: payAvailableMinor.toString(),
            currency: payCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} has negative available payment amount (${payAvailableMinor.toString()}); quarantined.`,
          });
        }
        if (isExcessiveAllocation) {
          const excessMinor = totalAllocatedMinor - payAvailableMinor;
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:excessive`,
            type: 'EXCESSIVE_PAYMENT_ALLOCATION',
            paymentObjectId: pay.objectId,
            candidateInvoiceIds: [...validAllocByTargetId.keys()],
            amountMinor: excessMinor.toString(),
            totalAllocatedMinor: totalAllocatedMinor.toString(),
            availablePaymentMinor: payAvailableMinor.toString(),
            currency: payCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} explicit allocations (${payCurrency ? formatMinorWithCurrency(totalAllocatedMinor, payCurrency) : totalAllocatedMinor.toString()}) exceed available payment amount (${payCurrency ? formatMinorWithCurrency(payAvailableMinor, payCurrency) : payAvailableMinor.toString()}) by ${payCurrency ? formatMinorWithCurrency(excessMinor, payCurrency) : excessMinor.toString()}. Quarantined without crediting invoices.`,
          });
        }

        for (const [tid, alloc] of validAllocByTargetId.entries()) {
          const quarantineActive = isExcessiveAllocation || isNegativePayment;
          const basis = isNegativePayment
            ? 'NEGATIVE_ALLOCATION_QUARANTINED'
            : isExcessiveAllocation
              ? 'EXCESSIVE_ALLOCATION_DISCREPANCY'
              : 'EXPLICIT_PER_INVOICE_ALLOCATION';
          graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
            allocationBasis: basis,
            allocatedMinor: quarantineActive ? null : alloc.allocatedMinor.toString(),
            attemptedAllocatedMinor: alloc.allocatedMinor.toString(),
            currency: payCurrency,
            bankValueDate,
            settlementDate,
            postingDate,
            missingBankValueDate,
            allocationRowNumber: alloc.rowNumber,
            allocationSourceId: alloc.sourceId,
            allocationComponents: alloc.components,
          });
          propagateEventsTo(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE);
          if (!quarantineActive) {
            settledMinorByInvoice.set(tid, (settledMinorByInvoice.get(tid) ?? 0n) + alloc.allocatedMinor);
          }
          for (const rel of graph.getRelatedObjects(tid, RELATION_QUALIFIER.BILLS_ORDER)) {
            propagateEventsTo(pay.objectId, rel.object.objectId, RELATION_QUALIFIER.SETTLES_INVOICE);
          }
        }

        // Preserve exact unallocated residual cash on any non-excessive, non-negative partially allocated payment
        if (!isExcessiveAllocation && !isNegativePayment && payAvailableMinor !== null && totalAllocatedMinor < payAvailableMinor) {
          const remainder = payAvailableMinor - totalAllocatedMinor;
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:remainder`,
            type: 'PARTIALLY_UNALLOCATED_PAYMENT',
            paymentObjectId: pay.objectId,
            counterpartyName: a.counterpartyName || null,
            candidateInvoiceIds: [...validAllocByTargetId.keys()],
            amountMinor: remainder.toString(),
            totalAllocatedMinor: totalAllocatedMinor.toString(),
            availablePaymentMinor: payAvailableMinor.toString(),
            currency: payCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} has an unallocated remainder of ${payCurrency ? formatMinorWithCurrency(remainder, payCurrency) : remainder.toString()} requiring allocation review.`,
          });
        }
        continue;
      }

      // Case 2: Single invoice referenced (1:1 or N:1 partial payment)
      if (uniqueTargets.length === 1 && unmatchedRefs.length === 0) {
        const tid = uniqueTargets[0];
        const targetInv = graph.objects.get(tid);
        const invCurrency = targetInv?.money?.currency ?? null;
        if (payAvailableMinor !== null && payAvailableMinor < 0n) {
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:neg_alloc:${tid}`,
            type: 'INVALID_NEGATIVE_ALLOCATION',
            paymentObjectId: pay.objectId,
            candidateInvoiceIds: [tid],
            amountMinor: payAvailableMinor.toString(),
            currency: payCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} has negative amount (${payAvailableMinor.toString()}); quarantined and excluded from active settlement.`,
          });
          graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
            allocationBasis: 'NEGATIVE_ALLOCATION_QUARANTINED',
            allocatedMinor: null,
            attemptedAllocatedMinor: payAvailableMinor.toString(),
            currency: payCurrency,
            bankValueDate,
            settlementDate,
            postingDate,
            missingBankValueDate,
          });
          continue;
        }
        if (payCurrency && invCurrency && payCurrency !== invCurrency) {
          graph.ambiguousCorrelations.push({
            correlationId: `amb:${pay.objectId}:fx:${tid}`,
            type: 'CROSS_CURRENCY_PAYMENT_MISMATCH',
            paymentObjectId: pay.objectId,
            candidateInvoiceIds: [tid],
            amountMinor: payAvailableMinor?.toString() ?? null,
            currency: payCurrency,
            targetCurrency: invCurrency,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            reason: `Payment ${pay.externalRef} (${payCurrency}) cannot settle invoice ${targetInv?.externalRef} (${invCurrency}) without an explicit evidenced FX conversion model.`,
          });
          graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
            allocationBasis: 'CROSS_CURRENCY_MISMATCH_BLOCKED',
            allocatedMinor: null,
            currency: payCurrency,
            targetCurrency: invCurrency,
            bankValueDate,
            settlementDate,
            postingDate,
            missingBankValueDate,
          });
          continue;
        }

        graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
          allocationBasis: 'EXPLICIT_REFERENCE',
          allocatedMinor: payAvailableMinor !== null ? payAvailableMinor.toString() : null,
          currency: payCurrency,
          bankValueDate,
          settlementDate,
          postingDate,
          missingBankValueDate,
        });
        propagateEventsTo(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE);
        if (payAvailableMinor !== null) {
          settledMinorByInvoice.set(tid, (settledMinorByInvoice.get(tid) ?? 0n) + payAvailableMinor);
        }
        for (const rel of graph.getRelatedObjects(tid, RELATION_QUALIFIER.BILLS_ORDER)) {
          propagateEventsTo(pay.objectId, rel.object.objectId, RELATION_QUALIFIER.SETTLES_INVOICE);
        }
        continue;
      }

      // Case 3: 1:N Grouped remittance WITHOUT explicit per-invoice allocations -> MUST remain ambiguous!
      for (const tid of uniqueTargets) {
        graph.linkObjects(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE, {
          allocationBasis: 'GROUPED_REMITTANCE_UNSPLIT',
          allocatedMinor: null,
          currency: payCurrency,
          bankValueDate,
          settlementDate,
          postingDate,
          missingBankValueDate,
        });
        propagateEventsTo(pay.objectId, tid, RELATION_QUALIFIER.SETTLES_INVOICE);
      }
      graph.ambiguousCorrelations.push({
        correlationId: `amb:${pay.objectId}`,
        type: 'UNSPLIT_MULTI_INVOICE_REMITTANCE',
        paymentObjectId: pay.objectId,
        counterpartyName: a.counterpartyName || null,
        amountMinor: payAvailableMinor?.toString() ?? null,
        currency: payCurrency,
        candidateInvoiceIds: uniqueTargets,
        confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        reason: `Single payment ${pay.externalRef} references ${uniqueTargets.length} invoices without explicit per-invoice allocation; kept ambiguous (never auto-assigned to first invoice).`,
      });
      continue;
    }

    // Case 4: No explicit invoice reference on payment -> quarantine heuristic candidates without auto-settling
    const pKey = normalizePartyKey(a.counterpartyTaxId, a.counterpartyName);
    const samePartyInvoices = pKey ? openInvoicesByParty.get(pKey) ?? [] : [];
    const exactAmountMatches = samePartyInvoices.filter(
      (inv) =>
        inv.money?.currency === payCurrency &&
        inv.money?.grossMinor !== undefined &&
        payAvailableMinor !== null &&
        BigInt(inv.money.grossMinor) === payAvailableMinor
    );

    graph.ambiguousCorrelations.push({
      correlationId: `amb:${pay.objectId}`,
      type: exactAmountMatches.length ? 'HEURISTIC_UNREFERENCED_MATCH_CANDIDATE' : 'UNALLOCATED_CASH_RECEIPT',
      paymentObjectId: pay.objectId,
      counterpartyName: a.counterpartyName || null,
      amountMinor: payAvailableMinor?.toString() ?? null,
      currency: payCurrency,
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
  EXCESSIVE_ALLOCATION_QUARANTINE_ENFORCED: true,
  POSTING_DATE_SUBSTITUTION_FORBIDDEN: true,
  REVERSAL_EVENT_CODE: EVENT_TYPE.PAYMENT_REVERSED.code,
});
