// InvoiceGuard Financial Truth — Two-Stage Transaction Reconstructor & Economic Cluster Builder
// Stage 1: Deterministic matching across all 10 source categories & 15 node types preserving source provenance.
// Stage 2: Explainable candidate supplier aliases & payment correlations; quarantines ambiguity without guessing.
// Stage 3: Reconstructs connected Economic Transactions + synchronized ObjectCentricGraph for Process V1.

import { EVENT_TYPE, OBJECT_TYPE, ObjectCentricGraph, RELATION_QUALIFIER, TIME_PRECISION } from '../../domain/canonical-model.js';
import { normalizeDocRef, splitMultiRefs } from '../../domain/identity-correlation.js';
import { readDate, readDelimited } from '../../loop/ledger.js';
import { parseTimeMs } from '../../process-intelligence/discovery.js';
import {
  assertDataConsent,
  CONFIDENCE_LEVEL,
  formatMinorWithCurrency,
  normalizeCurrency,
  parseMoneyToMinor,
} from '../../platform/contracts.js';
import {
  addMoneyMinorToMap,
  AMBIGUITY_STATE,
  normalizeIban,
  normalizeTaxIdentifier,
  normalizeVendorStem,
  parseQuantityToMicro,
  RESOLUTION_METHOD,
  similarityBps,
  TRUTH_EDGE_TYPE,
  TRUTH_NODE_TYPE,
  TRUTH_SOURCE_CATEGORY,
} from '../contracts.js';
import { confirmForensicMappings, discoverForensicSchemas } from '../ingestion/schema-discovery-mapper.js';
import { FinancialTruthGraph } from './truth-graph.js';

function parseAllocationsField(raw, defaultCurrency, decimalProfile) {
  if (!raw || !String(raw).trim()) return [];
  const entries = [];
  for (const part of String(raw).split(';').map((s) => s.trim()).filter(Boolean)) {
    const colon = part.indexOf(':');
    if (colon <= 0) return { error: `Malformed allocation entry "${part}"; expected "INV_REF:AMOUNT"` };
    const invoiceRef = normalizeDocRef(part.slice(0, colon));
    const amtRaw = part.slice(colon + 1).trim();
    try {
      const amountMinor = parseMoneyToMinor(amtRaw, defaultCurrency, decimalProfile);
      entries.push({ invoiceRef, amountMinor, currency: defaultCurrency });
    } catch (err) {
      return { error: err.message };
    }
  }
  return entries;
}

function parseBoolStrict(raw) {
  if (raw === true || raw === false) return raw;
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'true' || s === 'yes' || s === '1' || s === 'si' || s === 'sí') return true;
  if (s === 'false' || s === 'no' || s === '0') return false;
  return null;
}

function safeMoney(raw, currency, decimalProfile, rejectedOut, ctx) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  try {
    return parseMoneyToMinor(raw, currency, decimalProfile);
  } catch (err) {
    rejectedOut.push({ ...ctx, field: 'money', rawValue: raw, reason: err.message });
    return NaN;
  }
}

function safeQty(raw, decimalProfile, rejectedOut, ctx) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  try {
    return parseQuantityToMicro(raw, decimalProfile);
  } catch (err) {
    rejectedOut.push({ ...ctx, field: 'quantity', rawValue: raw, reason: err.message });
    return NaN;
  }
}

function serializeMoneyBucketMap(map) {
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([currency, minor]) => ({
      currency,
      amountMinor: minor.toString(),
      formatted: formatMinorWithCurrency(minor, currency),
    }));
}

export function reconstructFinancialTruthGraph({
  sources = [],
  mappingSession = null,
  tenantContext,
  clientWorkspaceId = null,
  autoConfirmUnmapped = false,
} = {}) {
  assertDataConsent(tenantContext);

  let effectiveSession = mappingSession;
  if (!effectiveSession || !effectiveSession.isConfirmed) {
    const discovered = discoverForensicSchemas({ sources, tenantContext });
    if (!autoConfirmUnmapped) {
      effectiveSession = confirmForensicMappings({
        discoverySession: discovered,
        confirmedBy: tenantContext.actor || 'local_analyst',
      });
    } else {
      effectiveSession = confirmForensicMappings({
        discoverySession: discovered,
        confirmedBy: 'programmatic_pipeline',
      });
    }
  }

  const graph = new FinancialTruthGraph({
    tenantId: tenantContext.tenantId,
    legalEntityId: tenantContext.legalEntityId,
    clientWorkspaceId: clientWorkspaceId || tenantContext.tenantId,
    mappingVersion: effectiveSession.mappingVersion,
    mappingConfirmed: effectiveSession.isConfirmed,
  });
  graph.coverageMatrix = effectiveSession.coverageMatrix;

  // Canonical Legal Entity root node
  const legalEntityId = tenantContext.legalEntityId || tenantContext.tenantId;
  const legalEntityNodeId = `ENTITY:${legalEntityId}`;
  graph.addNode({
    nodeId: legalEntityNodeId,
    nodeType: TRUTH_NODE_TYPE.LEGAL_ENTITY,
    externalRef: legalEntityId,
    attributes: {
      tenantId: tenantContext.tenantId,
      legalEntityId,
      jurisdiction: tenantContext.jurisdiction,
      baseCurrency: tenantContext.baseCurrency,
    },
  });

  // Synchronized ObjectCentricGraph for unified Process Intelligence V1 integration
  const ocGraph = new ObjectCentricGraph({ tenantId: tenantContext.tenantId });
  const sourceById = new Map(sources.map((s, idx) => [String(s.sourceId || `fsrc_${idx + 1}`), s]));
  const importedAt = effectiveSession.confirmedAt || new Date().toISOString();

  // Helper to resolve or create a Supplier node cleanly
  const supplierById = new Map();
  const supplierByTax = new Map();
  const supplierByStem = new Map();
  const supplierByIban = new Map();
  const ocArtifacts = [];

  const indexSupplier = (nodeId, attrs) => {
    if (attrs.supplierId) supplierById.set(normalizeDocRef(attrs.supplierId), nodeId);
    if (attrs.taxIdNormalized) supplierByTax.set(attrs.taxIdNormalized, nodeId);
    if (attrs.vendorStem) {
      if (!supplierByStem.has(attrs.vendorStem)) supplierByStem.set(attrs.vendorStem, []);
      const list = supplierByStem.get(attrs.vendorStem);
      if (!list.includes(nodeId)) list.push(nodeId);
    }
    for (const ib of [attrs.ibanNormalized, attrs.previousIbanNormalized].filter(Boolean)) {
      if (!supplierByIban.has(ib)) supplierByIban.set(ib, []);
      const list = supplierByIban.get(ib);
      if (!list.includes(nodeId)) list.push(nodeId);
    }
  };

  const resolveOrCreateSupplier = ({ supplierId, supplierName, taxId, iban, provenance, rawRowAttrs = {} }) => {
    const cleanTax = normalizeTaxIdentifier(taxId);
    const normSid = normalizeDocRef(supplierId);
    const normIban = normalizeIban(iban);
    const stem = normalizeVendorStem(supplierName);

    let canonicalSupplierNodeId =
      (cleanTax && supplierByTax.get(cleanTax)) ||
      (normSid && supplierById.get(normSid)) ||
      null;

    if (!canonicalSupplierNodeId && normIban && (supplierByIban.get(normIban)?.length === 1)) {
      canonicalSupplierNodeId = supplierByIban.get(normIban)[0];
    }

    if (!canonicalSupplierNodeId) {
      const baseKey = cleanTax || normSid || (stem ? stem.replace(/\s+/g, '_') : `ANON_SUP_${provenance.rowNumber}`);
      canonicalSupplierNodeId = `SUP:${baseKey}`;
    }

    const existing = graph.getNode(canonicalSupplierNodeId);
    const node = graph.addNode({
      nodeId: canonicalSupplierNodeId,
      nodeType: TRUTH_NODE_TYPE.SUPPLIER,
      externalRef: supplierId || existing?.externalRef || cleanTax || supplierName || canonicalSupplierNodeId,
      attributes: {
        supplierId: existing?.attributes?.supplierId || supplierId || null,
        supplierName: existing?.attributes?.supplierName || supplierName || null,
        legalName: rawRowAttrs.legalName || existing?.attributes?.legalName || supplierName || null,
        taxId: cleanTax || existing?.attributes?.taxId || null,
        taxIdNormalized: cleanTax || existing?.attributes?.taxIdNormalized || null,
        vendorStem: existing?.attributes?.vendorStem || stem || null,
        ibanNormalized: rawRowAttrs.masterIban ? normalizeIban(rawRowAttrs.masterIban) : existing?.attributes?.ibanNormalized || normIban || null,
        previousIbanNormalized: normalizeIban(rawRowAttrs.previousIban) || existing?.attributes?.previousIbanNormalized || null,
        bankChangeDate: rawRowAttrs.bankChangeDate || existing?.attributes?.bankChangeDate || null,
        bankChangeVerified: rawRowAttrs.bankChangeVerified ?? existing?.attributes?.bankChangeVerified ?? null,
        bankChangeVerificationRef: rawRowAttrs.bankChangeVerificationRef || existing?.attributes?.bankChangeVerificationRef || null,
        paymentTermsDays: rawRowAttrs.paymentTermsDays ?? existing?.attributes?.paymentTermsDays ?? null,
      },
      provenance,
    });
    indexSupplier(canonicalSupplierNodeId, node.attributes);

    // Record explicit Supplier Alias node whenever vendor code, trade name, or beneficiary IBAN differs from canonical
    const aliasCode = rawRowAttrs.supplierAlias || (normSid && existing?.attributes?.supplierId && normalizeDocRef(existing.attributes.supplierId) !== normSid ? supplierId : null);
    if (aliasCode || (supplierName && existing?.attributes?.supplierName && normalizeVendorStem(existing.attributes.supplierName) !== stem && stem)) {
      const aliasRef = aliasCode || supplierName;
      const aliasNodeId = `ALIAS:${canonicalSupplierNodeId}:${normalizeDocRef(aliasRef)}`;
      graph.addNode({
        nodeId: aliasNodeId,
        nodeType: TRUTH_NODE_TYPE.SUPPLIER_ALIAS,
        externalRef: aliasRef,
        attributes: {
          canonicalSupplierNodeId,
          aliasName: supplierName || aliasRef,
          aliasCode: supplierId || null,
          taxId: cleanTax,
          ibanNormalized: normIban,
        },
        provenance,
      });
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.HAS_ALIAS,
        sourceNodeId: canonicalSupplierNodeId,
        targetNodeId: aliasNodeId,
        resolutionMethod: cleanTax ? RESOLUTION_METHOD.TAX_ID_EXACT : RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: cleanTax
          ? `Alias shares exact normalized Tax ID ${cleanTax}`
          : `Alias linked under supplier ID ${supplierId}`,
      });
    }

    ocGraph.upsertObject({
      objectId: canonicalSupplierNodeId,
      objectType: OBJECT_TYPE.SUPPLIER,
      externalRef: node.externalRef,
      attributes: {
        name: node.attributes.supplierName,
        taxId: node.attributes.taxIdNormalized,
        counterpartyName: node.attributes.supplierName,
      },
    });

    return canonicalSupplierNodeId;
  };

  // Document node lookup indices built across ingestion
  const poByRef = new Map();
  const poLineByKey = new Map();
  const receiptByRef = new Map();
  const invoiceByRef = new Map();
  const creditByRef = new Map();
  const contractByRef = new Map();
  const paymentInstrByRef = new Map();
  const paymentTxByRef = new Map();

  // Deferred cross-file relationships linked cleanly in Stage 1 & 2 after all files parsed
  const deferredReceiptLinks = [];
  const deferredInvoiceLinks = [];
  const deferredInvoiceLineLinks = [];
  const deferredCreditLinks = [];
  const deferredApprovalLinks = [];
  const deferredLedgerLinks = [];
  const deferredPaymentLinks = [];
  const deferredBankStmtLinks = [];

  for (const sMeta of effectiveSession.sources) {
    const rawSource = sourceById.get(sMeta.sourceId);
    if (!rawSource || !sMeta.parseOk) continue;
    graph.registerArtifact(sMeta.artifact);
    ocArtifacts.push(sMeta.artifact);

    const parsed = readDelimited(rawSource.rawText, sMeta.delimiter);
    if (!parsed.ok) continue;

    const category = sMeta.confirmedCategory;
    const dateOrder = sMeta.dateOrder || 'ISO';
    const decimalProfile = sMeta.decimalProfile || 'STRICT_ISO_DOT';
    const colIndexByHeader = new Map();
    parsed.head.forEach((h, i) => colIndexByHeader.set(h, i));

    for (const row of parsed.rows) {
      const fieldRefs = {};
      const mapped = {};
      for (const [sourceHeader, canonicalField] of Object.entries(sMeta.confirmedColumns || {})) {
        const cIdx = colIndexByHeader.get(sourceHeader);
        if (cIdx === undefined) continue;
        const rawVal = row.cells[cIdx];
        if (rawVal !== undefined && String(rawVal).trim() !== '') {
          mapped[canonicalField] = String(rawVal).trim();
          fieldRefs[canonicalField] = { sourceColumn: sourceHeader, rawValue: String(rawVal).trim() };
        }
      }

      const rowCtx = { sourceFileId: sMeta.sourceId, sourceFilename: sMeta.filename, rowNumber: row.row };
      const currencyRaw = mapped.currency || tenantContext.baseCurrency || 'EUR';
      let currency = 'EUR';
      try {
        currency = normalizeCurrency(currencyRaw);
      } catch (err) {
        graph.rejectedRecords.push({ ...rowCtx, field: 'currency', rawValue: currencyRaw, reason: err.message });
        continue;
      }

      const resolveDate = (val, fieldName) => {
        if (!val) return null;
        const d = readDate(val, dateOrder);
        if (!d) {
          // Check ISO timestamp with time suffix
          const tMs = parseTimeMs(val);
          if (tMs !== null) return String(val).trim();
          graph.rejectedRecords.push({ ...rowCtx, field: fieldName, rawValue: val, reason: `Unreadable date "${val}" under ${dateOrder}` });
          return undefined;
        }
        return d;
      };

      const prov = {
        sourceFileId: sMeta.sourceId,
        sourceFilename: sMeta.filename,
        sourceSha256: sMeta.artifact.sourceSha256,
        rowNumber: row.row,
        rawKey: mapped.invoiceId || mapped.poId || mapped.receiptId || mapped.creditNoteId || mapped.approvalId || mapped.paymentTxId || mapped.statementLineId || mapped.ledgerEntryId || mapped.supplierId || `row:${row.row}`,
        fieldMappings: sMeta.confirmedColumns,
        fieldReferences: fieldRefs,
        importedAt,
        mappingVersion: effectiveSession.mappingVersion,
        mappingConfirmed: effectiveSession.isConfirmed,
      };

      if (category === TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER) {
        const masterIban = mapped.iban || null;
        const prevIban = mapped.previousIban || null;
        const bankChangeDate = resolveDate(mapped.bankChangeDate, 'bankChangeDate');
        if (bankChangeDate === undefined) continue;
        const supNodeId = resolveOrCreateSupplier({
          supplierId: mapped.supplierId,
          supplierName: mapped.supplierName || mapped.legalName,
          taxId: mapped.supplierTaxId,
          iban: masterIban,
          provenance: prov,
          rawRowAttrs: {
            legalName: mapped.legalName,
            supplierAlias: mapped.supplierAlias,
            masterIban,
            previousIban: prevIban,
            bankChangeDate,
            bankChangeVerified: parseBoolStrict(mapped.bankChangeVerified),
            bankChangeVerificationRef: mapped.bankChangeVerificationRef || null,
            paymentTermsDays: mapped.paymentTermsDays ? Number(mapped.paymentTermsDays) : null,
          },
        });
        if (mapped.contractId) {
          const contractNodeId = `CTR:${normalizeDocRef(mapped.contractId)}`;
          const ceil = safeMoney(mapped.contractCeilingAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
          if (Number.isNaN(ceil)) continue;
          graph.addNode({
            nodeId: contractNodeId,
            nodeType: TRUTH_NODE_TYPE.CONTRACT,
            externalRef: mapped.contractId,
            attributes: { contractId: mapped.contractId, supplierNodeId: supNodeId },
            money: ceil !== null ? { currency, grossMinor: ceil } : null,
            provenance: prov,
          });
          contractByRef.set(normalizeDocRef(mapped.contractId), contractNodeId);
          graph.addEdge({
            edgeType: TRUTH_EDGE_TYPE.OPERATES_UNDER_CONTRACT,
            sourceNodeId: contractNodeId,
            targetNodeId: supNodeId,
            resolutionMethod: RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
            matchingEvidence: `Contract ${mapped.contractId} on supplier master row ${row.row}`,
          });
        }
      } else if (category === TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS) {
        const poRef = normalizeDocRef(mapped.poId || mapped.docRef);
        if (!poRef) continue;
        const issueDate = resolveDate(mapped.issueDate, 'issueDate');
        if (issueDate === undefined) continue;

        const poTotal = safeMoney(mapped.poTotalAmount ?? mapped.grossAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const unitPrice = safeMoney(mapped.unitPrice, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const qtyOrderedMicro = safeQty(mapped.qtyOrdered, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(poTotal) || Number.isNaN(unitPrice) || Number.isNaN(qtyOrderedMicro)) continue;

        const supNodeId = resolveOrCreateSupplier({
          supplierId: mapped.supplierId,
          supplierName: mapped.supplierName,
          taxId: mapped.supplierTaxId,
          iban: mapped.iban,
          provenance: prov,
        });

        const poNodeId = `PO:${poRef}`;
        graph.addNode({
          nodeId: poNodeId,
          nodeType: TRUTH_NODE_TYPE.PURCHASE_ORDER,
          externalRef: mapped.poId || mapped.docRef,
          attributes: {
            poId: mapped.poId || mapped.docRef,
            supplierNodeId: supNodeId,
            contractRef: mapped.contractId || null,
            issueDate,
            requesterId: mapped.requesterId || null,
            requiresReceipt: parseBoolStrict(mapped.requiresReceipt) ?? true,
          },
          money: poTotal !== null ? { currency, grossMinor: poTotal } : null,
          provenance: prov,
        });
        poByRef.set(poRef, poNodeId);
        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.ISSUED_TO_SUPPLIER,
          sourceNodeId: poNodeId,
          targetNodeId: supNodeId,
          resolutionMethod: RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
          matchingEvidence: `PO ${poRef} issued to supplier ${supNodeId}`,
        });

        ocGraph.upsertObject({
          objectId: poNodeId,
          objectType: OBJECT_TYPE.PURCHASE_ORDER,
          externalRef: mapped.poId || mapped.docRef,
          money: poTotal !== null ? { currency, grossMinor: poTotal } : null,
          attributes: {
            counterpartyId: supNodeId,
            counterpartyName: mapped.supplierName,
            requiresGoodsReceipt: parseBoolStrict(mapped.requiresReceipt) ?? true,
          },
          lineage: prov.lineage,
        });
        if (issueDate) {
          ocGraph.addEvent({
            eventId: `EVT:${poNodeId}:CREATED:${row.row}`,
            eventType: EVENT_TYPE.PO_CREATED.code,
            eventTime: issueDate,
            timePrecision: issueDate.length > 10 ? TIME_PRECISION.EXACT_TIMESTAMP : TIME_PRECISION.DATE_ONLY_UTC,
            objectLinks: [{ objectId: poNodeId, qualifier: 'PRIMARY_OBJECT' }],
            lineage: prov.lineage,
          });
        }

        if (mapped.poLineNumber || mapped.itemCode || qtyOrderedMicro !== null || unitPrice !== null) {
          const lineNo = mapped.poLineNumber || mapped.itemCode || '1';
          const poLineId = `POLINE:${poRef}:${normalizeDocRef(lineNo)}`;
          graph.addNode({
            nodeId: poLineId,
            nodeType: TRUTH_NODE_TYPE.PURCHASE_ORDER_LINE,
            externalRef: `${mapped.poId || mapped.docRef}#${lineNo}`,
            attributes: {
              poNodeId,
              poRef,
              lineNumber: String(lineNo),
              itemCode: mapped.itemCode || null,
              itemDescription: mapped.itemDescription || null,
            },
            money: unitPrice !== null ? { currency, unitPriceMinor: unitPrice, grossMinor: poTotal } : null,
            quantities: qtyOrderedMicro !== null ? { qtyOrderedMicro } : null,
            provenance: prov,
          });
          poLineByKey.set(`${poRef}::${normalizeDocRef(lineNo)}`, poLineId);
          if (mapped.itemCode) poLineByKey.set(`${poRef}::${normalizeDocRef(mapped.itemCode)}`, poLineId);
          graph.addEdge({
            edgeType: TRUTH_EDGE_TYPE.HAS_PO_LINE,
            sourceNodeId: poNodeId,
            targetNodeId: poLineId,
            resolutionMethod: RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
            matchingEvidence: `Line ${lineNo} belongs to PO ${poRef}`,
          });
        }
      } else if (category === TRUTH_SOURCE_CATEGORY.RECEIPTS) {
        const recRef = normalizeDocRef(mapped.receiptId || mapped.docRef);
        if (!recRef) continue;
        const receiptDate = resolveDate(mapped.receiptDate || mapped.issueDate, 'receiptDate');
        if (receiptDate === undefined) continue;
        const qtyReceivedMicro = safeQty(mapped.qtyReceived, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(qtyReceivedMicro)) continue;
        const supNodeId = resolveOrCreateSupplier({
          supplierId: mapped.supplierId,
          supplierName: mapped.supplierName,
          taxId: mapped.supplierTaxId,
          provenance: prov,
        });

        const recNodeId = `GRN:${recRef}:${row.row}`;
        graph.addNode({
          nodeId: recNodeId,
          nodeType: TRUTH_NODE_TYPE.RECEIPT,
          externalRef: mapped.receiptId || mapped.docRef,
          attributes: {
            receiptId: mapped.receiptId || mapped.docRef,
            poRef: mapped.poId || mapped.docRef || null,
            poLineNumber: mapped.poLineNumber || null,
            itemCode: mapped.itemCode || null,
            receiptDate,
            supplierNodeId: supNodeId,
          },
          quantities: qtyReceivedMicro !== null ? { qtyReceivedMicro } : null,
          provenance: prov,
        });
        receiptByRef.set(recRef, recNodeId);
        deferredReceiptLinks.push({ recNodeId, poRef: normalizeDocRef(mapped.poId), lineNo: normalizeDocRef(mapped.poLineNumber || mapped.itemCode), receiptDate, prov });

        ocGraph.upsertObject({
          objectId: `GRN:${recRef}`,
          objectType: OBJECT_TYPE.GOODS_RECEIPT,
          externalRef: mapped.receiptId || mapped.docRef,
          attributes: { orderRef: mapped.poId || null, counterpartyName: mapped.supplierName },
          lineage: prov.lineage,
        });
        if (receiptDate) {
          ocGraph.addEvent({
            eventId: `EVT:${recNodeId}`,
            eventType: EVENT_TYPE.GOODS_RECEIVED.code,
            eventTime: receiptDate,
            timePrecision: receiptDate.length > 10 ? TIME_PRECISION.EXACT_TIMESTAMP : TIME_PRECISION.DATE_ONLY_UTC,
            objectLinks: [{ objectId: `GRN:${recRef}`, qualifier: 'PRIMARY_OBJECT' }],
            lineage: prov.lineage,
          });
        }
      } else if (category === TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES) {
        const invRawId = mapped.invoiceId || mapped.docRef;
        const invNorm = normalizeDocRef(invRawId);
        if (!invNorm) continue;
        const issueDate = resolveDate(mapped.issueDate, 'issueDate');
        const receivedDate = resolveDate(mapped.receivedDate, 'receivedDate');
        const dueDate = resolveDate(mapped.dueDate, 'dueDate');
        if (issueDate === undefined || receivedDate === undefined || dueDate === undefined) continue;

        const gross = safeMoney(mapped.grossAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const net = safeMoney(mapped.netAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const tax = safeMoney(mapped.taxAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const unitPrice = safeMoney(mapped.billedUnitPrice ?? mapped.unitPrice, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const surcharge = safeMoney(mapped.surchargeAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const qtyInvMicro = safeQty(mapped.qtyInvoiced, decimalProfile, graph.rejectedRecords, rowCtx);
        if ([gross, net, tax, unitPrice, surcharge, qtyInvMicro].some(Number.isNaN)) continue;

        const supNodeId = resolveOrCreateSupplier({
          supplierId: mapped.supplierId,
          supplierName: mapped.supplierName,
          taxId: mapped.supplierTaxId,
          iban: mapped.beneficiaryIban || mapped.iban,
          provenance: prov,
        });

        // Distinguish distinct invoice submissions on same reference across different suppliers or distinct rows
        const baseNodeId = `INV:${supNodeId}:${invNorm}`;
        const existingInv = graph.getNode(baseNodeId);
        const isLineExtension = Boolean(existingInv && mapped.invoiceLineNumber && existingInv.provenanceRecords[0]?.sourceFileId === sMeta.sourceId);
        const isDuplicateSubmission = Boolean(existingInv && !isLineExtension);
        const invNodeId = isDuplicateSubmission ? `${baseNodeId}#ROW${row.row}` : baseNodeId;

        graph.addNode({
          nodeId: invNodeId,
          nodeType: TRUTH_NODE_TYPE.INVOICE,
          externalRef: invRawId,
          attributes: {
            invoiceId: invRawId,
            normalizedDocRef: invNorm,
            supplierNodeId: supNodeId,
            supplierName: mapped.supplierName || graph.getNode(supNodeId)?.attributes?.supplierName || null,
            taxId: normalizeTaxIdentifier(mapped.supplierTaxId),
            beneficiaryIbanNormalized: normalizeIban(mapped.beneficiaryIban || mapped.iban),
            poRef: mapped.poId || null,
            receiptRef: mapped.receiptId || null,
            contractRef: mapped.contractId || null,
            issueDate,
            receivedDate,
            dueDate,
            requesterId: mapped.requesterId || null,
            approverId: mapped.approverId || null,
            paymentStatus: mapped.paymentStatus || null,
          },
          money: { currency, grossMinor: gross ?? net ?? 0n, netMinor: net, taxMinor: tax },
          provenance: prov,
        });
        if (!invoiceByRef.has(invNorm)) invoiceByRef.set(invNorm, []);
        invoiceByRef.get(invNorm).push(invNodeId);

        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.BILLS_SUPPLIER,
          sourceNodeId: invNodeId,
          targetNodeId: supNodeId,
          resolutionMethod: RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
          matchingEvidence: `Supplier invoice ${invRawId} linked to ${supNodeId}`,
        });

        deferredInvoiceLinks.push({
          invNodeId,
          poRef: normalizeDocRef(mapped.poId),
          receiptRef: normalizeDocRef(mapped.receiptId),
          contractRef: normalizeDocRef(mapped.contractId),
        });

        if (mapped.invoiceLineNumber || qtyInvMicro !== null || unitPrice !== null || surcharge !== null || mapped.chargeType) {
          const lineNo = mapped.invoiceLineNumber || `${row.row}`;
          const lineNodeId = `INVLINE:${invNodeId}:${lineNo}`;
          const lineAmount = gross ?? net ?? surcharge ?? 0n;
          graph.addNode({
            nodeId: lineNodeId,
            nodeType: TRUTH_NODE_TYPE.INVOICE_LINE,
            externalRef: `${invRawId}#${lineNo}`,
            attributes: {
              invoiceNodeId: invNodeId,
              lineNumber: String(lineNo),
              poRef: normalizeDocRef(mapped.poId),
              poLineNumber: normalizeDocRef(mapped.poLineNumber || mapped.itemCode),
              itemCode: mapped.itemCode || null,
              itemDescription: mapped.itemDescription || null,
              chargeType: mapped.chargeType || null,
            },
            money: {
              currency,
              grossMinor: lineAmount,
              unitPriceMinor: unitPrice,
            },
            quantities: qtyInvMicro !== null ? { qtyInvoicedMicro: qtyInvMicro } : null,
            provenance: prov,
          });
          graph.addEdge({
            edgeType: TRUTH_EDGE_TYPE.HAS_INVOICE_LINE,
            sourceNodeId: invNodeId,
            targetNodeId: lineNodeId,
            resolutionMethod: RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
            matchingEvidence: `Line ${lineNo} on invoice ${invRawId}`,
          });
          deferredInvoiceLineLinks.push({
            lineNodeId,
            invNodeId,
            poRef: normalizeDocRef(mapped.poId),
            poLineNumber: normalizeDocRef(mapped.poLineNumber || mapped.itemCode),
          });
        }

        ocGraph.upsertObject({
          objectId: invNodeId,
          objectType: OBJECT_TYPE.SUPPLIER_INVOICE,
          externalRef: invRawId,
          money: { currency, grossMinor: gross ?? net ?? 0n, netMinor: net },
          attributes: {
            counterpartyId: supNodeId,
            counterpartyName: mapped.supplierName,
            orderRef: mapped.poId || null,
            deliveryRef: mapped.receiptId || null,
            dueDate,
          },
          lineage: prov.lineage,
        });
        const evtTime = receivedDate || issueDate;
        if (evtTime) {
          ocGraph.addEvent({
            eventId: `EVT:${invNodeId}:RECV`,
            eventType: EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code,
            eventTime: evtTime,
            timePrecision: evtTime.length > 10 ? TIME_PRECISION.EXACT_TIMESTAMP : TIME_PRECISION.DATE_ONLY_UTC,
            objectLinks: [{ objectId: invNodeId, qualifier: 'PRIMARY_OBJECT' }],
            lineage: prov.lineage,
          });
        }
      } else if (category === TRUTH_SOURCE_CATEGORY.CREDIT_NOTES) {
        const cnRef = normalizeDocRef(mapped.creditNoteId || mapped.docRef);
        if (!cnRef) continue;
        const issueDate = resolveDate(mapped.issueDate, 'issueDate');
        if (issueDate === undefined) continue;
        const gross = safeMoney(mapped.grossAmount ?? mapped.netAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(gross)) continue;
        const absMinor = gross !== null ? (gross < 0n ? -gross : gross) : 0n;
        const supNodeId = resolveOrCreateSupplier({
          supplierId: mapped.supplierId,
          supplierName: mapped.supplierName,
          taxId: mapped.supplierTaxId,
          provenance: prov,
        });
        const cnNodeId = `CN:${supNodeId}:${cnRef}`;
        graph.addNode({
          nodeId: cnNodeId,
          nodeType: TRUTH_NODE_TYPE.CREDIT_NOTE,
          externalRef: mapped.creditNoteId || mapped.docRef,
          attributes: {
            creditNoteId: mapped.creditNoteId || mapped.docRef,
            supplierNodeId: supNodeId,
            originalInvoiceRef: mapped.originalInvoiceRef || null,
            issueDate,
          },
          money: { currency, grossMinor: absMinor },
          provenance: prov,
        });
        creditByRef.set(cnRef, cnNodeId);
        deferredCreditLinks.push({
          cnNodeId,
          supNodeId,
          originalInvoiceRef: normalizeDocRef(mapped.originalInvoiceRef),
          currency,
          amountMinor: absMinor,
        });
      } else if (category === TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS) {
        const appId = normalizeDocRef(mapped.approvalId || `APP-${row.row}`);
        const approvedAt = resolveDate(mapped.approvedAt || mapped.issueDate, 'approvedAt');
        if (approvedAt === undefined) continue;
        const policyLimit = safeMoney(mapped.policyLimitAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(policyLimit)) continue;

        const appNodeId = `APP:${appId}:${row.row}`;
        graph.addNode({
          nodeId: appNodeId,
          nodeType: TRUTH_NODE_TYPE.APPROVAL,
          externalRef: mapped.approvalId || `APP-${row.row}`,
          attributes: {
            approvalId: mapped.approvalId || `APP-${row.row}`,
            targetDocRef: normalizeDocRef(mapped.targetDocRef || mapped.invoiceId || mapped.poId),
            targetDocType: String(mapped.targetDocType || '').toUpperCase() || null,
            approverId: mapped.approverId || null,
            approverName: mapped.approverName || null,
            approverRole: mapped.approverRole || null,
            requesterId: mapped.requesterId || null,
            approvalLevel: mapped.approvalLevel || null,
            approvalStatus: String(mapped.approvalStatus || 'APPROVED').toUpperCase(),
            approvedAt,
          },
          money: policyLimit !== null ? { currency, grossMinor: policyLimit } : null,
          provenance: prov,
        });
        deferredApprovalLinks.push({
          appNodeId,
          targetDocRef: normalizeDocRef(mapped.targetDocRef || mapped.invoiceId || mapped.poId),
          approvedAt,
          prov,
        });
      } else if (category === TRUTH_SOURCE_CATEGORY.AP_LEDGER || category === TRUTH_SOURCE_CATEGORY.GL_POSTINGS) {
        const entryId = normalizeDocRef(mapped.ledgerEntryId || mapped.voucherRef || `LED-${row.row}`);
        const postingDate = resolveDate(mapped.postingDate || mapped.issueDate, 'postingDate');
        if (postingDate === undefined) continue;
        const gross = safeMoney(mapped.grossAmount ?? mapped.debitAmount ?? mapped.creditAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        const openBal = safeMoney(mapped.openBalanceAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(gross) || Number.isNaN(openBal)) continue;
        const supNodeId = mapped.supplierId || mapped.supplierName || mapped.supplierTaxId
          ? resolveOrCreateSupplier({ supplierId: mapped.supplierId, supplierName: mapped.supplierName, taxId: mapped.supplierTaxId, provenance: prov })
          : null;
        const ledNodeId = `LED:${category}:${entryId}:${row.row}`;
        graph.addNode({
          nodeId: ledNodeId,
          nodeType: TRUTH_NODE_TYPE.LEDGER_ENTRY,
          externalRef: mapped.ledgerEntryId || mapped.voucherRef || `LED-${row.row}`,
          attributes: {
            ledgerCategory: category,
            voucherRef: mapped.voucherRef || null,
            invoiceRef: normalizeDocRef(mapped.invoiceId || mapped.docRef),
            glAccount: mapped.glAccount || null,
            costCenter: mapped.costCenter || null,
            clearingRef: mapped.clearingRef || null,
            postingDate,
            supplierNodeId: supNodeId,
          },
          money: { currency, grossMinor: gross ?? openBal ?? 0n, openMinor: openBal },
          provenance: prov,
        });
        deferredLedgerLinks.push({
          ledNodeId,
          category,
          invoiceRef: normalizeDocRef(mapped.invoiceId || mapped.docRef),
          supNodeId,
          currency,
          amountMinor: gross ?? openBal ?? 0n,
        });
      } else if (category === TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS) {
        const txRef = normalizeDocRef(mapped.paymentTxId || mapped.paymentInstructionId || mapped.docRef || `PAY-${row.row}`);
        const valueDate = resolveDate(mapped.valueDate, 'valueDate');
        const settlementDate = resolveDate(mapped.settlementDate, 'settlementDate');
        const scheduledDate = resolveDate(mapped.scheduledDate, 'scheduledDate');
        const postingDate = resolveDate(mapped.postingDate, 'postingDate');
        if ([valueDate, settlementDate, scheduledDate, postingDate].includes(undefined)) continue;

        const gross = safeMoney(mapped.grossAmount ?? mapped.allocatedAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(gross)) continue;
        const allocs = parseAllocationsField(mapped.allocationsSpec, currency, decimalProfile);
        if (allocs && !Array.isArray(allocs) && allocs.error) {
          graph.rejectedRecords.push({ ...rowCtx, field: 'allocationsSpec', rawValue: mapped.allocationsSpec, reason: allocs.error });
          continue;
        }
        const supNodeId = mapped.supplierId || mapped.supplierName || mapped.supplierTaxId || mapped.beneficiaryIban || mapped.iban
          ? resolveOrCreateSupplier({
              supplierId: mapped.supplierId,
              supplierName: mapped.supplierName,
              taxId: mapped.supplierTaxId,
              iban: mapped.beneficiaryIban || mapped.iban,
              provenance: prov,
            })
          : null;

        const instrId = mapped.paymentInstructionId ? `PINSTR:${normalizeDocRef(mapped.paymentInstructionId)}` : `PINSTR:${txRef}`;
        graph.addNode({
          nodeId: instrId,
          nodeType: TRUTH_NODE_TYPE.PAYMENT_INSTRUCTION,
          externalRef: mapped.paymentInstructionId || mapped.paymentTxId || `INSTR-${row.row}`,
          attributes: {
            paymentRunId: mapped.paymentRunId || null,
            paymentMethod: mapped.paymentMethod || null,
            paymentStatus: mapped.paymentStatus || null,
            scheduledDate,
            beneficiaryIbanNormalized: normalizeIban(mapped.beneficiaryIban || mapped.iban),
            supplierNodeId: supNodeId,
            endToEndId: mapped.endToEndId || null,
          },
          money: { currency, grossMinor: gross ?? 0n },
          provenance: prov,
        });
        paymentInstrByRef.set(normalizeDocRef(mapped.paymentInstructionId || txRef), instrId);

        const txNodeId = `PTX:${txRef}:${row.row}`;
        const payStatusUpper = String(mapped.paymentStatus || '').toUpperCase();
        const isExecuted = payStatusUpper !== 'SCHEDULED' && payStatusUpper !== 'PENDING' && payStatusUpper !== 'PROPOSED';
        if (isExecuted) {
          graph.addNode({
            nodeId: txNodeId,
            nodeType: TRUTH_NODE_TYPE.PAYMENT_TRANSACTION,
            externalRef: mapped.paymentTxId || mapped.paymentInstructionId || `PTX-${row.row}`,
            attributes: {
              paymentRunId: mapped.paymentRunId || null,
              paymentMethod: mapped.paymentMethod || null,
              paymentStatus: payStatusUpper || 'EXECUTED',
              valueDate,
              settlementDate,
              postingDate,
              effectivePayDate: valueDate || settlementDate || scheduledDate || postingDate || null,
              beneficiaryIbanNormalized: normalizeIban(mapped.beneficiaryIban || mapped.iban),
              remittanceText: mapped.remittanceText || null,
              endToEndId: mapped.endToEndId || null,
              supplierNodeId: supNodeId,
            },
            money: { currency, grossMinor: gross ?? 0n },
            provenance: prov,
          });
          paymentTxByRef.set(txRef, txNodeId);
          if (mapped.endToEndId) paymentTxByRef.set(normalizeDocRef(mapped.endToEndId), txNodeId);
          graph.addEdge({
            edgeType: TRUTH_EDGE_TYPE.EXECUTES_INSTRUCTION,
            sourceNodeId: txNodeId,
            targetNodeId: instrId,
            resolutionMethod: RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
            confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
            ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
            matchingEvidence: `Payment tx ${txRef} executes instruction ${instrId}`,
          });
        }

        deferredPaymentLinks.push({
          instrId,
          txNodeId: isExecuted ? txNodeId : null,
          supNodeId,
          currency,
          grossMinor: gross ?? 0n,
          invoiceRefs: splitMultiRefs(mapped.invoiceRefs || mapped.invoiceId || mapped.docRef),
          allocations: Array.isArray(allocs) ? allocs : [],
          effectiveDate: valueDate || settlementDate || scheduledDate || postingDate || null,
          prov,
        });
      } else if (category === TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS) {
        const stmtLineRef = normalizeDocRef(mapped.statementLineId || mapped.paymentTxId || `BSTMT-${row.row}`);
        const valueDate = resolveDate(mapped.valueDate || mapped.settlementDate || mapped.postingDate, 'valueDate');
        if (valueDate === undefined) continue;
        const gross = safeMoney(mapped.grossAmount ?? mapped.debitAmount, currency, decimalProfile, graph.rejectedRecords, rowCtx);
        if (Number.isNaN(gross)) continue;
        const absMinor = gross !== null ? (gross < 0n ? -gross : gross) : 0n;
        const bankNodeId = `BSTMT:${stmtLineRef}:${row.row}`;
        graph.addNode({
          nodeId: bankNodeId,
          nodeType: TRUTH_NODE_TYPE.BANK_STATEMENT_TRANSACTION,
          externalRef: mapped.statementLineId || `BSTMT-${row.row}`,
          attributes: {
            statementId: mapped.statementId || null,
            companyBankAccountIbanNormalized: normalizeIban(mapped.companyBankAccountIban),
            counterpartyName: mapped.supplierName || null,
            counterpartyIbanNormalized: normalizeIban(mapped.beneficiaryIban || mapped.iban),
            valueDate,
            remittanceText: mapped.remittanceText || null,
            endToEndId: mapped.endToEndId || null,
            paymentTxRef: mapped.paymentTxId || null,
            invoiceRefsRaw: mapped.invoiceRefs || mapped.invoiceId || null,
          },
          money: { currency, grossMinor: absMinor },
          provenance: prov,
        });
        deferredBankStmtLinks.push({
          bankNodeId,
          currency,
          amountMinor: absMinor,
          endToEndId: normalizeDocRef(mapped.endToEndId),
          paymentTxRef: normalizeDocRef(mapped.paymentTxId),
          invoiceRefs: splitMultiRefs(mapped.invoiceRefs || mapped.invoiceId),
          counterpartyIban: normalizeIban(mapped.beneficiaryIban || mapped.iban),
          valueDate,
        });
      }
    }
  }

  // ==================== STAGE 1: DETERMINISTIC RELATIONSHIP RESOLUTION ====================

  for (const r of deferredReceiptLinks) {
    if (r.poRef && poByRef.has(r.poRef)) {
      const poNodeId = poByRef.get(r.poRef);
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.FULFILLS_PO,
        sourceNodeId: r.recNodeId,
        targetNodeId: poNodeId,
        resolutionMethod: RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Receipt linked deterministically to PO ${r.poRef}`,
      });
      ocGraph.linkObjects(`GRN:${normalizeDocRef(graph.getNode(r.recNodeId).externalRef)}`, poNodeId, RELATION_QUALIFIER.FULFILLS_ORDER);
    }
    if (r.poRef && r.lineNo && poLineByKey.has(`${r.poRef}::${r.lineNo}`)) {
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.FULFILLS_PO_LINE,
        sourceNodeId: r.recNodeId,
        targetNodeId: poLineByKey.get(`${r.poRef}::${r.lineNo}`),
        resolutionMethod: RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Receipt line linked to PO line ${r.poRef}#${r.lineNo}`,
      });
    }
  }

  for (const il of deferredInvoiceLinks) {
    if (il.poRef && poByRef.has(il.poRef)) {
      const poNodeId = poByRef.get(il.poRef);
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.MATCHES_PO,
        sourceNodeId: il.invNodeId,
        targetNodeId: poNodeId,
        resolutionMethod: RESOLUTION_METHOD.NORMALIZED_DOC_REF,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Invoice cites PO ${il.poRef}`,
      });
      ocGraph.linkObjects(il.invNodeId, poNodeId, RELATION_QUALIFIER.BILLS_ORDER);
      for (const evt of ocGraph.getEventsForObject(poNodeId)) ocGraph.attachEventToObject(evt.eventId, il.invNodeId, RELATION_QUALIFIER.BILLS_ORDER);
    }
    if (il.receiptRef && receiptByRef.has(il.receiptRef)) {
      const recNodeId = receiptByRef.get(il.receiptRef);
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.MATCHES_RECEIPT,
        sourceNodeId: il.invNodeId,
        targetNodeId: recNodeId,
        resolutionMethod: RESOLUTION_METHOD.NORMALIZED_DOC_REF,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Invoice cites Receipt ${il.receiptRef}`,
      });
      const grId = `GRN:${normalizeDocRef(graph.getNode(recNodeId).externalRef)}`;
      ocGraph.linkObjects(il.invNodeId, grId, RELATION_QUALIFIER.MATCHES_RECEIPT);
      for (const evt of ocGraph.getEventsForObject(grId)) ocGraph.attachEventToObject(evt.eventId, il.invNodeId, RELATION_QUALIFIER.MATCHES_RECEIPT);
    }
    if (il.contractRef && contractByRef.has(il.contractRef)) {
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.OPERATES_UNDER_CONTRACT,
        sourceNodeId: contractByRef.get(il.contractRef),
        targetNodeId: il.invNodeId,
        resolutionMethod: RESOLUTION_METHOD.NORMALIZED_DOC_REF,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Invoice operates under Contract ${il.contractRef}`,
      });
    }
  }

  for (const ll of deferredInvoiceLineLinks) {
    if (ll.poRef && ll.poLineNumber && poLineByKey.has(`${ll.poRef}::${ll.poLineNumber}`)) {
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.MATCHES_PO_LINE,
        sourceNodeId: ll.lineNodeId,
        targetNodeId: poLineByKey.get(`${ll.poRef}::${ll.poLineNumber}`),
        resolutionMethod: RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Invoice line matched to PO line ${ll.poRef}#${ll.poLineNumber}`,
      });
    }
  }

  for (const cn of deferredCreditLinks) {
    if (cn.originalInvoiceRef && invoiceByRef.has(cn.originalInvoiceRef)) {
      const targets = invoiceByRef.get(cn.originalInvoiceRef);
      if (targets.length === 1) {
        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.CREDITS_INVOICE,
          sourceNodeId: cn.cnNodeId,
          targetNodeId: targets[0],
          resolutionMethod: RESOLUTION_METHOD.NORMALIZED_DOC_REF,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
          matchingEvidence: `Credit note explicitly rectifies ${cn.originalInvoiceRef}`,
          money: { currency: cn.currency, amountMinor: cn.amountMinor },
        });
      } else {
        graph.quarantineAmbiguousMatch({
          ambiguityType: 'AMBIGUOUS_CREDIT_TARGET',
          sourceNodeId: cn.cnNodeId,
          candidateNodeIds: targets,
          reason: `Credit note ${cn.cnNodeId} matches multiple duplicate/split invoice records for "${cn.originalInvoiceRef}".`,
        });
      }
    }
  }

  for (const ap of deferredApprovalLinks) {
    const candidates = [
      ...(invoiceByRef.get(ap.targetDocRef) || []),
      ...(poByRef.has(ap.targetDocRef) ? [poByRef.get(ap.targetDocRef)] : []),
      ...(paymentInstrByRef.has(ap.targetDocRef) ? [paymentInstrByRef.get(ap.targetDocRef)] : []),
    ];
    for (const targetNodeId of candidates) {
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.APPROVES_DOCUMENT,
        sourceNodeId: ap.appNodeId,
        targetNodeId,
        resolutionMethod: RESOLUTION_METHOD.NORMALIZED_DOC_REF,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Approval targets ${ap.targetDocRef}`,
      });
      if (targetNodeId.startsWith('INV:') && ap.approvedAt) {
        const appObj = graph.getNode(ap.appNodeId);
        const isBlock = appObj?.attributes?.approvalStatus === 'BLOCKED' || appObj?.attributes?.approvalStatus === 'REJECTED';
        ocGraph.addEvent({
          eventId: `EVT:${ap.appNodeId}:${targetNodeId}`,
          eventType: isBlock ? EVENT_TYPE.INVOICE_BLOCKED.code : EVENT_TYPE.INVOICE_APPROVED.code,
          eventTime: ap.approvedAt,
          timePrecision: ap.approvedAt.length > 10 ? TIME_PRECISION.EXACT_TIMESTAMP : TIME_PRECISION.DATE_ONLY_UTC,
          objectLinks: [{ objectId: targetNodeId, qualifier: 'APPROVAL_RECORD' }],
          lineage: ap.prov.lineage,
        });
      }
    }
  }

  for (const led of deferredLedgerLinks) {
    if (led.invoiceRef && invoiceByRef.has(led.invoiceRef)) {
      const invTargets = invoiceByRef.get(led.invoiceRef);
      const filteredTargets = led.supNodeId
        ? invTargets.filter((id) => graph.getNode(id)?.attributes?.supplierNodeId === led.supNodeId)
        : invTargets;
      const picked = filteredTargets.length ? filteredTargets : invTargets;
      if (picked.length === 1) {
        graph.addEdge({
          edgeType: led.category === TRUTH_SOURCE_CATEGORY.GL_POSTINGS ? TRUTH_EDGE_TYPE.POSTS_TO_GL : TRUTH_EDGE_TYPE.POSTS_TO_AP_LEDGER,
          sourceNodeId: led.ledNodeId,
          targetNodeId: picked[0],
          resolutionMethod: RESOLUTION_METHOD.DETERMINISTIC_COMPOSITE_KEY,
          confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
          matchingEvidence: `Ledger entry cites invoice ${led.invoiceRef}`,
          money: { currency: led.currency, amountMinor: led.amountMinor },
        });
      } else {
        for (const tid of picked) {
          graph.addEdge({
            edgeType: TRUTH_EDGE_TYPE.CANDIDATE_MATCH_AMBIGUOUS,
            sourceNodeId: led.ledNodeId,
            targetNodeId: tid,
            resolutionMethod: RESOLUTION_METHOD.AMBIGUOUS_QUARANTINED,
            confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
            ambiguityState: AMBIGUITY_STATE.AMBIGUOUS_UNRESOLVED,
            matchingEvidence: `Ledger entry ${led.ledNodeId} collides across ${picked.length} invoice records with reference ${led.invoiceRef}`,
          });
        }
      }
    }
  }

  for (const p of deferredPaymentLinks) {
    const linkPayToInvoice = (targetInvId, allocatedMinor, method, evidence) => {
      const invNode = graph.getNode(targetInvId);
      const crossCurrency = Boolean(invNode?.money?.currency && invNode.money.currency !== p.currency);
      const resMethod = crossCurrency ? RESOLUTION_METHOD.AMBIGUOUS_QUARANTINED : method;
      const ambState = crossCurrency ? AMBIGUITY_STATE.AMBIGUOUS_UNRESOLVED : AMBIGUITY_STATE.RESOLVED_DETERMINISTIC;

      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.INSTRUCTS_PAYMENT_FOR,
        sourceNodeId: p.instrId,
        targetNodeId: targetInvId,
        resolutionMethod: resMethod,
        confidence: crossCurrency ? CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW : CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: ambState,
        matchingEvidence: crossCurrency ? `CROSS-CURRENCY MISMATCH (${p.currency} vs ${invNode.money.currency}) — ${evidence}` : evidence,
        money: crossCurrency ? null : { currency: p.currency, amountMinor: allocatedMinor },
        metadata: crossCurrency ? { crossCurrencyMismatch: true, paymentCurrency: p.currency, invoiceCurrency: invNode.money.currency } : {},
      });

      if (p.txNodeId) {
        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.SETTLES_OBLIGATION,
          sourceNodeId: p.txNodeId,
          targetNodeId: targetInvId,
          resolutionMethod: resMethod,
          confidence: crossCurrency ? CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW : CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
          ambiguityState: ambState,
          matchingEvidence: crossCurrency ? `CROSS-CURRENCY MISMATCH (${p.currency} vs ${invNode.money.currency})` : evidence,
          money: crossCurrency ? null : { currency: p.currency, amountMinor: allocatedMinor },
          metadata: crossCurrency ? { crossCurrencyMismatch: true, paymentCurrency: p.currency, invoiceCurrency: invNode.money.currency } : {},
        });
        if (!crossCurrency && p.effectiveDate) {
          ocGraph.addEvent({
            eventId: `EVT:${p.txNodeId}:${targetInvId}`,
            eventType: EVENT_TYPE.PAYMENT_RELEASED.code,
            eventTime: p.effectiveDate,
            timePrecision: p.effectiveDate.length > 10 ? TIME_PRECISION.EXACT_TIMESTAMP : TIME_PRECISION.DATE_ONLY_UTC,
            amountMinor: allocatedMinor,
            currency: p.currency,
            objectLinks: [{ objectId: targetInvId, qualifier: RELATION_QUALIFIER.SETTLES_INVOICE }],
            lineage: p.prov.lineage,
          });
        }
      }
    };

    if (p.allocations.length > 0) {
      for (const al of p.allocations) {
        const targets = invoiceByRef.get(al.invoiceRef) || [];
        const scoped = p.supNodeId ? targets.filter((id) => graph.getNode(id)?.attributes?.supplierNodeId === p.supNodeId) : targets;
        const resolved = scoped.length ? scoped : targets;
        if (resolved.length === 1) {
          linkPayToInvoice(resolved[0], al.amountMinor, RESOLUTION_METHOD.EXPLICIT_ALLOCATION_SPEC, `Explicit allocation for ${al.invoiceRef}`);
        } else if (resolved.length > 1) {
          graph.quarantineAmbiguousMatch({
            ambiguityType: 'AMBIGUOUS_MULTI_INVOICE_COLLISION',
            sourceNodeId: p.txNodeId || p.instrId,
            candidateNodeIds: resolved,
            reason: `Allocation ref ${al.invoiceRef} resolved to ${resolved.length} duplicate/colliding invoice nodes.`,
          });
        }
      }
    } else if (p.invoiceRefs.length === 1) {
      const targets = invoiceByRef.get(p.invoiceRefs[0]) || [];
      const scoped = p.supNodeId ? targets.filter((id) => graph.getNode(id)?.attributes?.supplierNodeId === p.supNodeId) : targets;
      const resolved = scoped.length ? scoped : targets;
      if (resolved.length === 1) {
        linkPayToInvoice(resolved[0], p.grossMinor, RESOLUTION_METHOD.NORMALIZED_DOC_REF, `Single explicit invoice ref ${p.invoiceRefs[0]}`);
      } else if (resolved.length > 1) {
        graph.quarantineAmbiguousMatch({
          ambiguityType: 'AMBIGUOUS_DUPLICATE_INVOICE_REF',
          sourceNodeId: p.txNodeId || p.instrId,
          candidateNodeIds: resolved,
          reason: `Payment cites ${p.invoiceRefs[0]} which matches ${resolved.length} supplier invoice records.`,
        });
      }
    } else if (p.invoiceRefs.length > 1) {
      // Grouped multi-invoice reference WITHOUT per-invoice allocation split -> quarantine unsplit grouped remittance
      const candidateIds = p.invoiceRefs.flatMap((ref) => invoiceByRef.get(ref) || []);
      graph.quarantineAmbiguousMatch({
        ambiguityType: 'UNSPLIT_GROUPED_REMITTANCE',
        sourceNodeId: p.txNodeId || p.instrId,
        candidateNodeIds: [...new Set(candidateIds)],
        amountMinor: p.grossMinor.toString(),
        currency: p.currency,
        reason: `Grouped remittance references ${p.invoiceRefs.length} invoices [${p.invoiceRefs.join(', ')}] without per-invoice allocation breakdown.`,
      });
      for (const tid of new Set(candidateIds)) {
        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.CANDIDATE_MATCH_AMBIGUOUS,
          sourceNodeId: p.txNodeId || p.instrId,
          targetNodeId: tid,
          resolutionMethod: RESOLUTION_METHOD.AMBIGUOUS_QUARANTINED,
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          ambiguityState: AMBIGUITY_STATE.AMBIGUOUS_UNRESOLVED,
          matchingEvidence: 'Grouped payment lacks explicit per-invoice allocation split',
        });
      }
    }
  }

  for (const bs of deferredBankStmtLinks) {
    let matchedTxId = (bs.paymentTxRef && paymentTxByRef.get(bs.paymentTxRef)) || (bs.endToEndId && paymentTxByRef.get(bs.endToEndId)) || null;
    if (matchedTxId) {
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT,
        sourceNodeId: bs.bankNodeId,
        targetNodeId: matchedTxId,
        resolutionMethod: RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Bank statement reconciles payment transaction via ${bs.endToEndId || bs.paymentTxRef}`,
        money: { currency: bs.currency, amountMinor: bs.amountMinor },
      });
    } else if (bs.invoiceRefs.length === 1 && (invoiceByRef.get(bs.invoiceRefs[0]) || []).length === 1) {
      const invId = invoiceByRef.get(bs.invoiceRefs[0])[0];
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT,
        sourceNodeId: bs.bankNodeId,
        targetNodeId: invId,
        resolutionMethod: RESOLUTION_METHOD.NORMALIZED_DOC_REF,
        confidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC,
        ambiguityState: AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
        matchingEvidence: `Bank wire directly references invoice ${bs.invoiceRefs[0]}`,
        money: { currency: bs.currency, amountMinor: bs.amountMinor },
      });
    }
  }

  // ==================== STAGE 2: CANDIDATE ALIASES & AMOUNT-WINDOW CORRELATIONS ====================

  const allSuppliers = graph.getNodesByType(TRUTH_NODE_TYPE.SUPPLIER);
  for (let i = 0; i < allSuppliers.length; i++) {
    for (let j = i + 1; j < allSuppliers.length; j++) {
      const sA = allSuppliers[i];
      const sB = allSuppliers[j];
      const ibA = sA.attributes.ibanNormalized;
      const ibB = sB.attributes.ibanNormalized;
      const stemA = sA.attributes.vendorStem;
      const stemB = sB.attributes.vendorStem;

      const sharedIban = Boolean(ibA && ibB && ibA === ibB);
      const nameSimBps = stemA && stemB ? similarityBps(stemA, stemB) : 0;

      if (sharedIban || nameSimBps >= 8600) {
        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.CANDIDATE_ALIAS_OF,
          sourceNodeId: sA.nodeId,
          targetNodeId: sB.nodeId,
          resolutionMethod: sharedIban ? RESOLUTION_METHOD.IBAN_BANK_ACCOUNT_EXACT : RESOLUTION_METHOD.CANDIDATE_NAME_SIMILARITY,
          confidence: sharedIban ? CONFIDENCE_LEVEL.MEDIUM_CORRELATED : CONFIDENCE_LEVEL.LOW_HEURISTIC,
          ambiguityState: AMBIGUITY_STATE.CANDIDATE_CORRELATED,
          matchingEvidence: sharedIban
            ? `Distinct vendor records (${sA.externalRef} vs ${sB.externalRef}) share exact normalized IBAN ${ibA}`
            : `Distinct vendor records share normalized name similarity ${nameSimBps} bps ("${stemA}" vs "${stemB}")`,
          metadata: { sharedIban, nameSimBps },
        });
      }
    }
  }

  // Candidate payment-to-invoice matching ONLY when payment has zero deterministic/ambiguous invoice links yet
  const allInvoices = graph.getNodesByType(TRUTH_NODE_TYPE.INVOICE);
  for (const ptx of graph.getNodesByType(TRUTH_NODE_TYPE.PAYMENT_TRANSACTION)) {
    const existingSettles = graph.getOutgoingEdges(ptx.nodeId, TRUTH_EDGE_TYPE.SETTLES_OBLIGATION);
    const existingAmb = graph.getOutgoingEdges(ptx.nodeId, TRUTH_EDGE_TYPE.CANDIDATE_MATCH_AMBIGUOUS);
    if (existingSettles.length > 0 || existingAmb.length > 0) continue;
    const payCur = ptx.money?.currency;
    const payGross = ptx.money?.grossMinor;
    if (!payCur || payGross === null || payGross <= 0n) continue;

    const candidates = allInvoices.filter((inv) => {
      if (ptx.attributes.supplierNodeId && inv.attributes.supplierNodeId !== ptx.attributes.supplierNodeId) return false;
      return inv.money?.currency === payCur && inv.money?.grossMinor === payGross;
    });

    if (candidates.length === 1) {
      graph.addEdge({
        edgeType: TRUTH_EDGE_TYPE.SETTLES_OBLIGATION,
        sourceNodeId: ptx.nodeId,
        targetNodeId: candidates[0].nodeId,
        resolutionMethod: RESOLUTION_METHOD.CANDIDATE_AMOUNT_WINDOW_CORRELATION,
        confidence: CONFIDENCE_LEVEL.MEDIUM_CORRELATED,
        ambiguityState: AMBIGUITY_STATE.CANDIDATE_CORRELATED,
        matchingEvidence: `Candidate exact amount match (${formatMinorWithCurrency(payGross, payCur)}) for same supplier with missing invoice ref`,
        money: { currency: payCur, amountMinor: payGross },
      });
    } else if (candidates.length > 1) {
      graph.quarantineAmbiguousMatch({
        ambiguityType: 'AMBIGUOUS_EXACT_AMOUNT_MULTIPLE_INVOICES',
        sourceNodeId: ptx.nodeId,
        candidateNodeIds: candidates.map((c) => c.nodeId),
        amountMinor: payGross.toString(),
        currency: payCur,
        reason: `Unreferenced payment ${ptx.externalRef} matches ${candidates.length} open/same-amount invoices; kept quarantined.`,
      });
      for (const c of candidates) {
        graph.addEdge({
          edgeType: TRUTH_EDGE_TYPE.CANDIDATE_MATCH_AMBIGUOUS,
          sourceNodeId: ptx.nodeId,
          targetNodeId: c.nodeId,
          resolutionMethod: RESOLUTION_METHOD.AMBIGUOUS_QUARANTINED,
          confidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
          ambiguityState: AMBIGUITY_STATE.AMBIGUOUS_UNRESOLVED,
          matchingEvidence: 'Unreferenced payment collides across multiple same-amount invoices',
        });
      }
    }
  }

  // ==================== STAGE 3: ECONOMIC TRANSACTION RECONSTRUCTION ====================
  // Cluster connected commercial & settlement subgraphs while NOT collapsing across master entity/supplier/contract hubs.
  const CLUSTER_PASS_THROUGH_TYPES = new Set([
    TRUTH_NODE_TYPE.PURCHASE_ORDER,
    TRUTH_NODE_TYPE.PURCHASE_ORDER_LINE,
    TRUTH_NODE_TYPE.RECEIPT,
    TRUTH_NODE_TYPE.INVOICE,
    TRUTH_NODE_TYPE.INVOICE_LINE,
    TRUTH_NODE_TYPE.CREDIT_NOTE,
    TRUTH_NODE_TYPE.APPROVAL,
    TRUTH_NODE_TYPE.LEDGER_ENTRY,
    TRUTH_NODE_TYPE.PAYMENT_INSTRUCTION,
    TRUTH_NODE_TYPE.PAYMENT_TRANSACTION,
    TRUTH_NODE_TYPE.BANK_STATEMENT_TRANSACTION,
  ]);
  const CLUSTER_EDGE_TYPES = new Set([
    TRUTH_EDGE_TYPE.HAS_PO_LINE,
    TRUTH_EDGE_TYPE.FULFILLS_PO,
    TRUTH_EDGE_TYPE.FULFILLS_PO_LINE,
    TRUTH_EDGE_TYPE.HAS_INVOICE_LINE,
    TRUTH_EDGE_TYPE.MATCHES_PO,
    TRUTH_EDGE_TYPE.MATCHES_PO_LINE,
    TRUTH_EDGE_TYPE.MATCHES_RECEIPT,
    TRUTH_EDGE_TYPE.CREDITS_INVOICE,
    TRUTH_EDGE_TYPE.APPROVES_DOCUMENT,
    TRUTH_EDGE_TYPE.POSTS_TO_AP_LEDGER,
    TRUTH_EDGE_TYPE.POSTS_TO_GL,
    TRUTH_EDGE_TYPE.INSTRUCTS_PAYMENT_FOR,
    TRUTH_EDGE_TYPE.EXECUTES_INSTRUCTION,
    TRUTH_EDGE_TYPE.SETTLES_OBLIGATION,
    TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT,
    TRUTH_EDGE_TYPE.POTENTIAL_DUPLICATE_OF,
  ]);

  const visited = new Set();
  let txCounter = 0;

  for (const startNode of graph.nodes.values()) {
    if (!CLUSTER_PASS_THROUGH_TYPES.has(startNode.nodeType) || visited.has(startNode.nodeId)) continue;
    const queue = [startNode.nodeId];
    visited.add(startNode.nodeId);
    const componentIds = [];

    while (queue.length > 0) {
      const curId = queue.shift();
      componentIds.push(curId);
      for (const nb of graph.getNeighbors(curId)) {
        if (!CLUSTER_EDGE_TYPES.has(nb.edge.edgeType)) continue;
        if (!CLUSTER_PASS_THROUGH_TYPES.has(nb.node.nodeType)) continue;
        if (!visited.has(nb.node.nodeId)) {
          visited.add(nb.node.nodeId);
          queue.push(nb.node.nodeId);
        }
      }
    }

    txCounter++;
    const txId = `TXN-${String(txCounter).padStart(4, '0')}`;
    const orderedMap = new Map();
    const invoicedMap = new Map();
    const creditedMap = new Map();
    const paidMap = new Map();
    const bankMap = new Map();
    const supplierIds = new Set();
    const currencies = new Set();

    for (const nid of componentIds) {
      graph.nodeToTxId.set(nid, txId);
      const node = graph.getNode(nid);
      if (node.attributes?.supplierNodeId) supplierIds.add(node.attributes.supplierNodeId);
      if (node.money?.currency) currencies.add(node.money.currency);

      if (node.nodeType === TRUTH_NODE_TYPE.PURCHASE_ORDER && node.money?.grossMinor !== null && node.money?.currency) {
        addMoneyMinorToMap(orderedMap, node.money.currency, node.money.grossMinor);
      } else if (node.nodeType === TRUTH_NODE_TYPE.INVOICE && node.money?.grossMinor !== null && node.money?.currency) {
        addMoneyMinorToMap(invoicedMap, node.money.currency, node.money.grossMinor);
      } else if (node.nodeType === TRUTH_NODE_TYPE.CREDIT_NOTE && node.money?.grossMinor !== null && node.money?.currency) {
        addMoneyMinorToMap(creditedMap, node.money.currency, node.money.grossMinor);
      } else if (node.nodeType === TRUTH_NODE_TYPE.PAYMENT_TRANSACTION && node.money?.grossMinor !== null && node.money?.currency) {
        addMoneyMinorToMap(paidMap, node.money.currency, node.money.grossMinor);
      } else if (node.nodeType === TRUTH_NODE_TYPE.BANK_STATEMENT_TRANSACTION && node.money?.grossMinor !== null && node.money?.currency) {
        addMoneyMinorToMap(bankMap, node.money.currency, node.money.grossMinor);
      }
    }

    const primaryDoc =
      componentIds.map((id) => graph.getNode(id)).find((n) => n.nodeType === TRUTH_NODE_TYPE.INVOICE) ||
      componentIds.map((id) => graph.getNode(id)).find((n) => n.nodeType === TRUTH_NODE_TYPE.PURCHASE_ORDER) ||
      graph.getNode(componentIds[0]);

    const firstSupId = [...supplierIds][0] || null;
    const firstSupNode = firstSupId ? graph.getNode(firstSupId) : null;

    graph.economicTransactions.set(txId, {
      economicTransactionId: txId,
      primaryRef: primaryDoc?.externalRef || txId,
      supplierNodeId: firstSupId,
      supplierName: firstSupNode?.attributes?.supplierName || null,
      nodeIds: componentIds,
      nodeCount: componentIds.length,
      currencies: [...currencies].sort(),
      hasCrossCurrencyAnomaly: currencies.size > 1,
      orderedByCurrency: serializeMoneyBucketMap(orderedMap),
      invoicedByCurrency: serializeMoneyBucketMap(invoicedMap),
      creditedByCurrency: serializeMoneyBucketMap(creditedMap),
      paidTxByCurrency: serializeMoneyBucketMap(paidMap),
      bankSettledByCurrency: serializeMoneyBucketMap(bankMap),
    });
  }

  return {
    truthGraph: graph,
    mappingSession: effectiveSession,
    ocGraph,
    ocArtifacts,
  };
}
