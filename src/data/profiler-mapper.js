// InvoiceGuard Data Ingestion & Quality Layer — Multilingual Auto-Profiler & Schema Mapper
// Reads delimited files without network calls or guessing, surfaces ambiguous dates/decimals/missing keys,
// distinguishes bank value dates from posting dates, and prepares transparent mapping proposals.

import { readDelimited, splitLine, dateReadings } from '../loop/ledger.js';
import { createSourceArtifact } from '../evidence/provenance.js';
import { CONFIDENCE_LEVEL } from '../platform/contracts.js';

export const DATASET_ROLES = Object.freeze({
  SALES_INVOICES: 'SALES_INVOICES',
  AR_PAYMENTS: 'AR_PAYMENTS',
  SALES_ORDERS: 'SALES_ORDERS',
  DELIVERIES: 'DELIVERIES',
  SUPPLIER_INVOICES: 'SUPPLIER_INVOICES',
  PURCHASE_ORDERS_RECEIPTS: 'PURCHASE_ORDERS_RECEIPTS',
  CONTRACTS: 'CONTRACTS',
  UNKNOWN: 'UNKNOWN',
});

export function normalizeHeader(h) {
  return String(h ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const FIELD_SYNONYMS = Object.freeze({
  docId: [
    'invoice id', 'invoice number', 'invoice no', 'invoice nr', 'numero factura', 'n factura',
    'supplier invoice id', 'bill id', 'payment id', 'payment ref', 'order id', 'sales order id',
    'po id', 'po number', 'purchase order', 'delivery id', 'receipt id', 'contract id', 'doc id',
    'document id', 'fattura', 'numer faktury', 'belegnummer', 'numero de facture', 'id',
  ],
  docType: ['doc type', 'document type', 'kind', 'type', 'tipo', 'tipo documento', 'record type'],
  direction: ['direction', 'ledger side', 'flow', 'ar ap', 'flujo'],
  counterpartyId: [
    'customer id', 'client id', 'debtor id', 'vendor id', 'supplier id', 'counterparty id',
    'end client id', 'id cliente', 'id proveedor', 'lieferantennummer', 'kundennummer',
  ],
  counterpartyName: [
    'customer name', 'client name', 'debtor name', 'vendor name', 'supplier name', 'counterparty',
    'vendor', 'customer', 'supplier', 'razon social', 'nombre cliente', 'nombre proveedor',
  ],
  counterpartyTaxId: [
    'tax id', 'vat id', 'nif', 'cif', 'debtor tax id', 'customer tax id', 'client tax id', 'supplier tax id', 'vendor tax id', 'customer nif', 'supplier nif',
    'vat number', 'ust idnr', 'nip', 'partita iva', 'siret',
  ],
  officeId: ['office id', 'gestoria id', 'firm id', 'practice id', 'despacho id'],
  issueDate: [
    'issue date', 'invoice date', 'invoice issue date', 'bill date', 'po date', 'order date',
    'created at', 'po created at', 'fecha emision', 'fecha factura', 'rechnungsdatum', 'data fattura',
  ],
  invoiceReceivedDate: [
    'invoice receipt date', 'invoice received date', 'invoice received at', 'received at',
    'fecha recepcion factura',
  ],
  deliveryDate: [
    'delivery date', 'goods receipt date', 'goods or service receipt date', 'goods received at',
    'delivered at', 'receipt date', 'service date', 'fecha entrega', 'fecha recepcion mercancia',
    'wareneingangsdatum',
  ],
  acceptanceDate: ['acceptance date', 'verified date', 'fecha aceptacion', 'fecha conformidad'],
  dueDate: ['due date', 'payment due date', 'contractual due date', 'vencimiento', 'fecha vencimiento'],
  approvedDate: ['approved at', 'approved date', 'approval date', 'fecha aprobacion'],
  blockedDate: ['blocked at', 'block date', 'fecha bloqueo'],
  reworkDate: ['rework at', 'edited at', 'correction date', 'fecha correccion'],
  // Strictly separate bank value date, settlement date, and accounting posting date
  bankValueDate: [
    'bank value date', 'value date', 'funds received date', 'fecha valor', 'valutadatum',
  ],
  settlementValueDate: [
    'payment date', 'paid at', 'paid date', 'settlement date', 'fecha cobro', 'fecha pago',
  ],
  postingDate: ['posting date', 'accounting date', 'fecha contable', 'buchungsdatum'],
  grossAmount: [
    'gross amount', 'total amount', 'total', 'invoice total', 'amount', 'paid amount', 'gross',
    'payment total', 'importe total', 'brutto', 'totale',
  ],
  allocatedAmount: [
    'allocated amount', 'allocation amount', 'applied amount', 'remittance amount', 'importe aplicado',
  ],
  allocationsSpec: [
    'allocations', 'allocations spec', 'invoice allocations', 'payment allocations', 'remittance allocations',
  ],
  netAmount: ['net amount', 'net', 'base imponible', 'importe neto', 'netto', 'subtotal'],
  taxAmount: ['tax amount', 'vat amount', 'iva', 'tax', 'mwst'],
  irpfAmount: ['irpf', 'withholding amount', 'retencion irpf'],
  poCeilingAmount: ['po amount', 'po total', 'order amount', 'authorized amount', 'contract ceiling'],
  quantityOrdered: ['qty ordered', 'ordered qty', 'cantidad pedida'],
  quantityReceived: ['qty received', 'delivered qty', 'cantidad recibida'],
  quantityBilled: ['qty billed', 'billed qty', 'invoiced qty', 'cantidad facturada'],
  unitPrice: ['unit price', 'po unit price', 'precio unitario'],
  billedUnitPrice: ['billed unit price', 'invoice unit price', 'precio facturado'],
  currency: ['currency', 'moneda', 'divisa', 'valuta', 'waluta'],
  orderRef: ['order ref', 'order id', 'sales order ref', 'po ref', 'po id', 'purchase order id', 'pedido'],
  deliveryRef: ['delivery ref', 'delivery id', 'receipt ref', 'receipt id', 'grn id', 'albaran'],
  invoiceRefs: ['invoice ref', 'invoice refs', 'invoice number', 'target invoice', 'facturas'],
  originalInvoiceRef: ['original invoice', 'original invoice id', 'rectifies', 'factura rectificada'],
  contractRef: ['contract ref', 'contract id', 'agreement id', 'contrato'],
  paymentTermsDays: ['payment terms', 'payment terms days', 'terms days', 'plazo pago', 'dias pago'],
  earlyDiscountPct: ['early discount pct', 'discount pct', 'pronto pago pct'],
  earlyDiscountDays: ['early discount days', 'discount window days', 'dias pronto pago'],
  contractInterestPct: ['contract interest pct', 'contractual interest rate', 'agreed rate'],
  jurisdiction: ['jurisdiction', 'country', 'transaction country', 'pais'],
  governingLaw: ['governing law', 'applicable law', 'ley aplicable'],
  debtorType: ['debtor type', 'counterparty type', 'entity type', 'tipo deudor'],
  performanceConfirmed: ['creditor performance confirmed', 'performance confirmed', 'delivery confirmed', 'cumplimiento confirmado'],
  paymentInstrumentRegime: ['payment instrument', 'payment instrument regime', 'medio pago'],
  paymentEventType: ['event type', 'payment event type', 'settlement status', 'tipo evento'],
  approverId: ['approver', 'approver id', 'aprobador', 'resource', 'owner'],
  channel: ['channel', 'canal', 'business unit', 'department', 'departamento'],
  reworkCount: ['rework count', 'edits count', 'touches', 'manual edits', 'retrabajos'],
  approvalThreshold: ['approval limit', 'approval threshold', 'limite aprobacion'],
});

export function parseCsvSafe(rawText) {
  const clean = String(rawText ?? '').replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { ok: false, error: 'EMPTY_FILE', head: [], rows: [], delimiter: ',' };
  if (lines.length === 1) {
    const delim = ['\t', ';', ','].sort((a, b) => splitLine(lines[0], b).length - splitLine(lines[0], a).length)[0];
    return { ok: true, delimiter: delim, head: splitLine(lines[0], delim), rows: [], truncated: false, blankLines: 0, raggedRows: 0 };
  }
  const parsed = readDelimited(clean);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error || 'PARSE_ERROR', head: [], rows: [], delimiter: ',' };
  }
  return parsed;
}

export function profileDataset({ sourceId, filename, rawText, explicitRole = null, tenantId = 'default', consentGranted = true }) {
  const artifact = createSourceArtifact({ sourceId, filename, rawText, tenantId, consentGranted });
  const parsed = parseCsvSafe(rawText);
  if (!parsed.ok) {
    return {
      sourceId,
      filename,
      artifact,
      parseOk: false,
      parseError: parsed.error,
      datasetRole: explicitRole || DATASET_ROLES.UNKNOWN,
      rowCount: 0,
      columns: [],
      mappingProposals: [],
      dateConventionSuggestion: 'AMBIGUOUS',
      decimalConventionSuggestion: 'AMBIGUOUS',
      formulaWarnings: 0,
    };
  }

  const normalizedHead = parsed.head.map(normalizeHeader);
  const inferredRole = explicitRole || inferDatasetRole(filename, normalizedHead);
  const reverseDict = new Map();
  for (const [canonicalField, aliases] of Object.entries(FIELD_SYNONYMS)) {
    for (const a of aliases) {
      const k = normalizeHeader(a);
      if (!reverseDict.has(k)) reverseDict.set(k, canonicalField);
    }
  }
  // Role-aware primary-key vs foreign-key disambiguation
  if (inferredRole === DATASET_ROLES.AR_PAYMENTS) {
    for (const k of ['invoice number', 'invoice id', 'invoice no', 'invoice ref', 'invoice refs']) {
      reverseDict.set(k, 'invoiceRefs');
    }
  }
  if (
    inferredRole === DATASET_ROLES.SUPPLIER_INVOICES ||
    inferredRole === DATASET_ROLES.SALES_INVOICES ||
    inferredRole === DATASET_ROLES.DELIVERIES
  ) {
    for (const k of ['po number', 'po id', 'purchase order', 'order id', 'sales order id']) {
      reverseDict.set(k, 'orderRef');
    }
  }
  if (inferredRole === DATASET_ROLES.SALES_INVOICES || inferredRole === DATASET_ROLES.SUPPLIER_INVOICES) {
    for (const k of ['delivery id', 'receipt id', 'grn id']) {
      reverseDict.set(k, 'deliveryRef');
    }
  }

  let formulaWarnings = 0;
  let dmyOnly = 0;
  let mdyOnly = 0;
  let isoCount = 0;
  let commaDecimalCount = 0;
  let dotDecimalCount = 0;

  const colStats = parsed.head.map((headerName, colIdx) => {
    const norm = normalizedHead[colIdx];
    let nonEmpty = 0;
    const distinct = new Set();
    const samples = [];

    for (const r of parsed.rows) {
      const val = r.cells[colIdx] ?? '';
      if (val !== '') {
        nonEmpty++;
        if (distinct.size < 200) distinct.add(val);
        if (samples.length < 5) samples.push(val);
        if (/^[=+\-@\t\r]/.test(val) && !/^-[0-9]+([.,][0-9]+)?$/.test(val)) {
          formulaWarnings++;
        }
        const dr = dateReadings(val);
        if (dr.ISO) isoCount++;
        else {
          if (dr.DMY && !dr.MDY) dmyOnly++;
          if (dr.MDY && !dr.DMY) mdyOnly++;
        }
        if (/^-?\d{1,3}(\.\d{3})*,\d{1,4}$/.test(val) || /^-?\d+,\d{1,4}$/.test(val)) commaDecimalCount++;
        else if (/^-?\d+\.\d{1,2}$/.test(val) || /^-?\d+\.\d{3,4}$/.test(val)) dotDecimalCount++;
      }
    }

    const exactField = reverseDict.get(norm) ?? null;
    let partialField = null;
    if (!exactField) {
      for (const [alias, target] of reverseDict.entries()) {
        if (alias.length >= 5 && (norm.includes(alias) || alias.includes(norm))) {
          partialField = target;
          break;
        }
      }
    }

    const mappedTo = exactField || partialField;
    return {
      header: headerName,
      normalizedHeader: norm,
      index: colIdx,
      nonEmptyCount: nonEmpty,
      nullPct: parsed.rows.length ? Math.round(((parsed.rows.length - nonEmpty) / parsed.rows.length) * 100) : 0,
      distinctSampleCount: distinct.size,
      samples,
      proposedCanonicalField: mappedTo,
      mappingStatus: exactField
        ? 'AUTO_CONFIRMED'
        : partialField
          ? 'AMBIGUOUS_NEEDS_CONFIRMATION'
          : 'UNMAPPED_OPTIONAL',
      confidence: exactField
        ? CONFIDENCE_LEVEL.HIGH_DETERMINISTIC
        : partialField
          ? CONFIDENCE_LEVEL.LOW_HEURISTIC
          : CONFIDENCE_LEVEL.AMBIGUOUS_REQUIRES_REVIEW,
    };
  });


  const dateConventionSuggestion =
    isoCount > 0 && dmyOnly === 0 && mdyOnly === 0
      ? 'ISO'
      : dmyOnly > 0 && mdyOnly === 0
        ? 'DMY'
        : mdyOnly > 0 && dmyOnly === 0
          ? 'MDY'
          : 'ISO';

  const decimalConventionSuggestion =
    commaDecimalCount > dotDecimalCount
      ? 'SPANISH_COMMA'
      : dotDecimalCount > 0
        ? 'STRICT_ISO_DOT'
        : 'AUTO';

  return {
    sourceId,
    filename,
    artifact,
    parseOk: true,
    delimiter: parsed.delimiter,
    datasetRole: inferredRole,
    rowCount: parsed.rows.length,
    raggedRows: parsed.raggedRows,
    truncated: parsed.truncated,
    columns: colStats,
    mappingProposals: colStats.map((c) => ({
      sourceColumn: c.header,
      canonicalField: c.proposedCanonicalField,
      status: c.mappingStatus,
      confidence: c.confidence,
    })),
    dateConventionSuggestion,
    decimalConventionSuggestion,
    formulaWarnings,
  };
}

function inferDatasetRole(filename, normalizedHeaders) {
  const fn = String(filename || '').toLowerCase();
  const hSet = new Set(normalizedHeaders);
  if (fn.includes('contract')) return DATASET_ROLES.CONTRACTS;
  if (fn.includes('purchase') || fn.includes('po_') || hSet.has('po amount') || hSet.has('po total') || hSet.has('qty received')) {
    return DATASET_ROLES.PURCHASE_ORDERS_RECEIPTS;
  }
  if (fn.includes('ap_') || fn.includes('supplier') || fn.includes('vendor') || hSet.has('supplier name') || hSet.has('vendor name')) {
    return DATASET_ROLES.SUPPLIER_INVOICES;
  }
  if (fn.includes('collection') || fn.includes('payment') || hSet.has('payment id') || hSet.has('bank value date')) {
    return DATASET_ROLES.AR_PAYMENTS;
  }
  if (fn.includes('deliver') || hSet.has('delivery id')) return DATASET_ROLES.DELIVERIES;
  if (fn.includes('sales_order') || hSet.has('sales order id')) return DATASET_ROLES.SALES_ORDERS;
  if (fn.includes('invoice') || hSet.has('invoice id') || hSet.has('invoice number')) return DATASET_ROLES.SALES_INVOICES;
  return DATASET_ROLES.UNKNOWN;
}

export function extractMappedRow(cells, columnProfiles, overrides = {}) {
  const out = {};
  for (const col of columnProfiles) {
    const targetField = overrides[col.header] ?? col.proposedCanonicalField;
    if (!targetField) continue;
    const rawVal = cells[col.index];
    if (rawVal !== undefined && rawVal !== '' && out[targetField] === undefined) {
      out[targetField] = rawVal;
    }
  }
  return out;
}
