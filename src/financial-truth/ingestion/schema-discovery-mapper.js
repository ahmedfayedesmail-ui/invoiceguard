// InvoiceGuard Financial Truth — 10-Category Schema Discovery, Multilingual Field Mapping & Coverage Assessor
// Handles partial accounting exports safely without requiring fixed templates or fabricating missing links.

import { createSourceArtifact, canonicalJsonStringify } from '../../evidence/provenance.js';
import { dateReadings, readDelimited } from '../../loop/ledger.js';
import { sha256 } from '../../loop/sha256.js';
import { CONFIDENCE_LEVEL } from '../../platform/contracts.js';
import { SOURCE_CATEGORY_METADATA, TRUTH_SOURCE_CATEGORY } from '../contracts.js';

export const FORENSIC_FIELD_SYNONYMS = Object.freeze({
  // Identifiers
  supplierId: ['supplier id', 'vendor id', 'id proveedor', 'cod proveedor', 'lieferantennummer', 'fornecedor id'],
  supplierName: ['supplier name', 'vendor name', 'supplier', 'vendor', 'razon social', 'nombre proveedor', 'beneficiary name'],
  legalName: ['legal name', 'razon social oficial', 'registered name'],
  supplierAlias: ['alias', 'trade name', 'aka', 'dba', 'nombre comercial', 'alias proveedor'],
  supplierTaxId: ['tax id', 'vat id', 'nif', 'cif', 'supplier tax id', 'vendor tax id', 'nif proveedor', 'ust idnr'],
  iban: ['iban', 'bank account', 'supplier iban', 'vendor iban', 'cuenta bancaria', 'account iban'],
  previousIban: ['previous iban', 'old iban', 'iban anterior', 'prior bank account'],
  bankChangeDate: ['bank change date', 'iban changed at', 'fecha cambio cuenta', 'bank update date'],
  bankChangeVerified: ['bank change verified', 'iban verified', 'cambio verificado', 'bank verified'],
  bankChangeVerificationRef: ['bank verification ref', 'bank proof ref', 'call back ref', 'referencia verificacion cuenta'],
  paymentTermsDays: ['payment terms', 'payment terms days', 'terms days', 'plazo pago', 'dias vencimiento'],
  contractId: ['contract id', 'contract ref', 'contrato', 'framework agreement', 'master agreement'],
  contractCeilingAmount: ['contract ceiling', 'ceiling amount', 'max contract value', 'techo contrato'],

  // PO & PO Lines
  poId: ['po id', 'po number', 'purchase order', 'purchase order id', 'order id', 'pedido compra', 'num pedido'],
  poLineNumber: ['po line', 'po line number', 'order line', 'linea pedido', 'line no'],
  itemCode: ['item code', 'sku', 'material code', 'codigo articulo', 'codigo producto'],
  itemDescription: ['description', 'item description', 'line description', 'concepto', 'descripcion'],
  qtyOrdered: ['qty ordered', 'ordered qty', 'order qty', 'cantidad pedida'],
  unitPrice: ['unit price', 'po unit price', 'contract unit price', 'precio unitario'],
  requiresReceipt: ['requires receipt', 'requires grn', 'three way', 'requiere albaran'],
  poTotalAmount: ['po amount', 'po total', 'order total', 'importe pedido'],

  // Receipts
  receiptId: ['receipt id', 'grn id', 'delivery receipt id', 'albaran', 'num recepcion', 'goods receipt id'],
  receiptDate: ['receipt date', 'goods received at', 'delivery date', 'service date', 'fecha recepcion', 'fecha entrega'],
  qtyReceived: ['qty received', 'received qty', 'delivered qty', 'cantidad recibida'],

  // Invoices, Lines & Credit Notes
  invoiceId: ['invoice id', 'invoice number', 'invoice no', 'supplier invoice id', 'bill id', 'numero factura', 'n factura', 'num factura'],
  invoiceLineNumber: ['invoice line', 'invoice line number', 'inv line', 'linea factura'],
  originalInvoiceRef: ['original invoice', 'original invoice ref', 'rectifies', 'applies to invoice', 'factura rectificada', 'target invoice'],
  creditNoteId: ['credit note id', 'credit memo id', 'abono id', 'num abono', 'nota credito'],
  qtyInvoiced: ['qty invoiced', 'billed qty', 'invoiced qty', 'qty', 'cantidad facturada', 'cantidad'],
  billedUnitPrice: ['billed unit price', 'invoice unit price', 'precio facturado'],
  chargeType: ['charge type', 'fee type', 'tipo cargo', 'line type'],
  surchargeAmount: ['surcharge', 'freight', 'shipping fee', 'handling fee', 'portes', 'recargo'],
  netAmount: ['net amount', 'subtotal', 'base imponible', 'importe neto'],
  taxAmount: ['tax amount', 'vat amount', 'iva', 'cuota iva'],
  grossAmount: ['gross amount', 'total amount', 'total', 'invoice total', 'amount', 'importe total', 'brutto'],
  issueDate: ['issue date', 'invoice date', 'bill date', 'po date', 'credit date', 'fecha emision', 'fecha factura', 'date'],
  receivedDate: ['received date', 'invoice receipt date', 'fecha recepcion factura'],
  dueDate: ['due date', 'payment due date', 'vencimiento', 'fecha vencimiento'],
  currency: ['currency', 'moneda', 'divisa', 'ccy'],
  docRef: ['doc ref', 'reference', 'document ref', 'referencia', 'doc id', 'document id'],
  docType: ['doc type', 'document type', 'record type', 'tipo documento', 'kind', 'type'],

  // Approvals
  approvalId: ['approval id', 'workflow id', 'id aprobacion'],
  targetDocRef: ['target doc', 'target doc ref', 'target ref', 'documento aprobado'],
  targetDocType: ['target doc type', 'target type', 'tipo doc'],
  approverId: ['approver id', 'user approver', 'id aprobador'],
  approverName: ['approver name', 'approved by', 'aprobado por', 'approver'],
  approverRole: ['approver role', 'rol aprobador', 'role'],
  requesterId: ['requester id', 'creator id', 'solicitante'],
  approvalLevel: ['approval level', 'nivel aprobacion', 'tier'],
  policyLimitAmount: ['policy limit', 'approval limit', 'limit amount', 'limite aprobacion'],
  approvalStatus: ['approval status', 'estado aprobacion', 'decision'],
  approvedAt: ['approved at', 'approval date', 'fecha aprobacion'],

  // Ledgers (AP & GL)
  ledgerEntryId: ['ledger entry id', 'entry id', 'journal id', 'asiento', 'ap entry id'],
  voucherRef: ['voucher ref', 'voucher id', 'comprobante', 'numero asiento'],
  glAccount: ['gl account', 'account code', 'cuenta contable'],
  costCenter: ['cost center', 'centro coste'],
  postingDate: ['posting date', 'accounting date', 'fecha contable', 'booking date'],
  openBalanceAmount: ['open balance', 'remaining balance', 'saldo pendiente', 'open amount'],
  debitAmount: ['debit', 'debit amount', 'debe'],
  creditAmount: ['credit', 'credit amount', 'haber'],
  clearingRef: ['clearing ref', 'clearing doc', 'compensacion'],

  // Payment Runs & Bank Statements
  paymentRunId: ['payment run id', 'run id', 'batch id', 'remesa id', 'lote pago'],
  paymentInstructionId: ['payment instruction id', 'instruction id', 'orden pago'],
  paymentTxId: ['payment tx id', 'payment id', 'transaction id', 'id pago', 'tx id'],
  paymentMethod: ['payment method', 'method', 'medio pago', 'channel'],
  paymentStatus: ['payment status', 'estado pago'],
  scheduledDate: ['scheduled date', 'planned pay date', 'fecha programada'],
  valueDate: ['bank value date', 'value date', 'fecha valor', 'funds date'],
  settlementDate: ['settlement date', 'paid date', 'payment date', 'fecha pago'],
  allocatedAmount: ['allocated amount', 'applied amount', 'importe aplicado'],
  allocationsSpec: ['allocations', 'allocations spec', 'payment allocations', 'desglose facturas'],
  invoiceRefs: ['invoice refs', 'invoice ref', 'facturas', 'remitted invoices'],
  remittanceText: ['remittance text', 'remittance info', 'concepto pago', 'memo'],
  endToEndId: ['end to end id', 'e2e id', 'sepa end to end', 'referencia sepa'],
  beneficiaryIban: ['beneficiary iban', 'recipient iban', 'dest iban', 'iban destino'],
  statementId: ['statement id', 'extracto id'],
  statementLineId: ['statement line id', 'bank tx id', 'linea extracto'],
  companyBankAccountIban: ['company iban', 'our bank iban', 'cuenta empresa', 'source account iban'],
});

export const FORENSIC_CANONICAL_FIELDS = Object.freeze(Object.keys(FORENSIC_FIELD_SYNONYMS));

function normHeader(h) {
  return String(h ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const REVERSE_SYNONYM_INDEX = (() => {
  const map = new Map();
  for (const [canonicalField, syns] of Object.entries(FORENSIC_FIELD_SYNONYMS)) {
    map.set(normHeader(canonicalField), canonicalField);
    for (const s of syns) {
      map.set(normHeader(s), canonicalField);
    }
  }
  return map;
})();

function inferTruthSourceCategory(filename, normalizedHeaders, sampleRows, mappedFieldsSet) {
  const fn = String(filename || '').toLowerCase();
  const hSet = new Set(normalizedHeaders);
  const scoreByCat = new Map();
  const addScore = (cat, pts) => scoreByCat.set(cat, (scoreByCat.get(cat) ?? 0) + pts);

  if (fn.includes('supplier_master') || fn.includes('vendor_master') || fn.includes('proveedores')) addScore(TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER, 50);
  if (fn.includes('purchase_order') || fn.includes('po_') || fn.includes('pedidos')) addScore(TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, 50);
  if (fn.includes('receipt') || fn.includes('grn') || fn.includes('albaran')) addScore(TRUTH_SOURCE_CATEGORY.RECEIPTS, 50);
  if (fn.includes('credit_note') || fn.includes('credit_memo') || fn.includes('abono')) addScore(TRUTH_SOURCE_CATEGORY.CREDIT_NOTES, 55);
  if (fn.includes('approval') || fn.includes('aprobacion')) addScore(TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS, 55);
  if (fn.includes('ap_ledger') || fn.includes('subledger') || fn.includes('mayor_proveedores')) addScore(TRUTH_SOURCE_CATEGORY.AP_LEDGER, 55);
  if (fn.includes('bank_statement') || fn.includes('extracto') || fn.includes('bank_tx')) addScore(TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS, 60);
  if (fn.includes('payment') || fn.includes('remesa') || fn.includes('disbursement')) addScore(TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, 50);
  if (fn.includes('gl_') || fn.includes('general_ledger') || fn.includes('diario')) addScore(TRUTH_SOURCE_CATEGORY.GL_POSTINGS, 55);
  if (fn.includes('invoice') || fn.includes('factura') || fn.includes('bill')) addScore(TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, 45);

  if (mappedFieldsSet.has('previousIban') || mappedFieldsSet.has('bankChangeDate')) addScore(TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER, 40);
  if (hSet.has('iban') && !mappedFieldsSet.has('invoiceId') && !mappedFieldsSet.has('paymentTxId') && !mappedFieldsSet.has('statementLineId')) {
    addScore(TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER, 30);
  }
  if (mappedFieldsSet.has('qtyOrdered') || mappedFieldsSet.has('poLineNumber') || mappedFieldsSet.has('poTotalAmount')) addScore(TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS, 35);
  if (mappedFieldsSet.has('receiptId') || mappedFieldsSet.has('qtyReceived')) addScore(TRUTH_SOURCE_CATEGORY.RECEIPTS, 45);
  if (mappedFieldsSet.has('creditNoteId') || mappedFieldsSet.has('originalInvoiceRef')) addScore(TRUTH_SOURCE_CATEGORY.CREDIT_NOTES, 45);
  if (mappedFieldsSet.has('approvalId') || mappedFieldsSet.has('approverRole') || mappedFieldsSet.has('policyLimitAmount')) addScore(TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS, 45);
  if (mappedFieldsSet.has('openBalanceAmount') || mappedFieldsSet.has('clearingRef') || (mappedFieldsSet.has('ledgerEntryId') && !mappedFieldsSet.has('glAccount'))) {
    addScore(TRUTH_SOURCE_CATEGORY.AP_LEDGER, 40);
  }
  if (mappedFieldsSet.has('glAccount') || (mappedFieldsSet.has('debitAmount') && mappedFieldsSet.has('creditAmount'))) addScore(TRUTH_SOURCE_CATEGORY.GL_POSTINGS, 45);
  if (mappedFieldsSet.has('statementLineId') || mappedFieldsSet.has('companyBankAccountIban')) addScore(TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS, 50);
  if (mappedFieldsSet.has('paymentRunId') || mappedFieldsSet.has('paymentInstructionId') || mappedFieldsSet.has('paymentTxId') || mappedFieldsSet.has('allocationsSpec')) {
    addScore(TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS, 45);
  }
  if (mappedFieldsSet.has('invoiceId') && (mappedFieldsSet.has('billedUnitPrice') || mappedFieldsSet.has('qtyInvoiced') || mappedFieldsSet.has('grossAmount') || mappedFieldsSet.has('invoiceLineNumber'))) {
    addScore(TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES, 35);
  }

  let bestCat = TRUTH_SOURCE_CATEGORY.UNKNOWN;
  let bestScore = 0;
  for (const [cat, sc] of scoreByCat.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestCat = cat;
    }
  }
  return {
    proposedCategory: bestCat,
    categoryConfidence: bestScore >= 60 ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC : bestScore >= 30 ? CONFIDENCE_LEVEL.MEDIUM_CORRELATED : CONFIDENCE_LEVEL.LOW_HEURISTIC,
  };
}

function inspectFormatSignals(delimited) {
  let isoDates = 0;
  let dmyOnly = 0;
  let mdyOnly = 0;
  let commaDec = 0;
  let dotDec = 0;

  for (const row of delimited.rows.slice(0, 500)) {
    for (const rawCell of row.cells) {
      const s = String(rawCell ?? '').trim();
      if (!s) continue;
      const dr = dateReadings(s);
      if (dr.ISO) isoDates++;
      else if (dr.DMY && !dr.MDY) dmyOnly++;
      else if (dr.MDY && !dr.DMY) mdyOnly++;

      if (/^-?\d+(?:\.\d{3})*,\d{1,2}$/.test(s)) commaDec++;
      else if (/^-?\d+(?:,\d{3})*\.\d{1,2}$/.test(s) || /^-?\d+\.\d{1,2}$/.test(s)) dotDec++;
    }
  }

  const dateOrderSuggestion =
    isoDates > 0 && dmyOnly === 0 && mdyOnly === 0
      ? 'ISO'
      : dmyOnly > 0 && mdyOnly === 0
        ? 'DMY'
        : mdyOnly > 0 && dmyOnly === 0
          ? 'MDY'
          : 'ISO';

  const decimalProfileSuggestion =
    commaDec > dotDec ? 'SPANISH_COMMA' : dotDec > 0 ? 'STRICT_ISO_DOT' : 'AUTO';

  return { dateOrderSuggestion, decimalProfileSuggestion };
}

export function buildCoverageMatrix(sourceEntries = []) {
  const presentMap = new Map();
  for (const s of sourceEntries) {
    const cat = s.confirmedCategory || s.proposedCategory || TRUTH_SOURCE_CATEGORY.UNKNOWN;
    if (!presentMap.has(cat)) presentMap.set(cat, { sourceCount: 0, rowCount: 0, filenames: [] });
    const entry = presentMap.get(cat);
    entry.sourceCount++;
    entry.rowCount += s.rowCount ?? 0;
    entry.filenames.push(s.filename);
  }

  const allCategories = Object.values(TRUTH_SOURCE_CATEGORY).filter((c) => c !== TRUTH_SOURCE_CATEGORY.UNKNOWN);
  const categories = allCategories.map((cat) => {
    const meta = SOURCE_CATEGORY_METADATA[cat];
    const hit = presentMap.get(cat);
    return {
      category: cat,
      label: meta.label,
      present: Boolean(hit),
      sourceCount: hit?.sourceCount ?? 0,
      rowCount: hit?.rowCount ?? 0,
      filenames: hit?.filenames ?? [],
      coverageRole: meta.coverageRole,
      missingImpact: hit ? null : `Missing ${meta.label}: limits verification confidence for ${meta.coverageRole.toLowerCase()}.`,
    };
  });

  const presentCount = categories.filter((c) => c.present).length;
  return {
    presentCount,
    totalCategories: allCategories.length,
    coveragePct: Number(((presentCount / allCategories.length) * 100).toFixed(1)),
    missingCategories: categories.filter((c) => !c.present).map((c) => c.category),
    categories,
  };
}

/**
 * Discovers delimited source files, creates content SHA-256 artifacts, infers categories
 * and per-column mappings cleanly WITHOUT asserting confirmation until the user confirms.
 */
export function discoverForensicSchemas({ sources = [], tenantContext }) {
  const discoveredSources = [];

  for (let idx = 0; idx < sources.length; idx++) {
    const src = sources[idx];
    const sourceId = String(src.sourceId || `fsrc_${idx + 1}`);
    const filename = String(src.filename || `${sourceId}.csv`);
    const rawText = String(src.rawText ?? '');

    const artifact = createSourceArtifact({
      sourceId,
      filename,
      format: filename.toLowerCase().endsWith('.tsv') ? 'tsv' : 'csv',
      rawText,
      tenantId: tenantContext.tenantId,
      consentGranted: tenantContext.consentGranted,
    });

    const parsed = readDelimited(rawText);
    if (!parsed.ok) {
      discoveredSources.push({
        sourceId,
        filename,
        artifact,
        parseOk: false,
        parseError: parsed.error,
        rowCount: 0,
        proposedCategory: src.category || TRUTH_SOURCE_CATEGORY.UNKNOWN,
        categoryConfidence: CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
        columnProposals: [],
        dateOrderSuggestion: 'ISO',
        decimalProfileSuggestion: 'AUTO',
      });
      continue;
    }

    const normHeads = parsed.head.map(normHeader);
    const mappedSet = new Set();
    const usedTargets = new Set();

    const columnProposals = parsed.head.map((header, colIdx) => {
      const nh = normHeads[colIdx];
      let targetField = REVERSE_SYNONYM_INDEX.get(nh) || null;
      let status = targetField ? 'AUTO_MAPPED' : 'UNMAPPED';

      if (targetField && usedTargets.has(targetField)) {
        status = 'COLLISION_REVIEW';
      } else if (targetField) {
        usedTargets.add(targetField);
        mappedSet.add(targetField);
      }

      const samples = [];
      for (const r of parsed.rows.slice(0, 10)) {
        const v = r.cells[colIdx];
        if (v !== undefined && v !== '' && samples.length < 3 && !samples.includes(v)) {
          samples.push(v);
        }
      }

      return {
        columnIndex: colIdx,
        sourceHeader: header,
        normalizedHeader: nh,
        proposedCanonicalField: status === 'AUTO_MAPPED' ? targetField : null,
        candidateCanonicalField: targetField,
        status,
        samples,
      };
    });

    const roleCategoryMap = {
      SUPPLIER_INVOICES: TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES,
      PURCHASE_ORDERS_RECEIPTS: TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS,
      SALES_INVOICES: TRUTH_SOURCE_CATEGORY.UNKNOWN,
      SALES_ORDERS: TRUTH_SOURCE_CATEGORY.UNKNOWN,
      DELIVERIES: TRUTH_SOURCE_CATEGORY.UNKNOWN,
      AR_PAYMENTS: TRUTH_SOURCE_CATEGORY.UNKNOWN,
    };
    const inferred = src.category
      ? { proposedCategory: src.category, categoryConfidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC }
      : src.role && Object.prototype.hasOwnProperty.call(roleCategoryMap, src.role)
        ? { proposedCategory: roleCategoryMap[src.role], categoryConfidence: CONFIDENCE_LEVEL.HIGH_DETERMINISTIC }
        : inferTruthSourceCategory(filename, normHeads, parsed.rows, mappedSet);

    const fmt = inspectFormatSignals(parsed);

    discoveredSources.push({
      sourceId,
      filename,
      artifact,
      parseOk: true,
      delimiter: parsed.delimiter,
      rowCount: parsed.rows.length,
      raggedRows: parsed.raggedRows,
      truncated: parsed.truncated,
      proposedCategory: inferred.proposedCategory,
      categoryConfidence: inferred.categoryConfidence,
      columnProposals,
      dateOrderSuggestion: fmt.dateOrderSuggestion,
      decimalProfileSuggestion: fmt.decimalProfileSuggestion,
    });
  }

  return Object.freeze({
    sessionId: `DISC-${sha256(canonicalJsonStringify(discoveredSources.map((s) => s.artifact.sourceSha256))).slice(0, 12).toUpperCase()}`,
    tenantId: tenantContext.tenantId,
    legalEntityId: tenantContext.legalEntityId || null,
    isConfirmed: false,
    sources: discoveredSources,
    coverageMatrix: buildCoverageMatrix(discoveredSources),
  });
}

/**
 * Applies explicit user category, column, date, and decimal confirmations to lock a deterministic mappingVersion.
 */
export function confirmForensicMappings({
  discoverySession,
  userOverrides = {},
  confirmedBy = 'local_analyst',
  confirmedAt = new Date().toISOString(),
}) {
  if (!discoverySession || !Array.isArray(discoverySession.sources)) {
    const err = new Error('ERR_INVALID_DISCOVERY_SESSION');
    err.code = 'ERR_INVALID_DISCOVERY_SESSION';
    throw err;
  }

  const confirmedSources = discoverySession.sources.map((src) => {
    const ov = userOverrides[src.sourceId] || {};
    const confirmedCategory = ov.category || src.proposedCategory || TRUTH_SOURCE_CATEGORY.UNKNOWN;
    const dateOrder = ov.dateOrder || src.dateOrderSuggestion || 'ISO';
    const decimalProfile = ov.decimalProfile || src.decimalProfileSuggestion || 'STRICT_ISO_DOT';

    const colOverrides = ov.columnMappings || {};
    const confirmedColumns = {};
    for (const cp of src.columnProposals || []) {
      const chosen =
        Object.prototype.hasOwnProperty.call(colOverrides, cp.sourceHeader)
          ? colOverrides[cp.sourceHeader]
          : cp.proposedCanonicalField;
      if (chosen) {
        confirmedColumns[cp.sourceHeader] = chosen;
      }
    }

    return Object.freeze({
      sourceId: src.sourceId,
      filename: src.filename,
      artifact: src.artifact,
      parseOk: src.parseOk,
      delimiter: src.delimiter,
      rowCount: src.rowCount,
      confirmedCategory,
      dateOrder,
      decimalProfile,
      confirmedColumns: Object.freeze(confirmedColumns),
    });
  });

  const versionDigest = sha256(
    canonicalJsonStringify(
      confirmedSources.map((s) => ({
        sourceId: s.sourceId,
        sha256: s.artifact.sourceSha256,
        cat: s.confirmedCategory,
        dateOrder: s.dateOrder,
        dec: s.decimalProfile,
        cols: s.confirmedColumns,
      }))
    )
  ).slice(0, 12);

  return Object.freeze({
    sessionId: discoverySession.sessionId,
    tenantId: discoverySession.tenantId,
    legalEntityId: discoverySession.legalEntityId,
    isConfirmed: true,
    confirmedBy: String(confirmedBy || 'local_analyst').trim(),
    confirmedAt,
    mappingVersion: `FTG-MAP-${versionDigest.toUpperCase()}`,
    sources: confirmedSources,
    coverageMatrix: buildCoverageMatrix(confirmedSources),
  });
}
