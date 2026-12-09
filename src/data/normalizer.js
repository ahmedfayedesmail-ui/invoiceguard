// InvoiceGuard Data Normalization Pipeline
// Converts heterogeneous, consent-approved CSV/TSV uploads or wide ERP tables into canonical
// ObjectCentricGraph objects, events, relations, and immutable source row lineage.

import { readDate } from '../loop/ledger.js';
import {
  assertDataConsent,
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
import { correlateObjectCentricGraph, normalizeDocRef, normalizePartyKey } from '../domain/identity-correlation.js';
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

    for (const r of parsed.rows) {
      totalRows++;
      const row = extractMappedRow(r.cells, profile.columns, srcOverrides);
      const rawKey = row.docId || `row_${r.row}`;
      const warnings = [];
      const lineage = createRecordLineage({
        sourceId,
        sourceSha256: profile.artifact.sourceSha256,
        rowNumber: r.row,
        rawKey,
        fieldMappings: srcOverrides,
        warnings,
      });

      try {
        const currency = row.currency ? normalizeCurrency(row.currency) : tenantContext.baseCurrency;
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
            lineage,
          });
        }

        if (row.contractRef) {
          const cid = `CONTRACT:${normalizeDocRef(row.contractRef)}`;
          graph.upsertObject({
            objectId: cid,
            objectType: OBJECT_TYPE.CONTRACT,
            externalRef: row.contractRef,
            attributes: { docId: row.contractRef },
            lineage,
          });
        }

        if (role === DATASET_ROLES.CONTRACTS) {
          const objId = `CONTRACT:${normalizeDocRef(rawKey)}`;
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
          const payDate = safeDate(row.settlementValueDate) || safeDate(row.issueDate) || safeDate(row.postingDate);
          const direction = String(row.direction || 'AR').toUpperCase();

          const payObjId = `PAY:${normalizeDocRef(rawKey)}`;
          graph.upsertObject({
            objectId: payObjId,
            objectType: OBJECT_TYPE.PAYMENT,
            externalRef: rawKey,
            attributes: {
              docId: rawKey,
              direction,
              invoiceRefs: row.invoiceRefs || null,
              counterpartyName: row.counterpartyName || null,
              counterpartyTaxId: row.counterpartyTaxId || null,
              settlementValueDate: safeDate(row.settlementValueDate),
              postingDate: safeDate(row.postingDate),
              paymentEventType: eventTypeRaw || (isReversal ? 'PAYMENT_REVERSAL' : 'PAYMENT'),
              settlementMethod: row.paymentInstrumentRegime || 'BANK_TRANSFER',
            },
            money: grossMinor !== null ? { grossMinor, currency } : null,
            lineage,
          });
          if (payDate) {
            graph.addEvent({
              eventId: `evt:${sourceId}:${r.row}:pay`,
              eventType: isReversal
                ? EVENT_TYPE.PAYMENT_REVERSED.code
                : direction === 'AP'
                  ? EVENT_TYPE.PAYMENT_RELEASED.code
                  : EVENT_TYPE.PAYMENT_RECEIVED.code,
              eventTime: payDate,
              amountMinor: grossMinor,
              currency,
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
        const derivedDueDate =
          safeDate(row.dueDate) || (delDate && termsDays !== null ? addDaysIso(delDate, termsDays) : issueDate && termsDays !== null ? addDaysIso(issueDate, termsDays) : null);
        const blockedDate = safeDate(row.blockedDate);
        const reworkDate = safeDate(row.reworkDate);
        const approvedDate = safeDate(row.approvedDate);
        const paidDate = safeDate(row.settlementValueDate);
        const reworkCount = parseNum(row.reworkCount) ?? 0;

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
            debtorType: row.debtorType || null,
            performanceConfirmed: parseBool(row.performanceConfirmed),
            paymentInstrumentRegime: row.paymentInstrumentRegime || 'BANK_TRANSFER',
            issueDate,
            invoiceReceivedDate: recvDate,
            deliveryDate: delDate,
            acceptanceDate: accDate,
            dueDate: derivedDueDate,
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
          lineage,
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
              lineage,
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
            lineage,
          });
        }
        if (accDate && !isSupplierSide) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:acc`,
            eventType: EVENT_TYPE.CUSTOMER_ACCEPTANCE.code,
            eventTime: accDate,
            objectLinks: baseLinks,
            lineage,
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
            lineage,
          });
        }
        if (recvDate && !isSupplierSide) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:recv`,
            eventType: EVENT_TYPE.INVOICE_RECEIVED_BY_CUSTOMER.code,
            eventTime: recvDate,
            objectLinks: baseLinks,
            lineage,
          });
        }
        if (blockedDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:blocked`,
            eventType: EVENT_TYPE.INVOICE_BLOCKED.code,
            eventTime: blockedDate,
            resourceId: row.approverId || null,
            objectLinks: baseLinks,
            lineage,
          });
        }
        if (reworkDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:rework`,
            eventType: EVENT_TYPE.INVOICE_REWORK_EDITED.code,
            eventTime: reworkDate,
            resourceId: row.approverId || null,
            objectLinks: baseLinks,
            lineage,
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
              lineage,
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
            lineage,
          });
        }
        if (derivedDueDate) {
          graph.addEvent({
            eventId: `evt:${sourceId}:${r.row}:due`,
            eventType: EVENT_TYPE.INVOICE_DUE.code,
            eventTime: derivedDueDate,
            objectLinks: baseLinks,
            lineage,
          });
        }
        if (paidDate && isSupplierSide) {
          // Synthesize linked Payment object if settlement date embedded in wide supplier ledger export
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
              settlementValueDate: paidDate,
            },
            money: amt !== null ? { grossMinor: amt, currency } : null,
            lineage,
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
            lineage,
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
