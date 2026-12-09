// Explicit zero-guess CSV/TSV intake & mapper for local Spanish Gestoría uploads.

import { sha256 } from '../loop/sha256.js';
import { readDelimited, splitLine } from '../loop/ledger.js';
import { parseIsoDateStrict } from './dates.js';
import { parseRatePctToMicros, parseStrictMonetaryToCents } from './rational.js';

export { readDelimited, splitLine };

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

// Neutralize spreadsheet formula payloads for CSV export safety (OWASP CSV Injection defense).
export function neutralizeCsvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) {
    return "'" + s;
  }
  return s;
}

export function detectFormulaInjection(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!s) return false;
  return FORMULA_PREFIX.test(s) && !/^-\d+(?:[.,]\d+)?$/.test(s);
}

const DEFAULT_INVOICE_ALIASES = {
  office_id: ['office_id', 'despacho_id', 'gestoria_id'],
  end_client_id: ['end_client_id', 'cliente_id', 'client_id', 'empresa_id'],
  invoice_id: ['invoice_id', 'id_factura'],
  invoice_number: ['invoice_number', 'numero_factura', 'num_factura', 'factura'],
  invoice_issue_date: ['invoice_issue_date', 'fecha_emision', 'fecha_factura'],
  invoice_receipt_date: ['invoice_receipt_date', 'fecha_recepcion_factura'],
  goods_or_service_receipt_date: ['goods_or_service_receipt_date', 'fecha_entrega', 'fecha_prestacion_servicio', 'delivery_date'],
  acceptance_date: ['acceptance_date', 'fecha_aceptacion'],
  acceptance_procedure_required: ['acceptance_procedure_required', 'requiere_aceptacion'],
  contractual_due_date: ['contractual_due_date', 'fecha_vencimiento_pactada', 'vencimiento'],
  contractual_payment_terms_days: ['contractual_payment_terms_days', 'plazo_pago_dias'],
  due_date_source: ['due_date_source', 'origen_vencimiento'],
  creditor_id: ['creditor_id', 'acreedor_id'],
  debtor_id: ['debtor_id', 'deudor_id', 'cliente_final_id'],
  debtor_type: ['debtor_type', 'tipo_deudor'],
  transaction_type: ['transaction_type', 'tipo_operacion'],
  creditor_country: ['creditor_country', 'pais_acreedor'],
  debtor_country: ['debtor_country', 'pais_deudor'],
  applicable_law: ['applicable_law', 'ley_aplicable'],
  currency: ['currency', 'moneda', 'divisa'],
  invoice_amount: ['invoice_amount', 'importe_total', 'total_factura', 'amount'],
  invoice_amount_cents: ['invoice_amount_cents'],
  tax_amount: ['tax_amount', 'iva', 'importe_iva'],
  tax_amount_cents: ['tax_amount_cents'],
  irpf_withheld: ['irpf_withheld', 'retencion_irpf'],
  irpf_withheld_cents: ['irpf_withheld_cents'],
  contractual_interest_status: ['contractual_interest_status', 'estado_interes_contractual'],
  contractual_interest_rate_pct: ['contractual_interest_rate_pct', 'interes_contractual_pct'],
  contract_review_status: ['contract_review_status'],
  is_periodic_grouped_invoice: ['is_periodic_grouped_invoice', 'factura_recapitulativa'],
  payment_instrument_regime: ['payment_instrument_regime', 'instrumento_pago'],
  performance_status: ['performance_status', 'estado_cumplimiento_acreedor'],
  dispute_status: ['dispute_status', 'estado_disputa'],
  insolvency_status: ['insolvency_status', 'estado_concursal'],
  debt_unit_ref: ['debt_unit_ref', 'unidad_deuda_ref'],
};

const DEFAULT_PAYMENT_ALIASES = {
  payment_event_id: ['payment_event_id', 'cobro_id', 'movimiento_id'],
  invoice_reference: ['invoice_reference', 'invoice_id', 'numero_factura', 'referencia_factura', 'factura'],
  payment_amount: ['payment_amount', 'importe_cobro', 'importe'],
  payment_amount_cents: ['payment_amount_cents'],
  payment_date: ['payment_date', 'fecha_cobro', 'fecha_pago'],
  value_date: ['value_date', 'fecha_valor', 'fecha_valor_banco'],
  payment_currency: ['payment_currency', 'moneda', 'currency'],
  allocation_evidence: ['allocation_evidence', 'evidencia_imputacion'],
  payment_source_reference: ['payment_source_reference', 'referencia_bancaria'],
  reversal_status: ['reversal_status', 'estado_devolucion'],
};

function resolveHeaderIndex(headers, aliases, explicitMap = {}) {
  const lower = headers.map((h) => String(h || '').trim().toLowerCase());
  const out = {};
  for (const [canonical, list] of Object.entries(aliases)) {
    const custom = explicitMap[canonical];
    if (custom !== undefined && custom !== null) {
      const idx = lower.indexOf(String(custom).trim().toLowerCase());
      if (idx !== -1) { out[canonical] = idx; continue; }
    }
    for (const candidate of list) {
      const idx = lower.indexOf(candidate.toLowerCase());
      if (idx !== -1) { out[canonical] = idx; break; }
    }
  }
  return out;
}

function parseBool(v, fallback = false) {
  if (v === undefined || v === null || v === '') return fallback;
  const s = String(v).trim().toLowerCase();
  if (['true', '1', 'yes', 'si', 'sí'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  return fallback;
}

function normalizeDateCell(raw) {
  if (!raw || !String(raw).trim()) return null;
  const s = String(raw).trim();
  const iso = parseIsoDateStrict(s);
  if (iso.ok) return iso.iso;
  // Support explicit DD/MM/YYYY Spanish format only when unambiguous 4-digit year with slashes
  const es = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (es) {
    const cand = `${es[3]}-${es[2]}-${es[1]}`;
    const check = parseIsoDateStrict(cand);
    if (check.ok) return check.iso;
  }
  return s; // Preserve raw invalid date so Stage 1 fails cleanly with REJ_INVALID_CALENDAR_DATE
}

function parseTable(text) {
  const cleaned = String(text ?? '').replace(/^\uFEFF/, '');
  const all = cleaned.split(/\r?\n/);
  const isBlank = (l) => !l.trim();
  let lo = 0;
  let hi = all.length;
  while (lo < hi && isBlank(all[lo])) lo++;
  while (hi > lo && isBlank(all[hi - 1])) hi--;
  const lines = all.slice(lo, hi);
  if (lines.length === 0) return { headers: [], rows: [], errors: [] };
  if (lines.length === 1) {
    const d = ['\t', ';', ','].map((c) => [c, splitLine(lines[0], c).length]).sort((a, b) => b[1] - a[1])[0][0];
    return { headers: splitLine(lines[0], d), rows: [], errors: [] };
  }
  const r = readDelimited(cleaned);
  if (!r.ok) return { headers: [], rows: [], errors: [r.error] };
  const errors = [];
  if (r.raggedRows > 0) errors.push(`RAGGED_ROWS:${r.raggedRows}`);
  if (r.truncated) errors.push('TRUNCATED_MAX_ROWS');
  return { headers: r.head, rows: r.rows.map((x) => x.cells), errors };
}

export function detectCsvMappingSuggestions(headers) {
  return {
    invoiceMapping: resolveHeaderIndex(headers, DEFAULT_INVOICE_ALIASES),
    paymentMapping: resolveHeaderIndex(headers, DEFAULT_PAYMENT_ALIASES),
  };
}

export function parseAndMapEntitlementCsv({
  invoicesCsvText = '',
  paymentsCsvText = '',
  adjustmentsCsvText = '',
  options = {},
}) {
  const tStart = Date.now();
  const decimalProfile = options.decimalProfile || 'STRICT_ISO_DOT';
  const officeIdDefault = options.office_id || 'OFF-LOCAL-01';
  const officeCountryDefault = options.office_physical_country || 'ES';
  const endClientDefault = options.end_client_id || 'CLI-LOCAL-01';
  const cutoffDate = options.calculation_cutoff_date || '2026-12-31';

  const parsedInv = invoicesCsvText && String(invoicesCsvText).trim() ? parseTable(invoicesCsvText) : { headers: [], rows: [], errors: [] };
  const tMapStart = Date.now();
  const invIdx = resolveHeaderIndex(parsedInv.headers, DEFAULT_INVOICE_ALIASES, options.invoiceColumnMap);
  const formulaWarnings = [];

  const val = (row, idxMap, key) => {
    const i = idxMap[key];
    return i === undefined ? undefined : row[i];
  };

  const invoices = parsedInv.rows.map((row, rowIndex) => {
    row.forEach((cell, colIdx) => {
      if (detectFormulaInjection(cell)) {
        formulaWarnings.push({ source: 'INVOICES', row: rowIndex + 2, column: parsedInv.headers[colIdx] || colIdx, neutralized: neutralizeCsvCell(cell) });
      }
    });
    const invId = val(row, invIdx, 'invoice_id') || val(row, invIdx, 'invoice_number') || `ROW-${rowIndex + 1}`;
    const rawCents = val(row, invIdx, 'invoice_amount_cents');
    const rawAmt = val(row, invIdx, 'invoice_amount');
    let parsedAmt = { ok: false, cents: null };
    if (rawCents !== undefined && rawCents !== '') {
      parsedAmt = /^-?\d+$/.test(String(rawCents).trim())
        ? { ok: true, cents: BigInt(String(rawCents).trim()) }
        : { ok: false, error: 'REJ_AMBIGUOUS_DECIMAL_SEPARATOR' };
    } else if (rawAmt !== undefined) {
      parsedAmt = parseStrictMonetaryToCents(rawAmt, decimalProfile);
    }

    const rawTaxCents = val(row, invIdx, 'tax_amount_cents');
    const rawTax = val(row, invIdx, 'tax_amount');
    const parsedTax = rawTaxCents ? (/^-?\d+$/.test(String(rawTaxCents).trim()) ? { ok: true, cents: BigInt(String(rawTaxCents).trim()) } : { ok: false })
      : (rawTax !== undefined && rawTax !== '' ? parseStrictMonetaryToCents(rawTax, decimalProfile) : { ok: true, cents: 0n });

    const rawIrpfCents = val(row, invIdx, 'irpf_withheld_cents');
    const rawIrpf = val(row, invIdx, 'irpf_withheld');
    const parsedIrpf = rawIrpfCents ? (/^-?\d+$/.test(String(rawIrpfCents).trim()) ? { ok: true, cents: BigInt(String(rawIrpfCents).trim()) } : { ok: false })
      : (rawIrpf !== undefined && rawIrpf !== '' ? parseStrictMonetaryToCents(rawIrpf, decimalProfile) : { ok: true, cents: 0n });

    const contractRateRaw = val(row, invIdx, 'contractual_interest_rate_pct');
    const contractRateParsed = contractRateRaw ? parseRatePctToMicros(contractRateRaw) : null;
    const rawTermsDays = val(row, invIdx, 'contractual_payment_terms_days');
    return {
      office_id: val(row, invIdx, 'office_id') || officeIdDefault,
      end_client_id: val(row, invIdx, 'end_client_id') || endClientDefault,
      invoice_id: String(invId).trim(),
      invoice_number: String(val(row, invIdx, 'invoice_number') || invId).trim(),
      invoice_issue_date: normalizeDateCell(val(row, invIdx, 'invoice_issue_date')),
      invoice_receipt_date: normalizeDateCell(val(row, invIdx, 'invoice_receipt_date')),
      goods_or_service_receipt_date: normalizeDateCell(val(row, invIdx, 'goods_or_service_receipt_date')),
      acceptance_procedure_required: parseBool(val(row, invIdx, 'acceptance_procedure_required'), false),
      acceptance_date: normalizeDateCell(val(row, invIdx, 'acceptance_date')),
      contractual_due_date: normalizeDateCell(val(row, invIdx, 'contractual_due_date')),
      contractual_payment_terms_days: rawTermsDays ? Number(rawTermsDays) : null,
      due_date_source: val(row, invIdx, 'due_date_source') || 'NONE',
      creditor_id: val(row, invIdx, 'creditor_id') || val(row, invIdx, 'end_client_id') || endClientDefault,
      debtor_id: val(row, invIdx, 'debtor_id') || 'DEB-UNKNOWN',
      debtor_type: val(row, invIdx, 'debtor_type') || 'PRIVATE_B2B',
      transaction_type: val(row, invIdx, 'transaction_type') || 'GOODS_DELIVERY',
      creditor_country: (val(row, invIdx, 'creditor_country') || 'ES').trim().toUpperCase(),
      debtor_country: (val(row, invIdx, 'debtor_country') || 'ES').trim().toUpperCase(),
      applicable_law: (val(row, invIdx, 'applicable_law') || 'UNCERTAIN').trim().toUpperCase(),
      currency: (val(row, invIdx, 'currency') || 'EUR').trim().toUpperCase(),
      invoice_amount_cents: parsedAmt.ok ? parsedAmt.cents : null,
      raw_amount_string: rawAmt !== undefined ? String(rawAmt) : undefined,
      tax_amount_cents: parsedTax.ok ? parsedTax.cents : 0n,
      irpf_withheld_cents: parsedIrpf.ok ? parsedIrpf.cents : 0n,
      contractual_interest_status: val(row, invIdx, 'contractual_interest_status') || 'UNKNOWN',
      contractual_interest_rate_pct: contractRateParsed?.ok ? String(contractRateRaw).trim() : null,
      contract_review_status: val(row, invIdx, 'contract_review_status') || 'NONE',
      is_periodic_grouped_invoice: parseBool(val(row, invIdx, 'is_periodic_grouped_invoice'), false),
      payment_instrument_regime: val(row, invIdx, 'payment_instrument_regime') || 'STANDARD_TRANSFER',
      performance_status: val(row, invIdx, 'performance_status') || 'CREDITOR_PERFORMANCE_NOT_CONFIRMED',
      dispute_status: val(row, invIdx, 'dispute_status') || 'NONE',
      insolvency_status: val(row, invIdx, 'insolvency_status') || 'NONE',
      debt_unit_ref: val(row, invIdx, 'debt_unit_ref') || String(invId).trim(),
      source_file_id: options.invoicesSourceName || 'UPLOADED_INVOICES.csv',
    };
  });

  const paymentSupplied = typeof paymentsCsvText === 'string' && paymentsCsvText.trim().length > 0;
  const parsedPay = paymentSupplied ? parseTable(paymentsCsvText) : { headers: [], rows: [], errors: [] };
  const payIdx = resolveHeaderIndex(parsedPay.headers, DEFAULT_PAYMENT_ALIASES, options.paymentColumnMap);
  const payments = parsedPay.rows.map((row, rowIndex) => {
    row.forEach((cell, colIdx) => {
      if (detectFormulaInjection(cell)) {
        formulaWarnings.push({ source: 'PAYMENTS', row: rowIndex + 2, column: parsedPay.headers[colIdx] || colIdx, neutralized: neutralizeCsvCell(cell) });
      }
    });
    const rawCents = val(row, payIdx, 'payment_amount_cents');
    const rawAmt = val(row, payIdx, 'payment_amount');
    const parsedAmt = rawCents ? (/^-?\d+$/.test(String(rawCents).trim()) ? { ok: true, cents: BigInt(String(rawCents).trim()) } : { ok: false })
      : (rawAmt !== undefined ? parseStrictMonetaryToCents(rawAmt, decimalProfile) : { ok: false });
    const payDate = normalizeDateCell(val(row, payIdx, 'payment_date'));
    const valDate = normalizeDateCell(val(row, payIdx, 'value_date')) || payDate;
    return {
      payment_event_id: val(row, payIdx, 'payment_event_id') || `PAY-ROW-${rowIndex + 1}`,
      invoice_reference: String(val(row, payIdx, 'invoice_reference') || '').trim(),
      payment_amount_cents: parsedAmt.ok ? parsedAmt.cents : null,
      raw_amount_string: rawAmt !== undefined ? String(rawAmt) : undefined,
      payment_date: payDate || valDate,
      value_date: valDate,
      payment_currency: (val(row, payIdx, 'payment_currency') || 'EUR').trim().toUpperCase(),
      allocation_evidence: val(row, payIdx, 'allocation_evidence') || (val(row, payIdx, 'invoice_reference') ? 'EXPLICIT_INVOICE_REF' : 'UNALLOCATED_AMBIGUOUS'),
      payment_source_reference: val(row, payIdx, 'payment_source_reference') || `CSV_PAY_${rowIndex + 1}`,
      reversal_status: val(row, payIdx, 'reversal_status') || 'NONE',
    };
  });

  const adjustments = [];
  const adjErrors = [];
  if (adjustmentsCsvText && String(adjustmentsCsvText).trim()) {
    const parsedAdj = parseTable(adjustmentsCsvText);
    adjErrors.push(...parsedAdj.errors);
    const headersLower = parsedAdj.headers.map((h) => String(h).trim().toLowerCase());
    const idx = (name) => headersLower.indexOf(name);
    for (let r = 0; r < parsedAdj.rows.length; r++) {
      const row = parsedAdj.rows[r];
      row.forEach((cell, colIdx) => {
        if (detectFormulaInjection(cell)) {
          formulaWarnings.push({ source: 'ADJUSTMENTS', row: r + 2, column: parsedAdj.headers[colIdx] || colIdx, neutralized: neutralizeCsvCell(cell) });
        }
      });
      const invRef = row[idx('invoice_reference')] || '';
      const rawCents = row[idx('adjustment_amount_cents')] || row[idx('credit_note_amount_cents')] || row[idx('offset_amount_cents')];
      const rawAmt = row[idx('adjustment_amount')] || row[idx('credit_note_amount')] || row[idx('offset_amount')] || '0';
      const parsedAmt = rawCents && /^-?\d+$/.test(String(rawCents).trim())
        ? { ok: true, cents: BigInt(String(rawCents).trim()) }
        : parseStrictMonetaryToCents(rawAmt, decimalProfile);
      const adjDate = normalizeDateCell(row[idx('adjustment_date')] || row[idx('credit_note_date')] || row[idx('offset_date')]);
      const kind = (row[idx('adjustment_kind')] || 'CREDIT_NOTE').trim().toUpperCase();
      if (kind === 'OFFSET') {
        adjustments.push({
          offset_id: row[idx('adjustment_id')] || `OFF-${r + 1}`,
          invoice_reference: invRef,
          offset_amount_cents: parsedAmt.ok ? parsedAmt.cents : 0n,
          offset_date: adjDate,
          adjustment_source_reference: row[idx('adjustment_source_reference')] || `ADJ-ROW-${r + 1}`,
        });
      } else {
        adjustments.push({
          credit_note_id: row[idx('adjustment_id')] || `CN-${r + 1}`,
          invoice_reference: invRef,
          credit_note_amount_cents: parsedAmt.ok ? parsedAmt.cents : 0n,
          credit_note_date: adjDate,
          adjustment_reason: row[idx('adjustment_reason')] || 'UNKNOWN',
          adjustment_source_reference: row[idx('adjustment_source_reference')] || `ADJ-ROW-${r + 1}`,
        });
      }
    }
  }

  const tEnd = Date.now();
  const digest = sha256(`${invoicesCsvText}|${paymentsCsvText}|${adjustmentsCsvText}`);

  return {
    dataset: {
      office_id: officeIdDefault,
      office_physical_country: officeCountryDefault,
      end_client_id: endClientDefault,
      calculation_cutoff_date: cutoffDate,
      consent_granted: Boolean(options.consent_granted),
      registration_required: false,
      observation_window: options.observation_window || { start: '2026-01-01', end: '2026-12-31', complete_12m: Boolean(options.complete_12m) },
      payment_dataset_supplied: paymentSupplied,
      invoices,
      payments,
      adjustments,
      contract_terms: [],
    },
    intake_telemetry: {
      file_selection_load_ms: tMapStart - tStart,
      data_mapping_ms: tEnd - tMapStart,
      input_sha256: digest,
      invoices_detected_columns: invIdx,
      payments_detected_columns: payIdx,
      formula_injection_neutralized_count: formulaWarnings.length,
      formula_warnings: formulaWarnings,
      csv_parse_errors: [...parsedInv.errors, ...parsedPay.errors, ...adjErrors],
    },
  };
}
