// InvoiceGuard Data Normalization Pipeline
// Converts heterogeneous, consent-approved CSV/TSV uploads or wide ERP tables into canonical
// ObjectCentricGraph objects, events, relations, explicit M:N payment allocations,
// strictly separated financial date semantics, and complete content-hashed source row lineage.

import { readDate } from '../loop/ledger.js';
import {
  assertDataConsent,
  DATE_SEMANTIC_ROLE,
  normalizeCurrency,
  parseMoneyToMinor,
} from '../platform/contracts.js';
import { createRecordLineage } from '../evidence/provenance.js';
import {
  EVENT_TYPE,
  OBJECT_TYPE,
  ObjectCentricGraph,
  RELATION_QUALIFIER,
  TIME_PRECISION,
} from '../domain/canonical-model.js';
import { correlateObjectCentricGraph, normalizeDocRef, normalizePartyKey, splitMultiRefs } from '../domain/identity-correlation.js';
import { DATASET_ROLES, extractMappedRow, parseCsvSafe, profileDataset } from './profiler-mapper.js';

function addDaysIso(isoDate, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + Number(days)));
  return d.toISOString().slice(0, 10);
}

function parseBool(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (['true', 'yes', 'si', 'sí', '1', 'confirmed', 'y'].includes(s)) return true;
  if (['false', 'no', '0', 'disputed', 'unconfirmed', 'n'].includes(s)) return false;
  return null;
}

function parseNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses inline explicit per-invoice allocation spec such as "INV-1:400.00;INV-2:600.00"
 * using exact BigInt minor units.
 */
function parseAllocationsSpec(rawSpec, currency, decimalProfile, sourceId, rowNumber) {
  if (!rawSpec || !String(rawSpec).trim()) return [];
  const entries = [];
  const parts = String(rawSpec).split(/[;|]+/).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const sepIdx = part.indexOf(':');
    if (sepIdx <= 0) {
      const err = new Error(`ERR_INVALID_ALLOCATION_SPEC("${part}"): Expected "INVOICE_REF:AMOUNT"`);
      err.code = 'ERR_INVALID_ALLOCATION_SPEC';
      throw err;
    }
    const ref = normalizeDocRef(part.slice(0, sepIdx));
    const amtRaw = part.slice(sepIdx + 1).trim();
    const allocatedMinor = parseMoneyToMinor(amtRaw, currency, decimalProfile);
    entries.push({
      invoiceRef: ref,
      allocatedMinor: allocatedMinor.toString(),
      currency,
      sourceId,
      rowNumber,
      origin: 'INLINE_ALLOCATIONS_SPEC',
    });
  }
  return entries;
}

export function normalizeWorkspaceDatasets({
  sources = [],
  mappingOverrides = {},
  tenantContext,
}) {
  assertDataConsent(tenantContext);

  const graph = new ObjectCentricGraph({ tenantId: tenantContext.tenantId });
  const profiles = [];
  const artifacts = [];
  const rejectedRows = [];
  let totalRows = 0;

  for (let sIdx = 0; sIdx < sources.length; sIdx++) {
    const src = sources[sIdx];
    const sourceId = src.sourceId || `src_${sIdx + 1}`;
    const filename = src.filename || `${sourceId}.csv`;
    const profile = profileDataset({
      sourceId,
      filename,
      rawText: src.rawText,
      explicitRole: src.role || null,
      tenantId: tenantContext.tenantId,
      consentGranted: tenantContext.consentGranted,
    });
    profiles.push(profile);
    artifacts.push(profile.artifact);
    if (!profile.parseOk) continue;

    const parsed = parseCsvSafe(src.rawText);
    const decimalProfile =
      tenantContext.decimalProfile === 'AUTO'
        ? profile.decimalConventionSuggestion
        : tenantContext.decimalProfile;
    const dateOrder =
      src.dateOrder || profile.dateConventionSuggestion || tenantContext.dateOrder || 'ISO';
    const srcOverrides = mappingOverrides[sourceId] || {};

    // Build effective mapping dictionary for provenance
    const appliedFieldMappings = {};
    for (const col of profile.columns) {
      const target = srcOverrides[col.header] ?? col.proposedCanonicalField;
      if (target) appliedFieldMappings[col.header] = target;
    }

    for (const r of parsed.rows) {
      totalRows++;
      const row = extractMappedRow(r.cells, profile.columns, srcOverrides);
      const rawKey = row.docId || `row_${r.row}`;
      const warnings = [];
      const transformations = [
        `role=${profile.datasetRole}`,
        `decimalProfile=${decimalProfile}`,
        `dateOrder=${dateOrder}`,
      ];

      try {
        const currency = row.currency ? normalizeCurrency(row.currency) : tenantContext.baseCurrency;
        if (!row.currency) {
          transformations.push(`currencyDefaulted=${currency}`);
        }
        const safeMoney = (val) =>
          val !== undefined && val !== null && val !== '' ? parseMoneyToMinor(val, currency, decimalProfile) : null;
        const safeDate = (val) => {
          if (!val) return null;
          const iso = readDate(val, dateOrder);
          if (!iso && /^\d{4}-\d{2}-\d{2}T/.test(String(val))) return String(val).slice(0, 10);
          return iso;
        };

        const grossMinor = safeMoney(row.grossAmount);
        const netMinor = safeMoney(row.netAmount);
        const taxMinor = safeMoney(row.taxAmount);
        const irpfMinor = safeMoney(row.irpfAmount);

        const role = profile.datasetRole;
        const makeLineage = (extraWarnings = [], extraTransforms = []) =>
          createRecordLineage({
            sourceId,
            sourceSha256: profile.artifact.sourceSha256,
            rowNumber: r.row,
            rawKey,
            fieldMappings: appliedFieldMappings,
            transformations: [...transformations, ...extraTransforms],
            warnings: [...warnings, ...extraWarnings],
          });

        const partyType =
          role === DATASET_ROLES.SUPPLIER_INVOICES || role === DATASET_ROLES.PURCHASE_ORDERS_RECEIPTS
            ? OBJECT_TYPE.SUPPLIER
            : OBJECT_TYPE.CUSTOMER;

        if (row.counterpartyName || row.counterpartyTaxId || row.counterpartyId) {
          const pKey = normalizePartyKey(row.counterpartyTaxId, row.counterpartyName) || row.counterpartyId;
          const partyObjectId = `${partyType}:${pKey}`;
          graph.upsertObject({
            objectId: partyObjectId,
            objectType: partyType,
            externalRef: row.counterpartyId || pKey,
            attributes: {
              name: row.counterpartyName || row.counterpartyId || pKey,
              taxId: row.counterpartyTaxId || null,
            },
            lineage: makeLineage(),
          });
        }

        if (row.contractRef) {
          const cid = `CONTRACT:${normalizeDocRef(row.contractRef)}`;
          graph.upsertObject({
            objectId: cid,
            objectType: OBJECT_TYPE.CONTRACT,
            externalRef: row.contractRef,
            attributes: { docId: row.contractRef },
            lineage: makeLineage(),
          });
        }

        if (role === DATASET_ROLES.CONTRACTS) {
          const objId = `CONTRACT:${normalizeDocRef(rawKey)}`;
          const lineage = makeLineage();
          graph.upsertObject({
            objectId: objId,
            objectType: OBJECT_TYPE.CONTRACT,
            externalRef: rawKey,
            attributes: {
              docId: rawKey,
              counterpartyName: row.counterpartyName || null,
              counterpartyTaxId: row.counterpartyTaxId || null,
              paymentTermsDays: parseNum(row.paymentTermsDays),
              earlyDiscountPct: parseNum(row.earlyDiscountPct),
              earlyDiscountDays: parseNum(row.earlyDiscountDays),
              contractInterestPct: parseNum(row.contractInterestPct),
              jurisdiction: row.jurisdiction || tenantContext.jurisdiction,
              governingLaw: row.governingLaw || null,
            },
            lineage,
          });
          const actDate = safeDate(row.issueDate) || tenantContext.observationCutoffDate;
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:contract`,
            eventType: EVENT_TYPE.CONTRACT_ACTIVATED.code,
            eventTime: actDate,
            objectLinks: [{ objectId: objId, qualifier: RELATION_QUALIFIER.GOVERNS }],
            lineage,
          });
          continue;
        }

        if (role === DATASET_ROLES.SALES_ORDERS) {
          const objId = `SO:${normalizeDocRef(rawKey)}`;
          const orderDate = safeDate(row.issueDate);
          const lineage = makeLineage();
          graph.upsertObject({
            objectId: objId,
            objectType: OBJECT_TYPE.SALES_ORDER,
            externalRef: rawKey,
            attributes: {
              docId: rawKey,
              counterpartyName: row.counterpartyName || null,
              counterpartyTaxId: row.counterpartyTaxId || null,
              contractRef: row.contractRef || null,
              channel: row.channel || null,
              paymentTermsDays: parseNum(row.paymentTermsDays),
            },
            money: netMinor !== null || grossMinor !== null ? { grossMinor: grossMinor ?? netMinor, netMinor, currency } : null,
            lineage,
          });
          if (orderDate) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:so`,
              eventType: EVENT_TYPE.SALES_ORDER_CREATED.code,
              eventTime: orderDate,
              amountMinor: grossMinor ?? netMinor,
              currency,
              attributes: { channel: row.channel || null },
              objectLinks: [{ objectId: objId, qualifier: RELATION_QUALIFIER.BILLS_ORDER }],
              lineage,
            });
          }
          continue;
        }

        if (role === DATASET_ROLES.DELIVERIES) {
          const objId = `DEL:${normalizeDocRef(rawKey)}`;
          const delDate = safeDate(row.deliveryDate) || safeDate(row.issueDate);
          const lineage = makeLineage();
          graph.upsertObject({
            objectId: objId,
            objectType: OBJECT_TYPE.DELIVERY,
            externalRef: rawKey,
            attributes: {
              docId: rawKey,
              orderRef: row.orderRef || null,
              counterpartyName: row.counterpartyName || null,
              counterpartyTaxId: row.counterpartyTaxId || null,
              deliveryDate: delDate,
              performanceConfirmed: parseBool(row.performanceConfirmed) ?? true,
            },
            money: netMinor !== null || grossMinor !== null ? { grossMinor: grossMinor ?? netMinor, netMinor, currency } : null,
            lineage,
          });
          if (delDate) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:del`,
              eventType: EVENT_TYPE.DELIVERY_CONFIRMED.code,
              eventTime: delDate,
              amountMinor: grossMinor ?? netMinor,
              currency,
              objectLinks: [{ objectId: objId, qualifier: RELATION_QUALIFIER.FULFILLS_ORDER }],
              lineage,
            });
          }
          continue;
        }

        if (role === DATASET_ROLES.PURCHASE_ORDERS_RECEIPTS) {
          const poId = `PO:${normalizeDocRef(rawKey)}`;
          const poDate = safeDate(row.issueDate);
          const grDate = safeDate(row.deliveryDate);
          const poAmountMinor = safeMoney(row.poCeilingAmount) ?? grossMinor ?? netMinor;
          const lineage = makeLineage();

          graph.upsertObject({
            objectId: poId,
            objectType: OBJECT_TYPE.PURCHASE_ORDER,
            externalRef: rawKey,
            attributes: {
              docId: rawKey,
              counterpartyName: row.counterpartyName || null,
              counterpartyTaxId: row.counterpartyTaxId || null,
              approverId: row.approverId || null,
              channel: row.channel || null,
              approvalThresholdMinor: safeMoney(row.approvalThreshold)?.toString() ?? null,
              unitPriceMinor: safeMoney(row.unitPrice)?.toString() ?? null,
              quantityOrdered: parseNum(row.quantityOrdered),
              issueDate: poDate,
              requiresGoodsReceipt: grDate !== null || parseNum(row.quantityReceived) !== null,
            },
            money: poAmountMinor !== null ? { grossMinor: poAmountMinor, netMinor, currency } : null,
            lineage,
          });

          if (poDate) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:po`,
              eventType: EVENT_TYPE.PO_CREATED.code,
              eventTime: poDate,
              amountMinor: poAmountMinor,
              currency,
              resourceId: row.approverId || null,
              objectLinks: [{ objectId: poId, qualifier: RELATION_QUALIFIER.BILLS_ORDER }],
              lineage,
            });
          }

          if (row.deliveryRef || grDate || parseNum(row.quantityReceived) !== null) {
            const grRef = row.deliveryRef || `GRN-${rawKey}`;
            const grId = `GR:${normalizeDocRef(grRef)}`;
            graph.upsertObject({
              objectId: grId,
              objectType: OBJECT_TYPE.GOODS_RECEIPT,
              externalRef: grRef,
              attributes: {
                docId: grRef,
                orderRef: rawKey,
                counterpartyName: row.counterpartyName || null,
                counterpartyTaxId: row.counterpartyTaxId || null,
                quantityReceived: parseNum(row.quantityReceived),
                deliveryDate: grDate,
              },
              lineage,
            });
            if (grDate) {
              graph.addEvent({
                eventId: `evt:${sourceId}:${r.row}:gr`,
                eventType: EVENT_TYPE.GOODS_RECEIVED.code,
                eventTime: grDate,
                objectLinks: [
                  { objectId: grId, qualifier: RELATION_QUALIFIER.MATCHES_RECEIPT },
                  { objectId: poId, qualifier: RELATION_QUALIFIER.FULFILLS_ORDER },
                ],
                lineage,
              });
            }
          }
          continue;
        }

        if (role === DATASET_ROLES.AR_PAYMENTS) {
          const eventTypeRaw = String(row.paymentEventType || '').toUpperCase();
          const isReversal = eventTypeRaw.includes('REVERSAL') || eventTypeRaw.includes('CHARGEBACK');
          const direction = String(row.direction || 'AR').toUpperCase();

          // Strictly separate Bank Value Date, Settlement Date, Posting Date, and Effective Event Date.
          // NEVER silently copy postingDate into bankValueDate or settlementValueDate.
          const bankValueDate = safeDate(row.bankValueDate);
          const settlementDate = safeDate(row.settlementValueDate);
          const postingDate = safeDate(row.postingDate);
          const issueDate = safeDate(row.issueDate);

          const effectiveDate = bankValueDate || settlementDate || null;
          const eventTimeForTimeline = effectiveDate || postingDate || issueDate || null;
          const dateUncertaintyWarnings = [];
          if (!bankValueDate && !settlementDate && postingDate) {
            dateUncertaintyWarnings.push('MISSING_BANK_VALUE_DATE_POSTING_DATE_ONLY');
          } else if (!bankValueDate && settlementDate) {
            dateUncertaintyWarnings.push('BANK_VALUE_DATE_NOT_EXPLICIT_USING_SETTLEMENT_DATE');
          } else if (!bankValueDate && !settlementDate && !postingDate) {
            dateUncertaintyWarnings.push('MISSING_ALL_SETTLEMENT_AND_VALUE_DATES');
          }

          const effectiveDateRole = bankValueDate
            ? DATE_SEMANTIC_ROLE.BANK_VALUE_DATE
            : settlementDate
              ? DATE_SEMANTIC_ROLE.SETTLEMENT_DATE
              : postingDate
                ? DATE_SEMANTIC_ROLE.POSTING_DATE
                : null;

          const allocatedMinorFromCol = safeMoney(row.allocatedAmount);
          const inlineAllocs = parseAllocationsSpec(row.allocationsSpec, currency, decimalProfile, sourceId, r.row);
          const rowInvoiceRefs = splitMultiRefs(row.invoiceRefs);

          const rowAllocations = [...inlineAllocs];
          if (rowAllocations.length === 0 && rowInvoiceRefs.length === 1 && allocatedMinorFromCol !== null) {
            rowAllocations.push({
              invoiceRef: rowInvoiceRefs[0],
              allocatedMinor: allocatedMinorFromCol.toString(),
              currency,
              sourceId,
              rowNumber: r.row,
              origin: 'ROW_ALLOCATED_AMOUNT',
            });
          }

          const payObjId = `PAY:${normalizeDocRef(rawKey)}`;
          const existingPay = graph.objects.get(payObjId);
          const lineage = makeLineage(
            dateUncertaintyWarnings,
            [
              `effectiveDateRole=${effectiveDateRole || 'NONE'}`,
              ...(rowAllocations.length ? [`explicitAllocationsCount=${rowAllocations.length}`] : []),
            ]
          );

          if (existingPay) {
            // Multi-row remittance advice sharing the same payment_id: merge refs & explicit allocations cleanly!
            const prevAttrs = existingPay.attributes || {};
            const mergedRefs = [...new Set([...splitMultiRefs(prevAttrs.invoiceRefs), ...rowInvoiceRefs])];
            const prevAllocs = Array.isArray(prevAttrs.explicitAllocations) ? [...prevAttrs.explicitAllocations] : [];
            const prevCur = existingPay.money?.currency || null;
            const currencyConflict = Boolean(prevCur && currency && prevCur !== currency) || Boolean(prevAttrs.multiRowCurrencyConflict);
            const conflictingCurrencies = [
              ...new Set([...(prevAttrs.conflictingCurrencies || []), prevCur, currency].filter(Boolean)),
            ];

            // Track C: Multi-row payments with inconsistent currencies must NEVER be summed!
            if (currencyConflict) {
              if (
                prevAllocs.length === 0 &&
                splitMultiRefs(prevAttrs.invoiceRefs).length === 1 &&
                existingPay.money?.grossMinor !== null &&
                existingPay.money?.grossMinor !== undefined
              ) {
                prevAllocs.push({
                  invoiceRef: splitMultiRefs(prevAttrs.invoiceRefs)[0],
                  allocatedMinor: existingPay.money.grossMinor.toString(),
                  currency: prevCur,
                  sourceId: existingPay.lineages?.[0]?.sourceId || sourceId,
                  rowNumber: existingPay.lineages?.[0]?.rowNumber || null,
                  origin: 'MULTI_ROW_REMITTANCE_LINE',
                });
              }
              if (rowAllocations.length === 0 && rowInvoiceRefs.length === 1 && grossMinor !== null) {
                rowAllocations.push({
                  invoiceRef: rowInvoiceRefs[0],
                  allocatedMinor: grossMinor.toString(),
                  currency,
                  sourceId,
                  rowNumber: r.row,
                  origin: 'MULTI_ROW_REMITTANCE_LINE',
                });
              }
            } else if (
              prevAllocs.length === 0 &&
              splitMultiRefs(prevAttrs.invoiceRefs).length === 1 &&
              existingPay.money?.grossMinor !== null &&
              existingPay.money?.grossMinor !== undefined &&
              rowInvoiceRefs.length === 1 &&
              allocatedMinorFromCol === null &&
              grossMinor !== null
            ) {
              prevAllocs.push({
                invoiceRef: splitMultiRefs(prevAttrs.invoiceRefs)[0],
                allocatedMinor: existingPay.money.grossMinor.toString(),
                currency: existingPay.money.currency,
                sourceId: existingPay.lineages?.[0]?.sourceId || sourceId,
                rowNumber: existingPay.lineages?.[0]?.rowNumber || null,
                origin: 'MULTI_ROW_REMITTANCE_LINE',
              });
              rowAllocations.push({
                invoiceRef: rowInvoiceRefs[0],
                allocatedMinor: grossMinor.toString(),
                currency,
                sourceId,
                rowNumber: r.row,
                origin: 'MULTI_ROW_REMITTANCE_LINE',
              });
              // Only sum when both rows share the exact same currency and are non-negative
              if (BigInt(existingPay.money.grossMinor) >= 0n && grossMinor >= 0n) {
                existingPay.money = {
                  grossMinor: BigInt(existingPay.money.grossMinor) + grossMinor,
                  currency: existingPay.money.currency,
                };
              }
            } else if (
              rowAllocations.length === 0 &&
              rowInvoiceRefs.length === 1 &&
              allocatedMinorFromCol === null &&
              grossMinor !== null &&
              prevAllocs.length > 0 &&
              prevAllocs[0].origin === 'MULTI_ROW_REMITTANCE_LINE'
            ) {
              rowAllocations.push({
                invoiceRef: rowInvoiceRefs[0],
                allocatedMinor: grossMinor.toString(),
                currency,
                sourceId,
                rowNumber: r.row,
                origin: 'MULTI_ROW_REMITTANCE_LINE',
              });
              if (BigInt(existingPay.money.grossMinor) >= 0n && grossMinor >= 0n) {
                existingPay.money = {
                  grossMinor: BigInt(existingPay.money.grossMinor) + grossMinor,
                  currency: existingPay.money.currency,
                };
              }
            }

            const mergedAllocs = [...prevAllocs, ...rowAllocations];
            const mergedWarnings = [
              ...new Set([
                ...(prevAttrs.dateUncertaintyWarnings || []),
                ...dateUncertaintyWarnings,
                ...(currencyConflict ? ['MULTI_ROW_PAYMENT_CURRENCY_CONFLICT'] : []),
              ]),
            ];
            graph.upsertObject({
              objectId: payObjId,
              objectType: OBJECT_TYPE.PAYMENT,
              externalRef: rawKey,
              attributes: {
                ...prevAttrs,
                invoiceRefs: mergedRefs.join(';') || null,
                explicitAllocations: mergedAllocs,
                multiRowCurrencyConflict: currencyConflict,
                conflictingCurrencies: currencyConflict ? conflictingCurrencies : [],
                bankValueDate: prevAttrs.bankValueDate || bankValueDate,
                settlementValueDate: prevAttrs.settlementValueDate || settlementDate,
                postingDate: prevAttrs.postingDate || postingDate,
                effectiveDateRole: prevAttrs.effectiveDateRole || effectiveDateRole,
                dateUncertaintyWarnings: mergedWarnings,
              },
              money: currencyConflict
                ? { grossMinor: null, currency: null }
                : existingPay.money || (grossMinor !== null ? { grossMinor, currency } : null),
              lineage,
            });
          } else {
            graph.upsertObject({
              objectId: payObjId,
              objectType: OBJECT_TYPE.PAYMENT,
              externalRef: rawKey,
              attributes: {
                docId: rawKey,
                direction,
                invoiceRefs: row.invoiceRefs || (rowAllocations.length ? rowAllocations.map((a) => a.invoiceRef).join(';') : null),
                explicitAllocations: rowAllocations,
                counterpartyName: row.counterpartyName || null,
                counterpartyTaxId: row.counterpartyTaxId || null,
                bankValueDate,
                settlementValueDate: settlementDate,
                postingDate,
                effectiveDateRole,
                dateUncertaintyWarnings,
                paymentEventType: eventTypeRaw || (isReversal ? 'PAYMENT_REVERSAL' : 'PAYMENT'),
                settlementMethod: row.paymentInstrumentRegime || 'BANK_TRANSFER',
              },
              money: grossMinor !== null ? { grossMinor, currency } : null,
              lineage,
            });
          }

          if (eventTimeForTimeline) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:pay`,
              eventType: isReversal
                ? EVENT_TYPE.PAYMENT_REVERSED.code
                : direction === 'AP'
                  ? EVENT_TYPE.PAYMENT_RELEASED.code
                  : EVENT_TYPE.PAYMENT_RECEIVED.code,
              eventTime: eventTimeForTimeline,
              effectiveTime: effectiveDate || eventTimeForTimeline,
              sourceRecordedTime: postingDate || null,
              amountMinor: allocatedMinorFromCol ?? grossMinor,
              currency,
              attributes: {
                bankValueDate,
                settlementDate,
                postingDate,
                effectiveDateRole,
                dateUncertaintyWarnings,
              },
              objectLinks: [{ objectId: payObjId, qualifier: RELATION_QUALIFIER.SETTLES_INVOICE }],
              lineage,
            });
          }
          continue;
        }

        // SALES_INVOICES (AR) or SUPPLIER_INVOICES (AP)
        const docTypeStr = String(row.docType || '').toUpperCase();
        const isCreditNote =
          docTypeStr.includes('CREDIT') || docTypeStr.includes('ABONO') || docTypeStr.includes('RECTIFICATIVA');
        const isSupplierSide =
          role === DATASET_ROLES.SUPPLIER_INVOICES ||
          String(row.direction || '').toUpperCase() === 'AP' ||
          docTypeStr.includes('SUPPLIER');

        const objectType = isCreditNote
          ? OBJECT_TYPE.CREDIT_NOTE
          : isSupplierSide
            ? OBJECT_TYPE.SUPPLIER_INVOICE
            : OBJECT_TYPE.INVOICE;
        const prefix = isCreditNote ? 'CN' : isSupplierSide ? 'APINV' : 'INV';
        const invObjId = `${prefix}:${normalizeDocRef(rawKey)}`;

        const issueDate = safeDate(row.issueDate);
        const recvDate = safeDate(row.invoiceReceivedDate);
        const delDate = safeDate(row.deliveryDate);
        const accDate = safeDate(row.acceptanceDate);
        const termsDays = parseNum(row.paymentTermsDays);
        const explicitDueDate = safeDate(row.dueDate);
        const derivedDueDate =
          explicitDueDate ||
          (delDate && termsDays !== null
            ? addDaysIso(delDate, termsDays)
            : issueDate && termsDays !== null
              ? addDaysIso(issueDate, termsDays)
              : null);
        const blockedDate = safeDate(row.blockedDate);
        const reworkDate = safeDate(row.reworkDate);
        const approvedDate = safeDate(row.approvedDate);
        const paidBankValueDate = safeDate(row.bankValueDate);
        const paidSettlementDate = safeDate(row.settlementValueDate);
        const paidPostingDate = safeDate(row.postingDate);
        const paidDate = paidBankValueDate || paidSettlementDate || null;
        const reworkCount = parseNum(row.reworkCount) ?? 0;

        const invLineage = makeLineage([], [
          `objectType=${objectType}`,
          explicitDueDate ? 'dueDate=EXPLICIT' : derivedDueDate ? 'dueDate=DERIVED' : 'dueDate=MISSING',
        ]);

        graph.upsertObject({
          objectId: invObjId,
          objectType,
          externalRef: rawKey,
          attributes: {
            docId: rawKey,
            officeId: row.officeId || tenantContext.tenantId,
            counterpartyId: row.counterpartyId || null,
            counterpartyName: row.counterpartyName || null,
            counterpartyTaxId: row.counterpartyTaxId || null,
            orderRef: row.orderRef || null,
            deliveryRef: row.deliveryRef || null,
            originalInvoiceRef: row.originalInvoiceRef || null,
            contractRef: row.contractRef || null,
            jurisdiction: row.jurisdiction || tenantContext.jurisdiction,
            governingLaw: row.governingLaw || null,
            // Preserve null/missing debtorType — NEVER silently invent PRIVATE_COMMERCIAL
            debtorType: row.debtorType ? String(row.debtorType).trim().toUpperCase() : null,
            performanceConfirmed: parseBool(row.performanceConfirmed),
            paymentInstrumentRegime: row.paymentInstrumentRegime || 'BANK_TRANSFER',
            issueDate,
            invoiceReceivedDate: recvDate,
            deliveryDate: delDate,
            acceptanceDate: accDate,
            dueDate: derivedDueDate,
            explicitDueDate,
            paymentTermsDays: termsDays,
            earlyDiscountPct: parseNum(row.earlyDiscountPct),
            earlyDiscountDays: parseNum(row.earlyDiscountDays),
            contractInterestPct: parseNum(row.contractInterestPct),
            quantityBilled: parseNum(row.quantityBilled),
            billedUnitPriceMinor: safeMoney(row.billedUnitPrice)?.toString() ?? null,
            approverId: row.approverId || null,
            channel: row.channel || null,
            reworkCount,
            direction: isSupplierSide ? 'AP' : 'AR',
          },
          money: {
            grossMinor: grossMinor ?? ((netMinor ?? 0n) + (taxMinor ?? 0n)),
            netMinor,
            taxMinor,
            irpfMinor,
            currency,
          },
          lineage: invLineage,
        });

        const baseLinks = [{ objectId: invObjId, qualifier: RELATION_QUALIFIER.BILLS_ORDER }];
        const amt = grossMinor ?? netMinor;

        if (isCreditNote) {
          if (issueDate) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:cn`,
              eventType: EVENT_TYPE.CREDIT_NOTE_ISSUED.code,
              eventTime: issueDate,
              amountMinor: amt,
              currency,
              objectLinks: baseLinks,
              lineage: invLineage,
            });
          }
          continue;
        }

        if (delDate && !isSupplierSide && !row.deliveryRef) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:del_inline`,
            eventType: EVENT_TYPE.DELIVERY_CONFIRMED.code,
            eventTime: delDate,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (accDate && !isSupplierSide) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:acc`,
            eventType: EVENT_TYPE.CUSTOMER_ACCEPTANCE.code,
            eventTime: accDate,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (issueDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:issued`,
            eventType: isSupplierSide
              ? EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code
              : EVENT_TYPE.INVOICE_ISSUED.code,
            eventTime: isSupplierSide ? (recvDate || issueDate) : issueDate,
            effectiveTime: issueDate,
            amountMinor: amt,
            currency,
            resourceId: row.approverId || null,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (recvDate && !isSupplierSide) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:recv`,
            eventType: EVENT_TYPE.INVOICE_RECEIVED_BY_CUSTOMER.code,
            eventTime: recvDate,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (blockedDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:blocked`,
            eventType: EVENT_TYPE.INVOICE_BLOCKED.code,
            eventTime: blockedDate,
            resourceId: row.approverId || null,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (reworkDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:rework`,
            eventType: EVENT_TYPE.INVOICE_REWORK_EDITED.code,
            eventTime: reworkDate,
            resourceId: row.approverId || null,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        } else if (reworkCount > 0 && issueDate) {
          const rwDay = addDaysIso(issueDate, 2) || issueDate;
          for (let k = 0; k < Math.min(reworkCount, 3); k++) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:rework_syn_${k + 1}`,
              eventType: EVENT_TYPE.INVOICE_REWORK_EDITED.code,
              eventTime: addDaysIso(rwDay, k) || rwDay,
              timePrecision: TIME_PRECISION.SYNTHETIC_MILESTONE,
              resourceId: row.approverId || null,
              attributes: { derivedFromReworkCount: reworkCount },
              objectLinks: baseLinks,
              lineage: invLineage,
            });
          }
        }
        if (approvedDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:approved`,
            eventType: EVENT_TYPE.INVOICE_APPROVED.code,
            eventTime: approvedDate,
            resourceId: row.approverId || null,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (derivedDueDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:due`,
            eventType: EVENT_TYPE.INVOICE_DUE.code,
            eventTime: derivedDueDate,
            objectLinks: baseLinks,
            lineage: invLineage,
          });
        }
        if (paidDate && isSupplierSide) {
          const synPayId = `PAY:AP_${normalizeDocRef(rawKey)}`;
          graph.upsertObject({
            objectId: synPayId,
            objectType: OBJECT_TYPE.PAYMENT,
            externalRef: `AP_${rawKey}`,
            attributes: {
              docId: `AP_${rawKey}`,
              direction: 'AP',
              invoiceRefs: rawKey,
              counterpartyName: row.counterpartyName || null,
              counterpartyTaxId: row.counterpartyTaxId || null,
              bankValueDate: paidBankValueDate,
              settlementValueDate: paidSettlementDate,
              postingDate: paidPostingDate,
            },
            money: amt !== null ? { grossMinor: amt, currency } : null,
            lineage: invLineage,
          });
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:appay`,
            eventType: EVENT_TYPE.PAYMENT_RELEASED.code,
            eventTime: paidDate,
            amountMinor: amt,
            currency,
            objectLinks: [
              { objectId: synPayId, qualifier: RELATION_QUALIFIER.SETTLES_INVOICE },
              { objectId: invObjId, qualifier: RELATION_QUALIFIER.SETTLES_INVOICE },
            ],
            lineage: invLineage,
          });
        }
      } catch (err) {
        rejectedRows.push({
          sourceId,
          rowNumber: r.row,
          rawKey,
          errorCode: err.code || 'ROW_NORMALIZATION_ERROR',
          errorMessage: err.message,
        });
      }
    }
  }

  correlateObjectCentricGraph(graph);

  return {
    graph,
    artifacts,
    profiles,
    rejectedRows,
    qualitySummary: {
      sourceCount: sources.length,
      totalInputRows: totalRows,
      rejectedRowCount: rejectedRows.length,
      formulaInjectionWarnings: profiles.reduce((acc, p) => acc + (p.formulaWarnings || 0), 0),
      ambiguousMappingFields: profiles.reduce(
        (acc, p) => acc + p.mappingProposals.filter((m) => m.status === 'AMBIGUOUS_NEEDS_CONFIRMATION').length,
        0
      ),
      ambiguousCorrelationsCount: graph.ambiguousCorrelations.length,
      graphSummary: graph.getSummary(),
    },
  };
}
