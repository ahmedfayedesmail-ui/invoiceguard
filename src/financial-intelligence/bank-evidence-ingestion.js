// InvoiceGuard Bank & Documentary Evidence Ingestion Layer (Pure Isomorphic ES2022+)
// Cycle 2.2.1: Bank Evidence Semantic & Allocation Integrity
//
// Security & Integrity Guarantees:
// 1. Zero external network calls (works identically in Node and connect-src 'none' browsers).
// 2. Recalculates SHA-256 directly from actual rawText source content.
// 3. Computes canonical row hashes & transaction fingerprints per parsed row.
// 4. Parses monetary values strictly via currency-aware BigInt parseMoneyToMinor (zero floats; 0/2/3/4 decimals).
// 5. Fail-closed bank account authorization: never defaults missing allowlist to authorized,
//    distinguishes ACCOUNT_AUTHORITY_VERIFIED / ACCOUNT_USER_ATTESTED / ACCOUNT_AUTHORITY_UNVERIFIED / ACCOUNT_NOT_AUTHORIZED,
//    and blocks caller-supplied allowlist overrides of trusted tenant configuration.
// 6. Strict bank date semantics: never substitutes posting/booking/transaction/initiation/settlement dates
//    for bank value date; quarantines ambiguous generic date columns until explicitly confirmed.
// 7. Strict currency integrity: never defaults missing bank currency to tenant baseCurrency.
// 8. Exact BigInt allocation conservation & encapsulated private registry state.

import { sha256 } from '../loop/sha256.js';
import { canonicalJsonStringify, createSourceArtifact } from '../evidence/provenance.js';
import { normalizeHeader, parseCsvSafe } from '../data/profiler-mapper.js';
import { dateReadings } from '../loop/ledger.js';
import {
  ACCOUNT_AUTHORITY_STATE,
  assertDataConsent,
  DATE_SEMANTIC_ROLE,
  IDENTITY_ASSURANCE_LEVEL,
  normalizeCurrency,
  parseMoneyToMinor,
  SOURCE_AUTHENTICITY_STATE,
} from '../platform/contracts.js';
import {
  isBrowserLikeRuntime,
  isTrustedProvisioningAuthority,
  PROOF_PURPOSE,
  TrustedProviderKeyRegistry,
  verifyAccountOwnershipProof,
  verifyBankOriginProof,
} from '../security/crypto-verifier.js';

export { ACCOUNT_AUTHORITY_STATE, SOURCE_AUTHENTICITY_STATE };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

const BANK_COL_SYNONYMS = Object.freeze({
  transactionId: [
    'tx id', 'transaction id', 'bank tx id', 'bank transaction id', 'entry id',
    'fitid', 'reference', 'ref', 'tx ref', 'payment id', 'id',
  ],
  accountId: [
    'account id', 'bank account id', 'iban', 'account', 'account number',
    'bank account', 'cuenta', 'iban cuenta',
  ],
  valueDate: [
    'value date', 'bank value date', 'fecha valor', 'valutadatum', 'funds received date',
  ],
  postingDate: [
    'posting date', 'accounting date', 'fecha contable', 'buchungsdatum', 'booking date', 'fecha asiento',
  ],
  transactionDate: [
    'transaction date', 'tx date', 'fecha operacion',
  ],
  paymentInitiationDate: [
    'payment initiation date', 'initiation date', 'execution date', 'requested execution date', 'fecha orden',
  ],
  settlementDate: [
    'settlement date', 'fecha liquidacion',
  ],
  genericDate: [
    'date', 'fecha', 'payment date',
  ],
  amount: ['amount', 'credit amount', 'gross amount', 'importe', 'net amount', 'total', 'valor'],
  currency: ['currency', 'ccy', 'divisa', 'moneda', 'valuta'],
  counterparty: [
    'counterparty', 'counterparty name', 'payer', 'payee', 'beneficiary',
    'remitter', 'customer', 'customer name', 'vendor', 'razon social', 'nombre',
  ],
  remittanceInfo: [
    'remittance info', 'remittance', 'description', 'memo', 'concept', 'concepto',
    'invoice ref', 'invoice refs', 'payment ref', 'details', 'reference text',
  ],
  direction: ['direction', 'dc', 'credit debit', 'credit_debit', 'type', 'cr dr'],
  legalEntityId: ['legal entity id', 'entity id', 'company id', 'sociedad'],
  evidenceType: ['evidence type', 'record type', 'doc type', 'tipo'],
  actionId: ['action id', 'bound action id'],
  findingId: ['finding id', 'bound finding id'],
});

function makeErr(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function isValidIsoDate(val) {
  if (typeof val !== 'string' || !ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeDateString(rawVal, dateOrder = 'ISO') {
  const s = String(rawVal ?? '').trim();
  if (!s) return null;
  if (isValidIsoDate(s)) return s;
  const readings = dateReadings(s);
  if (!readings || readings.length === 0) return null;
  if (readings.length === 1) return readings[0].iso;
  if (dateOrder === 'DMY') {
    const dmy = readings.find((r) => r.order === 'DMY');
    if (dmy) return dmy.iso;
  }
  if (dateOrder === 'MDY') {
    const mdy = readings.find((r) => r.order === 'MDY');
    if (mdy) return mdy.iso;
  }
  return null;
}

function toRowObject(rowItem, headers) {
  if (rowItem && Array.isArray(rowItem.cells)) {
    const obj = {};
    for (let idx = 0; idx < headers.length; idx++) {
      obj[headers[idx]] = rowItem.cells[idx] ?? '';
    }
    return { rawRow: obj, rowNumber: rowItem.lineNo || null };
  }
  return { rawRow: rowItem || {}, rowNumber: null };
}

function resolveColumns(headers) {
  const resolved = {};
  const normalized = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  for (const [field, synonyms] of Object.entries(BANK_COL_SYNONYMS)) {
    for (const syn of synonyms) {
      const hit = normalized.find((h) => h.norm === syn);
      if (hit) {
        resolved[field] = hit.raw;
        break;
      }
    }
  }
  return resolved;
}

export function normalizeBankAccountId(accountId) {
  return String(accountId ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function computeCanonicalRowHash({ sourceId, sourceSha256, rowNumber, rawRow }) {
  return sha256(
    canonicalJsonStringify({
      sourceId: String(sourceId),
      sourceSha256: String(sourceSha256).toLowerCase(),
      rowNumber: Number(rowNumber),
      rawRow: rawRow || {},
    })
  );
}

export function computeTransactionFingerprint({ accountId, valueDate, currency, amountMinor, transactionId }) {
  return sha256(
    canonicalJsonStringify({
      accountId: normalizeBankAccountId(accountId),
      valueDate: String(valueDate || ''),
      currency: String(currency || '').toUpperCase(),
      amountMinor: BigInt(amountMinor).toString(),
      transactionId: String(transactionId || '').trim(),
    })
  );
}

function normalizeTrustedAccountEntry(
  entry,
  defaultTenantId = null,
  defaultLegalEntityId = null,
  { serverProvisioned = false } = {}
) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const accountId = normalizeBankAccountId(entry);
    if (!accountId) return null;
    return Object.freeze({
      accountId,
      tenantId: defaultTenantId,
      legalEntityId: defaultLegalEntityId || null,
      currency: null,
      authorityState: serverProvisioned
        ? ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED
        : ACCOUNT_AUTHORITY_STATE.USER_ATTESTED,
      verificationMethod: serverProvisioned
        ? 'SERVER_PROVISIONING_AUTHORITY'
        : 'CALLER_STRING_ALLOWLIST_UNVERIFIED',
      ownershipEvidenceRef: null,
      verifiedCryptoReceipt: null,
      verifiedBy: serverProvisioned ? 'SERVER_PROVISIONING_AUTHORITY' : null,
      zeroItLimitation: serverProvisioned
        ? null
        : 'Caller-supplied account string cannot enter INDEPENDENTLY_VERIFIED; requires server provisioning authority or cryptographic verificationProof.',
    });
  }
  if (typeof entry === 'object') {
    const accountId = normalizeBankAccountId(entry.accountId || entry.iban || '');
    if (!accountId) return null;
    const requestedState = entry.authorityState;
    if (
      (requestedState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED ||
        requestedState === 'ACCOUNT_AUTHORITY_VERIFIED') &&
      !serverProvisioned
    ) {
      throw makeErr(
        'ERR_FORGED_ACCOUNT_AUTHORITY_STATE',
        `Account "${accountId}" claimed INDEPENDENTLY_VERIFIED without server provisioning authority or cryptographic verification.`
      );
    }

    let authorityState = ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED;
    if (serverProvisioned && (requestedState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED || requestedState === 'ACCOUNT_AUTHORITY_VERIFIED')) {
      authorityState = ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED;
    } else if (Object.values(ACCOUNT_AUTHORITY_STATE).includes(requestedState)) {
      authorityState = requestedState;
    } else if (entry.ownershipEvidenceRef) {
      authorityState = ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED;
    }

    return Object.freeze({
      accountId,
      tenantId: entry.tenantId ? String(entry.tenantId).trim() : defaultTenantId,
      legalEntityId: entry.legalEntityId ? String(entry.legalEntityId).trim() : (defaultLegalEntityId || null),
      currency: entry.currency ? normalizeCurrency(entry.currency) : null,
      authorityState,
      verificationMethod: entry.verificationMethod ? String(entry.verificationMethod).trim() : null,
      ownershipEvidenceRef: entry.ownershipEvidenceRef ? String(entry.ownershipEvidenceRef).trim() : null,
      verifiedCryptoReceipt: entry.verifiedCryptoReceipt || null,
      verifiedBy: entry.verifiedBy ? String(entry.verifiedBy).trim() : null,
      zeroItLimitation:
        authorityState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED
          ? null
          : entry.zeroItLimitation ||
            'Account ownership has not been cryptographically verified; insufficient for BANK_CONFIRMED_CASH.',
    });
  }
  return null;
}

function buildTrustedAccountMap(
  entries,
  defaultTenantId = null,
  defaultLegalEntityId = null,
  { serverProvisioned = false } = {}
) {
  const map = new Map();
  if (!Array.isArray(entries)) return map;
  for (const item of entries) {
    const isProv = Boolean(serverProvisioned) || (item && typeof item === 'object' && item.authorityState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED && (item.verificationMethod === 'SERVER_PROVISIONING_AUTHORITY' || Boolean(item.verifiedCryptoReceipt?.verified)));
    const norm = normalizeTrustedAccountEntry(item, defaultTenantId, defaultLegalEntityId, {
      serverProvisioned: isProv,
    });
    if (norm) map.set(norm.accountId, norm);
  }
  return map;
}

function freezeRowSnapshot(row) {
  if (!row) return null;
  return Object.freeze({
    ...row,
    warnings: Object.freeze([...(row.warnings || [])]),
    dateProvenance: row.dateProvenance ? Object.freeze({ ...row.dateProvenance }) : null,
    rawRow: Object.freeze({ ...(row.rawRow || {}) }),
  });
}

/**
 * Parses and hashes a local CSV bank statement into verified, provenance-bound transaction records.
 */
export function ingestBankStatementCsv({
  rawText,
  filename = 'bank_statement.csv',
  sourceId = null,
  tenantContext,
  authorizedAccounts = null,
  trustedAccounts = null,
  defaultAccountId = null,
  dateColumnMapping = null,
  dateMappingConfirmedBy = null,
  decimalProfile = null,
  dateOrder = null,
  userAttested = false,
  attestedBy = null,
  bankOriginProof = null,
  sourceAuthenticity = null,
  ingestedAt = new Date().toISOString(),
}) {
  assertDataConsent(tenantContext);
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw makeErr('ERR_EMPTY_BANK_STATEMENT_CSV', 'Bank statement CSV content must be a non-empty string.');
  }

  const resolvedSourceId =
    sourceId && String(sourceId).trim()
      ? String(sourceId).trim()
      : `SRC-BANK-${sha256(rawText).slice(0, 12).toUpperCase()}`;

  const artifact = createSourceArtifact({
    sourceId: resolvedSourceId,
    filename,
    format: 'csv',
    rawText,
    tenantId: tenantContext.tenantId,
    ingestedAt,
    consentGranted: tenantContext.consentGranted,
  });

  // Track A/B: Cryptographic verification is required for BANK_ORIGIN_AUTHENTICATED.
  if (sourceAuthenticity === SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED) {
    throw makeErr(
      'ERR_FORGED_BANK_ORIGIN_AUTHENTICITY',
      'Callers cannot declare BANK_ORIGIN_AUTHENTICATED; use async ingestAuthenticatedBankCsv() with a pinned key signature.'
    );
  }
  if (bankOriginProof !== null && bankOriginProof !== undefined) {
    throw makeErr(
      'ERR_ASYNC_CRYPTO_VERIFICATION_REQUIRED',
      'Synchronous ingestBankStatementCsv() cannot cryptographically verify bankOriginProof; use BankEvidenceIngestionRegistry.ingestAuthenticatedBankCsv().'
    );
  }
  const resolvedSourceAuthenticity = userAttested
    ? SOURCE_AUTHENTICITY_STATE.USER_ATTESTED_BANK_DOCUMENT
    : SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED;

  const sourceAuthenticityRecord = Object.freeze({
    sourceId: artifact.sourceId,
    sourceSha256: artifact.sourceSha256,
    sourceAuthenticity: resolvedSourceAuthenticity,
    contentIntegrityVerified: true,
    contentIntegrityNote: 'SHA-256 proves file consistency only, NOT bank-origin authenticity.',
    attestedBy: attestedBy ? String(attestedBy).trim() : null,
    cryptoReceipt: null,
    humanReview: null,
    invalidation: null,
  });

  const parsed = parseCsvSafe(rawText);
  const csvHeaders = parsed.head || parsed.header || parsed.headers || [];
  if (!csvHeaders.length) {
    throw makeErr('ERR_INVALID_BANK_CSV_HEADERS', `File "${filename}" has no CSV header row.`);
  }

  const cols = resolveColumns(csvHeaders);
  const effDecimalProfile = decimalProfile || tenantContext.decimalProfile || 'AUTO';
  const effDateOrder = dateOrder || tenantContext.dateOrder || 'ISO';

  // Track A: Trusted tenant configuration is authoritative.
  // Caller-supplied authorizedAccounts may NEVER override or expand tenantContext.authorizedBankAccounts.
  const tenantAuthMap = buildTrustedAccountMap(
    tenantContext.authorizedBankAccounts,
    tenantContext.tenantId,
    tenantContext.legalEntityId,
    { serverProvisioned: false }
  );
  const registryAuthMap = buildTrustedAccountMap(
    trustedAccounts,
    tenantContext.tenantId,
    tenantContext.legalEntityId,
    { serverProvisioned: false }
  );

  // Merge registry-onboarded accounts with tenantContext config (tenantContext wins on conflict)
  const effectiveTrustedMap = new Map([...registryAuthMap.entries(), ...tenantAuthMap.entries()]);

  if (Array.isArray(authorizedAccounts) && authorizedAccounts.length > 0) {
    const callerMap = buildTrustedAccountMap(authorizedAccounts, tenantContext.tenantId, tenantContext.legalEntityId);
    if (effectiveTrustedMap.size > 0) {
      for (const callerAcctId of callerMap.keys()) {
        if (!effectiveTrustedMap.has(callerAcctId)) {
          throw makeErr(
            'ERR_CALLER_ACCOUNT_ALLOWLIST_OVERRIDE_FORBIDDEN',
            `Caller-supplied account "${callerAcctId}" cannot override trusted tenant bank account configuration.`
          );
        }
      }
    }
    // Note: if effectiveTrustedMap is empty, caller-supplied authorizedAccounts still CANNOT
    // promote accounts to ACCOUNT_AUTHORITY_VERIFIED. They remain unverified unless onboarded.
  }

  const transactions = [];
  const rejectedRows = [];
  const quarantinedRows = [];
  const seenTxKeys = new Map();
  const seenFingerprints = new Map();

  for (let i = 0; i < parsed.rows.length; i++) {
    const normRow = toRowObject(parsed.rows[i], csvHeaders);
    const rawRow = normRow.rawRow;
    const rowNumber = normRow.rowNumber || i + 2;
    const warnings = [];

    const txId = cols.transactionId ? String(rawRow[cols.transactionId] ?? '').trim() : '';
    const rowAccountRaw = cols.accountId ? String(rawRow[cols.accountId] ?? '').trim() : '';
    const accountRaw = rowAccountRaw || (defaultAccountId ? String(defaultAccountId).trim() : '');
    const accountId = normalizeBankAccountId(accountRaw);
    const accountSource = rowAccountRaw ? 'ROW_COLUMN' : defaultAccountId ? 'STATEMENT_HEADER' : 'MISSING';
    const rowLegalEntityId = cols.legalEntityId
      ? String(rawRow[cols.legalEntityId] ?? '').trim() || tenantContext.legalEntityId
      : tenantContext.legalEntityId;

    if (!txId) {
      rejectedRows.push({ rowNumber, reason: 'MISSING_TRANSACTION_ID', rawRow });
      continue;
    }
    if (!accountId) {
      rejectedRows.push({ rowNumber, transactionId: txId, reason: 'MISSING_BANK_ACCOUNT_ID', rawRow });
      continue;
    }

    // Track A: Determine explicit Account Authority State (Fail-Closed)
    let accountAuthorityState = ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED;
    let trustedAccountEntry = null;
    if (effectiveTrustedMap.size === 0) {
      accountAuthorityState = ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED;
      warnings.push('NO_TRUSTED_BANK_ACCOUNT_AUTHORIZATION_CONFIGURED');
    } else if (!effectiveTrustedMap.has(accountId)) {
      accountAuthorityState = ACCOUNT_AUTHORITY_STATE.NOT_AUTHORIZED;
      warnings.push('UNAUTHORIZED_BANK_ACCOUNT_FOR_TENANT');
    } else {
      trustedAccountEntry = effectiveTrustedMap.get(accountId);
      if (
        trustedAccountEntry.tenantId &&
        String(trustedAccountEntry.tenantId) !== String(tenantContext.tenantId)
      ) {
        accountAuthorityState = ACCOUNT_AUTHORITY_STATE.NOT_AUTHORIZED;
        warnings.push('ACCOUNT_TENANT_MISMATCH');
      } else if (
        trustedAccountEntry.legalEntityId &&
        rowLegalEntityId &&
        String(trustedAccountEntry.legalEntityId) !== String(rowLegalEntityId)
      ) {
        accountAuthorityState = ACCOUNT_AUTHORITY_STATE.NOT_AUTHORIZED;
        warnings.push('ACCOUNT_LEGAL_ENTITY_MISMATCH');
      } else {
        accountAuthorityState = trustedAccountEntry.authorityState;
        if (accountAuthorityState !== ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED) {
          warnings.push(`ACCOUNT_${accountAuthorityState}_NOT_INDEPENDENTLY_VERIFIED`);
        }
      }
    }
    if (accountSource === 'STATEMENT_HEADER' && accountAuthorityState !== ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED) {
      warnings.push('FALLBACK_ACCOUNT_DOES_NOT_PROVE_OWNERSHIP');
    }
    const accountAuthorized = accountAuthorityState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED;

    // Track B: Strict Bank Date Semantics — never substitute posting/booking/transaction/initiation/settlement dates
    const postingDate = cols.postingDate ? normalizeDateString(rawRow[cols.postingDate], effDateOrder) : null;
    const transactionDate = cols.transactionDate ? normalizeDateString(rawRow[cols.transactionDate], effDateOrder) : null;
    const paymentInitiationDate = cols.paymentInitiationDate
      ? normalizeDateString(rawRow[cols.paymentInitiationDate], effDateOrder)
      : null;
    const settlementDate = cols.settlementDate ? normalizeDateString(rawRow[cols.settlementDate], effDateOrder) : null;
    const genericDate = cols.genericDate ? normalizeDateString(rawRow[cols.genericDate], effDateOrder) : null;

    let valueDate = cols.valueDate ? normalizeDateString(rawRow[cols.valueDate], effDateOrder) : null;
    let dateRole = cols.valueDate ? DATE_SEMANTIC_ROLE.BANK_VALUE_DATE : null;
    let dateSourceFieldName = cols.valueDate || null;
    let dateMappingDecision = cols.valueDate ? 'EXPLICIT_VALUE_DATE_COLUMN' : null;
    let dateQuarantined = false;
    let dateQuarantineReason = null;

    // Check explicit user confirmation mapping for a generic/ambiguous column if no explicit valueDate column exists
    if (!valueDate && dateColumnMapping && typeof dateColumnMapping === 'object') {
      for (const [mappedCol, mappedRole] of Object.entries(dateColumnMapping)) {
        if (mappedRole === DATE_SEMANTIC_ROLE.BANK_VALUE_DATE && mappedCol in rawRow) {
          const parsedMapped = normalizeDateString(rawRow[mappedCol], effDateOrder);
          if (parsedMapped) {
            valueDate = parsedMapped;
            dateRole = DATE_SEMANTIC_ROLE.BANK_VALUE_DATE;
            dateSourceFieldName = mappedCol;
            dateMappingDecision = 'USER_CONFIRMED_MAPPING';
            break;
          }
        }
      }
    }

    if (!valueDate) {
      if (cols.genericDate && genericDate) {
        dateRole = DATE_SEMANTIC_ROLE.AMBIGUOUS_GENERIC_DATE;
        dateSourceFieldName = cols.genericDate;
        dateMappingDecision = 'QUARANTINED_AMBIGUOUS_GENERIC_DATE';
        dateQuarantined = true;
        dateQuarantineReason = 'AMBIGUOUS_GENERIC_DATE_COLUMN_REQUIRES_CONFIRMATION';
        warnings.push(dateQuarantineReason);
      } else if (cols.transactionDate && transactionDate) {
        dateRole = DATE_SEMANTIC_ROLE.TRANSACTION_DATE;
        dateSourceFieldName = cols.transactionDate;
        dateMappingDecision = 'QUARANTINED_TRANSACTION_DATE_NOT_VALUE_DATE';
        dateQuarantined = true;
        dateQuarantineReason = 'TRANSACTION_DATE_CANNOT_SUBSTITUTE_BANK_VALUE_DATE';
        warnings.push(dateQuarantineReason);
      } else if (cols.postingDate && postingDate) {
        // Explicit posting/booking date without value date is rejected/quarantined
        rejectedRows.push({
          rowNumber,
          transactionId: txId,
          reason: 'MISSING_BANK_VALUE_DATE_ONLY_POSTING_DATE_PRESENT',
          sourceFieldName: cols.postingDate,
          semanticRole: DATE_SEMANTIC_ROLE.BOOKING_POSTING_DATE,
          rawRow,
        });
        continue;
      } else if (cols.settlementDate && settlementDate) {
        dateRole = DATE_SEMANTIC_ROLE.SETTLEMENT_DATE;
        dateSourceFieldName = cols.settlementDate;
        dateMappingDecision = 'QUARANTINED_SETTLEMENT_DATE_NOT_VALUE_DATE';
        dateQuarantined = true;
        dateQuarantineReason = 'SETTLEMENT_DATE_CANNOT_SUBSTITUTE_BANK_VALUE_DATE';
        warnings.push(dateQuarantineReason);
      } else if (cols.paymentInitiationDate && paymentInitiationDate) {
        dateRole = DATE_SEMANTIC_ROLE.PAYMENT_INITIATION_DATE;
        dateSourceFieldName = cols.paymentInitiationDate;
        dateMappingDecision = 'QUARANTINED_PAYMENT_INITIATION_DATE_NOT_VALUE_DATE';
        dateQuarantined = true;
        dateQuarantineReason = 'PAYMENT_INITIATION_DATE_CANNOT_SUBSTITUTE_BANK_VALUE_DATE';
        warnings.push(dateQuarantineReason);
      } else {
        rejectedRows.push({
          rowNumber,
          transactionId: txId,
          reason: 'INVALID_OR_MISSING_VALUE_DATE',
          rawRow,
        });
        continue;
      }
    }

    const dateProvenance = Object.freeze({
      sourceFieldName: dateSourceFieldName,
      semanticRole: dateRole,
      mappingDecision: dateMappingDecision,
      confirmedBy: dateMappingDecision === 'USER_CONFIRMED_MAPPING' ? (dateMappingConfirmedBy || 'USER') : null,
    });

    // Track C: Strict Currency Integrity — NEVER default to tenantContext.baseCurrency
    const rowCurrencyRaw = cols.currency ? String(rawRow[cols.currency] ?? '').trim() : '';
    const accountCurrency = trustedAccountEntry?.currency || null;
    let rawCurrency = null;
    let currencySource = 'MISSING';
    let currencyQuarantined = false;
    let currencyQuarantineReason = null;

    if (rowCurrencyRaw) {
      rawCurrency = rowCurrencyRaw;
      currencySource = 'ROW_COLUMN';
    } else if (accountCurrency) {
      rawCurrency = accountCurrency;
      currencySource = 'TRUSTED_ACCOUNT_CONFIG';
    } else {
      currencyQuarantined = true;
      currencyQuarantineReason = 'ERR_MISSING_BANK_CURRENCY';
      rejectedRows.push({
        rowNumber,
        transactionId: txId,
        reason: 'ERR_MISSING_BANK_CURRENCY',
        rawRow,
      });
      quarantinedRows.push({
        rowNumber,
        transactionId: txId,
        reason: 'ERR_MISSING_BANK_CURRENCY',
        rawRow,
      });
      continue;
    }

    const rawAmount = cols.amount ? rawRow[cols.amount] : null;
    const counterparty = cols.counterparty ? String(rawRow[cols.counterparty] ?? '').trim() : '';
    const remittanceInfo = cols.remittanceInfo ? String(rawRow[cols.remittanceInfo] ?? '').trim() : '';
    const directionRaw = cols.direction ? String(rawRow[cols.direction] ?? '').trim().toUpperCase() : '';

    let currency;
    let amountMinor;
    try {
      currency = normalizeCurrency(rawCurrency);
      if (accountCurrency && currency !== accountCurrency) {
        currencyQuarantined = true;
        currencyQuarantineReason = `ERR_ACCOUNT_CURRENCY_MISMATCH(row=${currency}, account=${accountCurrency})`;
        warnings.push('ACCOUNT_CURRENCY_MISMATCH');
      }
      amountMinor = parseMoneyToMinor(rawAmount, currency, effDecimalProfile);
    } catch (err) {
      rejectedRows.push({ rowNumber, transactionId: txId, reason: err.code || err.message, rawRow });
      continue;
    }

    if (directionRaw === 'DEBIT' || directionRaw === 'DBIT' || directionRaw === 'DR') {
      if (amountMinor > 0n) amountMinor = -amountMinor;
    }

    const canonicalRowHash = computeCanonicalRowHash({
      sourceId: artifact.sourceId,
      sourceSha256: artifact.sourceSha256,
      rowNumber,
      rawRow,
    });

    const effectiveFingerprintDate = valueDate || genericDate || transactionDate || postingDate || settlementDate || paymentInitiationDate || '';
    const transactionFingerprint = computeTransactionFingerprint({
      accountId,
      valueDate: effectiveFingerprintDate,
      currency,
      amountMinor,
      transactionId: txId,
    });

    const txKey = `${accountId}::${txId}`;
    let isDuplicateInSource = false;
    let duplicateOfRow = null;
    if (seenTxKeys.has(txKey)) {
      isDuplicateInSource = true;
      duplicateOfRow = seenTxKeys.get(txKey);
      warnings.push(`DUPLICATE_TRANSACTION_ID_IN_SOURCE_ROW_${duplicateOfRow}`);
    } else if (seenFingerprints.has(transactionFingerprint)) {
      isDuplicateInSource = true;
      duplicateOfRow = seenFingerprints.get(transactionFingerprint);
      warnings.push(`DUPLICATE_TRANSACTION_FINGERPRINT_ROW_${duplicateOfRow}`);
    } else {
      seenTxKeys.set(txKey, rowNumber);
      seenFingerprints.set(transactionFingerprint, rowNumber);
    }

    const txObj = freezeRowSnapshot({
      evidenceType: 'BANK_STATEMENT_TRANSACTION',
      sourceId: artifact.sourceId,
      sourceSha256: artifact.sourceSha256,
      sourceAuthenticity: resolvedSourceAuthenticity,
      filename: artifact.filename,
      rowNumber,
      canonicalRowHash,
      transactionFingerprint,
      tenantId: tenantContext.tenantId,
      legalEntityId: rowLegalEntityId || null,
      transactionId: txId,
      accountId,
      accountSource,
      accountAuthorityState,
      accountAuthorized,
      valueDate: valueDate || null,
      postingDate: postingDate || null,
      transactionDate: transactionDate || null,
      paymentInitiationDate: paymentInitiationDate || null,
      settlementDate: settlementDate || null,
      genericDate: genericDate || null,
      dateRole,
      dateProvenance,
      dateQuarantined,
      dateQuarantineReason,
      amountMinor,
      currency,
      currencySource,
      currencyQuarantined,
      currencyQuarantineReason,
      counterparty,
      remittanceInfo,
      direction: amountMinor < 0n ? 'DEBIT' : 'CREDIT',
      isDuplicateInSource,
      duplicateOfRow,
      warnings,
      rawRow,
      ingestedBy: 'TRUSTED_CSV_BANK_STATEMENT_PARSER',
    });

    transactions.push(txObj);
    if (dateQuarantined || currencyQuarantined) {
      quarantinedRows.push({
        rowNumber,
        transactionId: txId,
        reason: dateQuarantineReason || currencyQuarantineReason,
        dateProvenance,
        currencySource,
      });
    }
  }

  return {
    artifact,
    rawText,
    sourceAuthenticity: resolvedSourceAuthenticity,
    sourceAuthenticityRecord,
    columnMapping: cols,
    transactions,
    rejectedRows,
    quarantinedRows,
    summary: {
      sourceId: artifact.sourceId,
      filename: artifact.filename,
      sourceSha256: artifact.sourceSha256,
      sourceAuthenticity: resolvedSourceAuthenticity,
      totalRows: parsed.rows.length,
      parsedCount: transactions.length,
      rejectedCount: rejectedRows.length,
      quarantinedCount: quarantinedRows.length,
      duplicateCount: transactions.filter((t) => t.isDuplicateInSource).length,
      unauthorizedAccountCount: transactions.filter((t) => !t.accountAuthorized).length,
    },
  };
}

/**
 * Parses and hashes documentary confirmation CSVs (AP holds, duplicate cancellations, credit notes,
 * offsets, operational measurements) through the same trusted ingestion pipeline.
 */
export function ingestDocumentaryEvidenceCsv({
  rawText,
  filename = 'documentary_evidence.csv',
  sourceId = null,
  tenantContext,
  evidenceType = null,
  decimalProfile = null,
  dateOrder = null,
  ingestedAt = new Date().toISOString(),
}) {
  assertDataConsent(tenantContext);
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw makeErr('ERR_EMPTY_DOCUMENTARY_EVIDENCE_CSV', 'Documentary evidence CSV must be a non-empty string.');
  }

  const resolvedSourceId =
    sourceId && String(sourceId).trim()
      ? String(sourceId).trim()
      : `SRC-DOC-${sha256(rawText).slice(0, 12).toUpperCase()}`;

  const artifact = createSourceArtifact({
    sourceId: resolvedSourceId,
    filename,
    format: 'csv',
    rawText,
    tenantId: tenantContext.tenantId,
    ingestedAt,
    consentGranted: tenantContext.consentGranted,
  });

  const parsed = parseCsvSafe(rawText);
  const csvHeaders = parsed.head || parsed.header || parsed.headers || [];
  if (!csvHeaders.length) {
    throw makeErr('ERR_INVALID_DOCUMENTARY_CSV_HEADERS', `File "${filename}" has no CSV header row.`);
  }

  const cols = resolveColumns(csvHeaders);
  const effDecimalProfile = decimalProfile || tenantContext.decimalProfile || 'AUTO';
  const effDateOrder = dateOrder || tenantContext.dateOrder || 'ISO';

  const records = [];
  const rejectedRows = [];
  const seenKeys = new Map();

  for (let i = 0; i < parsed.rows.length; i++) {
    const normRow = toRowObject(parsed.rows[i], csvHeaders);
    const rawRow = normRow.rawRow;
    const rowNumber = normRow.rowNumber || i + 2;
    const txId = cols.transactionId ? String(rawRow[cols.transactionId] ?? '').trim() : '';
    const accountId = cols.accountId ? String(rawRow[cols.accountId] ?? '').trim() : '';
    const rawDate = cols.valueDate
      ? rawRow[cols.valueDate]
      : cols.genericDate
      ? rawRow[cols.genericDate]
      : cols.postingDate
      ? rawRow[cols.postingDate]
      : null;
    const valueDate = normalizeDateString(rawDate, effDateOrder);
    const rawCurrency = cols.currency ? String(rawRow[cols.currency] ?? '').trim() : '';
    const rawAmount = cols.amount ? rawRow[cols.amount] : null;
    const rowEvType = (cols.evidenceType ? String(rawRow[cols.evidenceType] ?? '').trim() : '') || evidenceType;
    const actionId = cols.actionId ? String(rawRow[cols.actionId] ?? '').trim() : null;
    const findingId = cols.findingId ? String(rawRow[cols.findingId] ?? '').trim() : null;
    const rowLegalEntityId = cols.legalEntityId
      ? String(rawRow[cols.legalEntityId] ?? '').trim() || tenantContext.legalEntityId
      : tenantContext.legalEntityId;

    if (!txId || !accountId || !valueDate || !rowEvType || !rawCurrency) {
      rejectedRows.push({
        rowNumber,
        transactionId: txId || null,
        reason: !rawCurrency ? 'ERR_MISSING_DOCUMENTARY_CURRENCY' : 'MISSING_REQUIRED_DOCUMENTARY_FIELDS',
        rawRow,
      });
      continue;
    }

    let currency;
    let amountMinor;
    try {
      currency = normalizeCurrency(rawCurrency);
      amountMinor = parseMoneyToMinor(rawAmount, currency, effDecimalProfile);
    } catch (err) {
      rejectedRows.push({ rowNumber, transactionId: txId, reason: err.code || err.message, rawRow });
      continue;
    }

    const canonicalRowHash = computeCanonicalRowHash({
      sourceId: artifact.sourceId,
      sourceSha256: artifact.sourceSha256,
      rowNumber,
      rawRow,
    });
    const transactionFingerprint = computeTransactionFingerprint({
      accountId,
      valueDate,
      currency,
      amountMinor,
      transactionId: txId,
    });

    const dupKey = `${rowEvType}::${accountId}::${txId}`;
    const isDuplicateInSource = seenKeys.has(dupKey);
    const duplicateOfRow = isDuplicateInSource ? seenKeys.get(dupKey) : null;
    if (!isDuplicateInSource) seenKeys.set(dupKey, rowNumber);

    records.push(
      freezeRowSnapshot({
        evidenceType: rowEvType,
        sourceId: artifact.sourceId,
        sourceSha256: artifact.sourceSha256,
        filename: artifact.filename,
        rowNumber,
        canonicalRowHash,
        transactionFingerprint,
        tenantId: tenantContext.tenantId,
        legalEntityId: rowLegalEntityId || null,
        transactionId: txId,
        accountId,
        accountAuthorityState: ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED,
        accountAuthorized: true,
        sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.USER_ATTESTED_BANK_DOCUMENT,
        valueDate,
        dateRole: DATE_SEMANTIC_ROLE.EFFECTIVE_EVENT_DATE,
        dateProvenance: {
          sourceFieldName: cols.valueDate || cols.genericDate || cols.postingDate || null,
          semanticRole: DATE_SEMANTIC_ROLE.EFFECTIVE_EVENT_DATE,
          mappingDecision: 'DOCUMENTARY_EVIDENCE_DATE',
          confirmedBy: null,
        },
        dateQuarantined: false,
        currencySource: 'ROW_COLUMN',
        currencyQuarantined: false,
        amountMinor,
        currency,
        actionId,
        findingId,
        isDuplicateInSource,
        duplicateOfRow,
        rawRow,
        ingestedBy: 'TRUSTED_CSV_DOCUMENTARY_PARSER',
      })
    );
  }

  return { artifact, rawText, records, rejectedRows };
}

/**
 * Trusted encapsulated registry holding ingested raw sources, parsed rows, account authority records,
 * and allocation/consumption locks. Returns frozen snapshots rather than mutable internal Maps.
 */
export class BankEvidenceIngestionRegistry {
  #brand = true;
  #sourcesById = new Map();
  #sourceAuthenticityById = new Map();
  #rowsByKey = new Map();
  #rowsByCanonicalHash = new Map();
  #seenGlobalTxKeys = new Map();
  #consumedByCanonicalHash = new Map();
  #consumedByTxKey = new Map();
  #allocationsByTxKey = new Map();
  #trustedAccountsById = new Map();
  #tenantConfigLocked = false;
  #keyRegistry = null;
  #boundKeyRegistryInput = null;
  #provisioningAuthority = null;
  #usedOwnershipProofIds = new Set();
  #usedBankOriginProofKeys = new Set();

  static isTrustedInstance(obj) {
    return Boolean(obj && typeof obj === 'object' && #brand in obj);
  }

  constructor({
    authorizedAccounts = null,
    tenantId = null,
    legalEntityId = null,
    keyRegistry = null,
    provisioningAuthority = null,
    trustedProvisioningBoundary = undefined,
  } = {}) {
    if (trustedProvisioningBoundary !== undefined) {
      throw makeErr(
        'ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN',
        'Caller-controlled trustedProvisioningBoundary boolean has been removed; use TrustedProvisioningAuthority.'
      );
    }
    if (keyRegistry) this.bindKeyRegistry(keyRegistry);
    if (provisioningAuthority) this.bindProvisioningAuthority(provisioningAuthority);
    if (Array.isArray(authorizedAccounts) && authorizedAccounts.length > 0) {
      for (const entry of authorizedAccounts) {
        const norm = normalizeTrustedAccountEntry(entry, tenantId, legalEntityId, {
          serverProvisioned: false,
        });
        if (norm) this.#trustedAccountsById.set(norm.accountId, norm);
      }
    }
  }

  bindKeyRegistry(keyRegistry) {
    if (!TrustedProviderKeyRegistry.isTrustedInstance(keyRegistry)) {
      throw makeErr(
        'ERR_TRUSTED_KEY_REGISTRY_REQUIRED',
        'bindKeyRegistry() requires a pinned TrustedProviderKeyRegistry instance.'
      );
    }
    if (keyRegistry.isSealed !== true) {
      throw makeErr(
        'ERR_UNSEALED_TRUST_ROOT_FORBIDDEN',
        'TrustedProviderKeyRegistry must be sealed before binding to BankEvidenceIngestionRegistry.'
      );
    }
    const readOnlyHandle = typeof keyRegistry.toReadOnlyVerifier === 'function'
      ? keyRegistry.toReadOnlyVerifier()
      : keyRegistry;
    if (
      this.#keyRegistry &&
      this.#boundKeyRegistryInput !== keyRegistry &&
      this.#keyRegistry !== readOnlyHandle
    ) {
      throw makeErr('ERR_KEY_REGISTRY_ALREADY_BOUND', 'Pinned TrustedProviderKeyRegistry cannot be replaced once bound.');
    }
    this.#boundKeyRegistryInput = keyRegistry;
    this.#keyRegistry = readOnlyHandle;
  }

  bindProvisioningAuthority(provisioningAuthority) {
    if (isBrowserLikeRuntime()) {
      throw makeErr(
        'ERR_BROWSER_PROVISIONING_AUTHORITY_FORBIDDEN',
        'TrustedProvisioningAuthority cannot be bound in a browser runtime.'
      );
    }
    if (!isTrustedProvisioningAuthority(provisioningAuthority)) {
      throw makeErr(
        'ERR_TRUSTED_PROVISIONING_AUTHORITY_REQUIRED',
        'bindProvisioningAuthority() requires a server-registered TrustedProvisioningAuthority instance.'
      );
    }
    if (this.#provisioningAuthority && this.#provisioningAuthority !== provisioningAuthority) {
      throw makeErr('ERR_PROVISIONING_AUTHORITY_ALREADY_BOUND', 'TrustedProvisioningAuthority cannot be replaced once bound.');
    }
    this.#provisioningAuthority = provisioningAuthority;
  }

  /**
   * Local bank account onboarding for Zero-IT or verified-evidence workflows.
   * Explicitly separates USER_ATTESTATION (ACCOUNT_USER_ATTESTED) from
   * VERIFIED_OWNERSHIP_EVIDENCE (ACCOUNT_AUTHORITY_VERIFIED).
   */
  onboardBankAccount({
    tenantId,
    legalEntityId = null,
    accountId,
    currency = null,
    verificationMode = 'USER_ATTESTATION',
    ownershipEvidenceRef = null,
    documentHash = null,
    verificationProof = null,
    actorName,
  }) {
    if (!tenantId || !String(tenantId).trim()) {
      throw makeErr('ERR_TENANT_ID_REQUIRED', 'tenantId is required to onboard a bank account.');
    }
    const normAccount = normalizeBankAccountId(accountId);
    if (!normAccount) {
      throw makeErr('ERR_INVALID_BANK_ACCOUNT_ID', 'A valid account ID / IBAN is required.');
    }
    if (!actorName || !String(actorName).trim()) {
      throw makeErr('ERR_ONBOARDING_ACTOR_REQUIRED', 'actorName is required to onboard a bank account.');
    }

    const mode = String(verificationMode || 'USER_ATTESTATION').toUpperCase();
    let authorityState = ACCOUNT_AUTHORITY_STATE.USER_ATTESTED;
    let zeroItLimitation =
      'Zero-IT local attestation cannot independently prove bank account ownership; insufficient for BANK_CONFIRMED_CASH.';
    let validatedProof = null;

    if (mode === 'VERIFIED_OWNERSHIP_EVIDENCE' || mode === 'INDEPENDENTLY_VERIFIED') {
      throw makeErr(
        'ERR_ASYNC_CRYPTO_VERIFICATION_REQUIRED',
        'Synchronous onboardBankAccount() cannot promote an account to INDEPENDENTLY_VERIFIED; use async verifyAccountIndependently() with a cryptographically signed verificationProof.'
      );
    } else if (mode === 'DOCUMENT_REFERENCE' || mode === 'DOCUMENT_REFERENCE_SUPPLIED') {
      if (!ownershipEvidenceRef || !String(ownershipEvidenceRef).trim()) {
        throw makeErr(
          'ERR_OWNERSHIP_EVIDENCE_REF_REQUIRED',
          'DOCUMENT_REFERENCE_SUPPLIED requires an explicit ownershipEvidenceRef.'
        );
      }
      authorityState = ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED;
      zeroItLimitation =
        'Supplied document reference has not been manually reviewed or independently verified; insufficient for BANK_CONFIRMED_CASH.';
    }

    const cleanHash = documentHash && SHA256_HEX_RE.test(String(documentHash).trim())
      ? String(documentHash).trim().toLowerCase()
      : null;

    const entry = Object.freeze({
      accountId: normAccount,
      tenantId: String(tenantId).trim(),
      legalEntityId: legalEntityId ? String(legalEntityId).trim() : null,
      currency: currency ? normalizeCurrency(currency) : null,
      authorityState,
      verificationMethod: mode,
      ownershipEvidenceRef: ownershipEvidenceRef ? String(ownershipEvidenceRef).trim() : null,
      documentHash: cleanHash,
      verificationProof: validatedProof,
      verifiedBy: String(actorName).trim(),
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED,
      authenticatedIdentity: false,
      onboardedAt: new Date().toISOString(),
      reviewRecord: null,
      verifiedCryptoReceipt: null,
      zeroItLimitation,
    });
    this.#trustedAccountsById.set(normAccount, entry);
    return entry;
  }

  reviewAccountOwnershipDocument({
    tenantId,
    legalEntityId = null,
    accountId,
    reviewerName,
    reviewerRole = 'FINANCE_CONTROLLER',
    documentHash = null,
    ownershipEvidenceRef = null,
    decision = 'APPROVED_AS_MANUALLY_REVIEWED',
    notes = '',
  }) {
    const normAccount = normalizeBankAccountId(accountId);
    const prev = this.#trustedAccountsById.get(normAccount);
    if (!prev) {
      throw makeErr('ERR_UNKNOWN_BANK_ACCOUNT', `Account "${normAccount}" must be onboarded before document review.`);
    }
    if (tenantId && prev.tenantId && String(prev.tenantId) !== String(tenantId)) {
      throw makeErr('ERR_ACCOUNT_TENANT_MISMATCH', `Account "${normAccount}" belongs to tenant "${prev.tenantId}".`);
    }
    if (legalEntityId && prev.legalEntityId && String(prev.legalEntityId) !== String(legalEntityId)) {
      throw makeErr('ERR_ACCOUNT_LEGAL_ENTITY_MISMATCH', `Account "${normAccount}" belongs to entity "${prev.legalEntityId}".`);
    }
    if (prev.authorityState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED) {
      throw makeErr(
        'ERR_CANNOT_DOWNGRADE_INDEPENDENTLY_VERIFIED_ACCOUNT',
        `Account "${normAccount}" is already INDEPENDENTLY_VERIFIED and cannot be downgraded by manual review.`
      );
    }
    if (!reviewerName || !String(reviewerName).trim()) {
      throw makeErr('ERR_REVIEWER_IDENTITY_REQUIRED', 'reviewerName is required for document review.');
    }
    const cleanRef = ownershipEvidenceRef ? String(ownershipEvidenceRef).trim() : prev.ownershipEvidenceRef;
    const cleanHash = documentHash && SHA256_HEX_RE.test(String(documentHash).trim())
      ? String(documentHash).trim().toLowerCase()
      : prev.documentHash || null;
    if (!cleanRef && !cleanHash) {
      throw makeErr(
        'ERR_DOCUMENT_REFERENCE_OR_HASH_REQUIRED',
        'Manual document review requires an ownershipEvidenceRef or SHA-256 documentHash.'
      );
    }

    const reviewRecord = Object.freeze({
      reviewedBy: String(reviewerName).trim(),
      reviewerRole: String(reviewerRole || 'FINANCE_CONTROLLER').trim(),
      reviewedAt: new Date().toISOString(),
      decision: String(decision || 'APPROVED_AS_MANUALLY_REVIEWED').trim(),
      notes: String(notes || '').trim(),
      documentHash: cleanHash,
      ownershipEvidenceRef: cleanRef,
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED,
      authenticatedIdentity: false,
      cryptographicallyVerified: false,
      independentlyVerified: false,
    });

    const updated = Object.freeze({
      ...prev,
      authorityState: ACCOUNT_AUTHORITY_STATE.DOCUMENT_MANUALLY_REVIEWED,
      verificationMethod: 'HUMAN_DOCUMENT_REVIEW',
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED,
      authenticatedIdentity: false,
      ownershipEvidenceRef: cleanRef,
      documentHash: cleanHash,
      reviewRecord,
      zeroItLimitation:
        'Human document review is NOT independent bank-origin verification; insufficient for BANK_CONFIRMED_CASH.',
    });
    this.#trustedAccountsById.set(normAccount, updated);
    return updated;
  }

  async verifyAccountIndependently({
    tenantId,
    legalEntityId = null,
    accountId,
    verificationProof,
    keyRegistry = null,
    nowIso = new Date().toISOString(),
  }) {
    const normAccount = normalizeBankAccountId(accountId);
    const prev = this.#trustedAccountsById.get(normAccount);
    if (!prev) {
      throw makeErr('ERR_UNKNOWN_BANK_ACCOUNT', `Account "${normAccount}" must be onboarded before independent verification.`);
    }
    if (tenantId && prev.tenantId && String(prev.tenantId) !== String(tenantId)) {
      throw makeErr('ERR_ACCOUNT_TENANT_MISMATCH', `Account "${normAccount}" belongs to tenant "${prev.tenantId}".`);
    }
    if (legalEntityId && prev.legalEntityId && String(prev.legalEntityId) !== String(legalEntityId)) {
      throw makeErr('ERR_ACCOUNT_LEGAL_ENTITY_MISMATCH', `Account "${normAccount}" belongs to entity "${prev.legalEntityId}".`);
    }
    if (
      this.#keyRegistry &&
      keyRegistry &&
      keyRegistry !== this.#keyRegistry &&
      keyRegistry !== this.#boundKeyRegistryInput
    ) {
      throw makeErr(
        'ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN',
        'Caller cannot override the bound TrustedProviderKeyRegistry.'
      );
    }
    const effKeyRegistry = this.#keyRegistry || keyRegistry;
    const cryptoReceipt = await verifyAccountOwnershipProof({
      proof: verificationProof,
      accountId: normAccount,
      tenantId: prev.tenantId,
      legalEntityId: prev.legalEntityId || legalEntityId || null,
      keyRegistry: effKeyRegistry,
      nowIso,
    });

    const replayKey = `${cryptoReceipt.providerId}::${cryptoReceipt.proofId}`;
    if (this.#usedOwnershipProofIds.has(replayKey)) {
      throw makeErr(
        'ERR_PROOF_REPLAY_DETECTED',
        `Account ownership proof "${cryptoReceipt.proofId}" from provider "${cryptoReceipt.providerId}" has already been used.`
      );
    }
    this.#usedOwnershipProofIds.add(replayKey);

    const updated = Object.freeze({
      ...prev,
      authorityState: ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED,
      verificationMethod: cryptoReceipt.providerType,
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.CRYPTOGRAPHIC_PROVIDER_VERIFIED,
      authenticatedIdentity: true,
      verificationProof: Object.freeze({ ...verificationProof }),
      verifiedCryptoReceipt: cryptoReceipt,
      verifiedBy: cryptoReceipt.verifierIdentity,
      verifiedAt: cryptoReceipt.verifiedAt,
      zeroItLimitation: null,
    });
    this.#trustedAccountsById.set(normAccount, updated);
    return updated;
  }

  listTrustedAccounts() {
    return [...this.#trustedAccountsById.values()];
  }

  provisionTrustedAccounts(arg1 = [], arg2 = {}) {
    if (isBrowserLikeRuntime()) {
      throw makeErr(
        'ERR_BROWSER_PROVISIONING_AUTHORITY_FORBIDDEN',
        'provisionTrustedAccounts() cannot execute in a browser runtime.'
      );
    }
    const opts = Array.isArray(arg1) ? { accounts: arg1, ...(arg2 || {}) } : (arg1 || {});
    const { accounts = [], tenantId = null, legalEntityId = null, grant = null } = opts;

    if (!this.#provisioningAuthority || !isTrustedProvisioningAuthority(this.#provisioningAuthority)) {
      throw makeErr(
        'ERR_DIRECT_PROVISIONING_FORBIDDEN',
        'provisionTrustedAccounts() requires a bound non-browser-exportable TrustedProvisioningAuthority.'
      );
    }
    this.#provisioningAuthority.verifyGrant(grant, {
      tenantId: tenantId || grant?.tenantId || null,
      legalEntityId: legalEntityId || grant?.legalEntityId || null,
    });
    if (this.#tenantConfigLocked) {
      throw makeErr(
        'ERR_TENANT_ACCOUNT_CONFIG_LOCKED',
        'Trusted tenant account configuration is locked and cannot be replaced.'
      );
    }

    const grantedSet = new Set((grant.accounts || []).map((a) => normalizeBankAccountId(typeof a === 'string' ? a : a?.accountId || a?.iban)));
    const sourceAccounts = Array.isArray(accounts) && accounts.length > 0 ? accounts : grant.accounts || [];

    this.#trustedAccountsById.clear();
    for (const entry of sourceAccounts) {
      const acctId = normalizeBankAccountId(typeof entry === 'string' ? entry : entry?.accountId || entry?.iban);
      if (grantedSet.size > 0 && acctId && !grantedSet.has(acctId)) {
        throw makeErr(
          'ERR_PROVISIONING_ACCOUNT_NOT_IN_GRANT',
          `Account "${acctId}" is not authorized in the issued provisioning grant.`
        );
      }
      const baseEntry =
        typeof entry === 'string'
          ? {
              accountId: entry,
              authorityState: ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED,
              verificationMethod: 'SERVER_PROVISIONING_AUTHORITY',
              verifiedBy: grant.provisionedBy,
            }
          : {
              ...entry,
              authorityState: ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED,
              verificationMethod: entry.verificationMethod || 'SERVER_PROVISIONING_AUTHORITY',
              verifiedBy: entry.verifiedBy || grant.provisionedBy,
            };
      const norm = normalizeTrustedAccountEntry(baseEntry, tenantId || grant.tenantId, legalEntityId || grant.legalEntityId, {
        serverProvisioned: true,
      });
      if (norm) this.#trustedAccountsById.set(norm.accountId, norm);
    }
    this.#tenantConfigLocked = true;
    return this.listTrustedAccounts();
  }

  setAuthorizedAccounts(accounts = [], { tenantId = null, legalEntityId = null } = {}) {
    if (this.#tenantConfigLocked) {
      throw makeErr(
        'ERR_TENANT_ACCOUNT_CONFIG_LOCKED',
        'Trusted tenant account configuration is locked and cannot be replaced by setAuthorizedAccounts().'
      );
    }
    this.#trustedAccountsById.clear();
    if (Array.isArray(accounts)) {
      for (const entry of accounts) {
        // Unprivileged setAuthorizedAccounts() can NEVER promote unverified caller data to INDEPENDENTLY_VERIFIED
        const norm = normalizeTrustedAccountEntry(entry, tenantId, legalEntityId, {
          serverProvisioned: false,
        });
        if (norm) this.#trustedAccountsById.set(norm.accountId, norm);
      }
    }
  }

  ingestBankCsv(params) {
    const trustedList = [...this.#trustedAccountsById.values()];
    const result = ingestBankStatementCsv({
      ...params,
      trustedAccounts: trustedList,
    });
    this.#registerIngestedResult(
      result.artifact,
      result.rawText,
      result.transactions,
      result.sourceAuthenticityRecord
    );
    return result;
  }

  async ingestAuthenticatedBankCsv({
    rawText,
    filename = 'bank_statement.csv',
    sourceId = null,
    tenantContext,
    defaultAccountId = null,
    dateColumnMapping = null,
    dateMappingConfirmedBy = null,
    decimalProfile = null,
    dateOrder = null,
    bankOriginProof,
    keyRegistry = null,
    nowIso = new Date().toISOString(),
    ingestedAt = new Date().toISOString(),
  }) {
    assertDataConsent(tenantContext);
    if (typeof rawText !== 'string' || !rawText.trim()) {
      throw makeErr('ERR_EMPTY_BANK_STATEMENT_CSV', 'Bank statement CSV content must be a non-empty string.');
    }
    if (
      this.#keyRegistry &&
      keyRegistry &&
      keyRegistry !== this.#keyRegistry &&
      keyRegistry !== this.#boundKeyRegistryInput
    ) {
      throw makeErr(
        'ERR_CALLER_DEPENDENCY_OVERRIDE_FORBIDDEN',
        'Caller cannot override the bound TrustedProviderKeyRegistry.'
      );
    }
    const effKeyRegistry = this.#keyRegistry || keyRegistry;

    const resolvedSourceId =
      sourceId && String(sourceId).trim()
        ? String(sourceId).trim()
        : `SRC-BANK-${sha256(rawText).slice(0, 12).toUpperCase()}`;

    const actualSha256 = sha256(rawText).toLowerCase();
    const targetAcct = normalizeBankAccountId(bankOriginProof?.accountId || defaultAccountId || '');

    const cryptoReceipt = await verifyBankOriginProof({
      proof: bankOriginProof,
      actualSourceSha256: actualSha256,
      accountId: targetAcct,
      tenantId: tenantContext.tenantId,
      legalEntityId: tenantContext.legalEntityId || null,
      keyRegistry: effKeyRegistry,
      nowIso,
    });

    const replayKey = `${cryptoReceipt.providerId}::${cryptoReceipt.tenantId}::${cryptoReceipt.statementRef}`;
    if (this.#usedBankOriginProofKeys.has(replayKey)) {
      throw makeErr(
        'ERR_BANK_ORIGIN_PROOF_REPLAY_DETECTED',
        `Bank-origin proof statementRef "${cryptoReceipt.statementRef}" from provider "${cryptoReceipt.providerId}" has already been ingested.`
      );
    }

    const trustedList = [...this.#trustedAccountsById.values()];
    const baseResult = ingestBankStatementCsv({
      rawText,
      filename,
      sourceId: resolvedSourceId,
      tenantContext,
      trustedAccounts: trustedList,
      defaultAccountId: defaultAccountId || cryptoReceipt.accountId,
      dateColumnMapping,
      dateMappingConfirmedBy,
      decimalProfile,
      dateOrder,
      userAttested: false,
      ingestedAt,
    });

    for (const tx of baseResult.transactions) {
      if (normalizeBankAccountId(tx.accountId) !== cryptoReceipt.accountId) {
        throw makeErr(
          'ERR_PROOF_ACCOUNT_MISMATCH',
          `Transaction "${tx.transactionId}" account "${tx.accountId}" does not match signed bank-origin proof account "${cryptoReceipt.accountId}".`
        );
      }
    }

    this.#usedBankOriginProofKeys.add(replayKey);

    const upgradedAuthRec = Object.freeze({
      ...baseResult.sourceAuthenticityRecord,
      sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED,
      cryptoReceipt,
      bankOriginProof: Object.freeze({ ...bankOriginProof }),
    });

    const upgradedTransactions = baseResult.transactions.map((tx) =>
      freezeRowSnapshot({
        ...tx,
        sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED,
      })
    );

    this.#registerIngestedResult(
      baseResult.artifact,
      baseResult.rawText,
      upgradedTransactions,
      upgradedAuthRec
    );

    return {
      ...baseResult,
      transactions: upgradedTransactions,
      sourceAuthenticityRecord: upgradedAuthRec,
      cryptoReceipt,
    };
  }

  ingestDocumentaryCsv(params) {
    const result = ingestDocumentaryEvidenceCsv(params);
    const authRec = Object.freeze({
      sourceId: result.artifact.sourceId,
      sourceSha256: result.artifact.sourceSha256,
      sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.USER_ATTESTED_BANK_DOCUMENT,
      contentIntegrityVerified: true,
      contentIntegrityNote: 'SHA-256 proves file consistency only, NOT external origin authenticity.',
      attestedBy: params?.tenantContext?.actor || null,
      bankOriginProof: null,
      humanReview: null,
      invalidation: null,
    });
    this.#registerIngestedResult(result.artifact, result.rawText, result.records, authRec);
    return result;
  }

  getSourceAuthenticity(sourceId) {
    return this.#sourceAuthenticityById.get(sourceId) || null;
  }

  recordSourceHumanReview({
    sourceId,
    reviewerName,
    reviewerRole = 'FINANCE_CONTROLLER',
    reviewNotes = '',
    expectedSourceSha256 = null,
  }) {
    const stored = this.#sourcesById.get(sourceId);
    const prevAuth = this.#sourceAuthenticityById.get(sourceId);
    if (!stored || !prevAuth) {
      throw makeErr('ERR_SOURCE_NOT_INGESTED', `Source "${sourceId}" has not been ingested.`);
    }
    if (prevAuth.sourceAuthenticity === SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED) {
      throw makeErr('ERR_SOURCE_AUTHENTICITY_INVALIDATED', `Source "${sourceId}" authenticity has been invalidated.`);
    }
    if (prevAuth.sourceAuthenticity === SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED) {
      throw makeErr(
        'ERR_CANNOT_DOWNGRADE_BANK_ORIGIN_AUTHENTICATED',
        `Source "${sourceId}" is BANK_ORIGIN_AUTHENTICATED and cannot be downgraded to HUMAN_REVIEWED_BANK_DOCUMENT.`
      );
    }
    if (!reviewerName || !String(reviewerName).trim()) {
      throw makeErr('ERR_REVIEWER_IDENTITY_REQUIRED', 'reviewerName is required to record source human review.');
    }
    const actualSha = sha256(stored.rawText).toLowerCase();
    if (expectedSourceSha256 && String(expectedSourceSha256).trim().toLowerCase() !== actualSha) {
      throw makeErr('ERR_SOURCE_CONTENT_HASH_MISMATCH', 'expectedSourceSha256 does not match actual source SHA-256.');
    }

    const humanReview = Object.freeze({
      reviewedBy: String(reviewerName).trim(),
      reviewerRole: String(reviewerRole || 'FINANCE_CONTROLLER').trim(),
      reviewedAt: new Date().toISOString(),
      reviewNotes: String(reviewNotes || '').trim(),
      verifiedSourceSha256: actualSha,
      identityAssurance: IDENTITY_ASSURANCE_LEVEL.MANUALLY_RECORDED_UNAUTHENTICATED,
      authenticatedIdentity: false,
      cryptographicallyVerified: false,
      bankOriginAuthenticated: false,
    });

    const updatedAuth = Object.freeze({
      ...prevAuth,
      sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT,
      humanReview,
    });
    this.#sourceAuthenticityById.set(sourceId, updatedAuth);

    for (const [key, row] of this.#rowsByKey.entries()) {
      if (row.sourceId === sourceId) {
        const updatedRow = freezeRowSnapshot({
          ...row,
          sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT,
        });
        this.#rowsByKey.set(key, updatedRow);
        this.#rowsByCanonicalHash.set(updatedRow.canonicalRowHash, updatedRow);
      }
    }
    return updatedAuth;
  }

  invalidateSourceAuthenticity({ sourceId, actorName, reason }) {
    const prevAuth = this.#sourceAuthenticityById.get(sourceId);
    if (!prevAuth) {
      throw makeErr('ERR_SOURCE_NOT_INGESTED', `Source "${sourceId}" has not been ingested.`);
    }
    if (!actorName || !String(actorName).trim()) {
      throw makeErr('ERR_INVALIDATION_ACTOR_REQUIRED', 'actorName is required to invalidate source authenticity.');
    }
    if (!reason || !String(reason).trim()) {
      throw makeErr('ERR_INVALIDATION_REASON_REQUIRED', 'reason is required to invalidate source authenticity.');
    }
    const updatedAuth = Object.freeze({
      ...prevAuth,
      sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED,
      invalidation: Object.freeze({
        invalidatedBy: String(actorName).trim(),
        invalidatedAt: new Date().toISOString(),
        reason: String(reason).trim(),
        previousSourceAuthenticity: prevAuth.sourceAuthenticity,
      }),
    });
    this.#sourceAuthenticityById.set(sourceId, updatedAuth);

    for (const [key, row] of this.#rowsByKey.entries()) {
      if (row.sourceId === sourceId) {
        const updatedRow = freezeRowSnapshot({
          ...row,
          sourceAuthenticity: SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED,
        });
        this.#rowsByKey.set(key, updatedRow);
        this.#rowsByCanonicalHash.set(updatedRow.canonicalRowHash, updatedRow);
      }
    }
    return updatedAuth;
  }

  #registerIngestedResult(artifact, rawText, rows, sourceAuthenticityRecord = null) {
    this.#sourcesById.set(artifact.sourceId, Object.freeze({ artifact, rawText }));
    if (sourceAuthenticityRecord) {
      this.#sourceAuthenticityById.set(artifact.sourceId, sourceAuthenticityRecord);
    }
    for (const row of rows) {
      const rowKey = `${row.sourceId}::${row.rowNumber}`;
      const globalTxKey = `${row.tenantId}::${normalizeBankAccountId(row.accountId)}::${row.transactionId}`;
      const isGlobalDup =
        this.#seenGlobalTxKeys.has(globalTxKey) && this.#seenGlobalTxKeys.get(globalTxKey) !== row.canonicalRowHash;
      const enriched = isGlobalDup
        ? freezeRowSnapshot({
            ...row,
            isDuplicateInSource: true,
            warnings: [...(row.warnings || []), 'DUPLICATE_TRANSACTION_ACROSS_IMPORTED_STATEMENTS'],
          })
        : row;
      if (!this.#seenGlobalTxKeys.has(globalTxKey)) {
        this.#seenGlobalTxKeys.set(globalTxKey, row.canonicalRowHash);
      }
      this.#rowsByKey.set(rowKey, enriched);
      this.#rowsByCanonicalHash.set(row.canonicalRowHash, enriched);
    }
  }

  getRowByCanonicalHash(canonicalRowHash) {
    return this.#rowsByCanonicalHash.get(canonicalRowHash) || null;
  }

  listTransactions() {
    return [...this.#rowsByKey.values()]
      .filter((r) => r.evidenceType === 'BANK_STATEMENT_TRANSACTION')
      .map(freezeRowSnapshot);
  }

  listAllRows() {
    return [...this.#rowsByKey.values()].map(freezeRowSnapshot);
  }

  #txKey(row) {
    return `${row.tenantId}::${normalizeBankAccountId(row.accountId)}::${row.transactionId}`;
  }

  getAllocations(row) {
    if (!row) return [];
    const list = this.#allocationsByTxKey.get(this.#txKey(row)) || [];
    return Object.freeze(list.map((a) => Object.freeze({ ...a })));
  }

  getAllocatedMinor(row) {
    if (!row) return 0n;
    const list = this.#allocationsByTxKey.get(this.#txKey(row)) || [];
    return list.reduce((sum, a) => sum + BigInt(a.allocatedMinor), 0n);
  }

  getUnallocatedRemainderMinor(row) {
    if (!row) return 0n;
    const total = BigInt(row.amountMinor);
    const allocated = this.getAllocatedMinor(row);
    return total > allocated ? total - allocated : 0n;
  }

  isTransactionConsumed(row) {
    if (!row) return false;
    if (this.#consumedByCanonicalHash.has(row.canonicalRowHash)) return true;
    return this.#consumedByTxKey.has(this.#txKey(row));
  }

  getConsumption(row) {
    if (!row) return null;
    if (this.#consumedByCanonicalHash.has(row.canonicalRowHash)) {
      return this.#consumedByCanonicalHash.get(row.canonicalRowHash);
    }
    return this.#consumedByTxKey.get(this.#txKey(row)) || null;
  }

  /**
   * Allocates an exact BigInt portion (or full amount) of an ingested transaction to an action/settlement,
   * enforcing conservation (sum of allocations <= transaction amount) and preventing duplicate action realization.
   */
  allocateEvidence(row, { realizationId, settlementId = null, actionId, allocatedMinor = null }) {
    const txKey = this.#txKey(row);
    const txTotal = BigInt(row.amountMinor);
    const alloc = allocatedMinor !== null && allocatedMinor !== undefined ? BigInt(allocatedMinor) : txTotal;
    if (alloc <= 0n) {
      throw makeErr('ERR_INVALID_ALLOCATION_AMOUNT', `Allocated amount must be positive, got ${alloc.toString()}.`);
    }

    const existing = this.#allocationsByTxKey.get(txKey) || [];
    if (existing.some((a) => a.actionId === actionId)) {
      throw makeErr(
        'ERR_DUPLICATE_SETTLEMENT_FOR_ACTION',
        `Transaction "${row.transactionId}" is already allocated to action "${actionId}".`
      );
    }
    const alreadyAllocated = existing.reduce((sum, a) => sum + BigInt(a.allocatedMinor), 0n);
    if (alreadyAllocated + alloc > txTotal) {
      throw makeErr(
        'ERR_ALLOCATION_EXCEEDS_TRANSACTION_AMOUNT',
        `Allocation (${(alreadyAllocated + alloc).toString()}) exceeds bank transaction amount (${txTotal.toString()}).`
      );
    }

    const entry = Object.freeze({
      realizationId,
      settlementId: settlementId || realizationId,
      actionId,
      allocatedMinor: alloc.toString(),
      canonicalRowHash: row.canonicalRowHash,
      transactionId: row.transactionId,
      allocatedAt: new Date().toISOString(),
    });
    const nextList = [...existing, entry];
    this.#allocationsByTxKey.set(txKey, nextList);

    const lock = Object.freeze({
      realizationId,
      settlementId: entry.settlementId,
      actionId,
      canonicalRowHash: row.canonicalRowHash,
      transactionId: row.transactionId,
      allocatedMinor: (alreadyAllocated + alloc).toString(),
      unallocatedRemainderMinor: (txTotal - (alreadyAllocated + alloc)).toString(),
      consumedAt: entry.allocatedAt,
    });
    this.#consumedByCanonicalHash.set(row.canonicalRowHash, lock);
    this.#consumedByTxKey.set(txKey, lock);
    return lock;
  }

  consumeEvidence(row, { realizationId, settlementId = null, actionId, allocatedMinor = null }) {
    return this.allocateEvidence(row, { realizationId, settlementId, actionId, allocatedMinor });
  }

  releaseAllocation(row, { settlementId = null, realizationId = null } = {}) {
    if (!row) return;
    const txKey = this.#txKey(row);
    const existing = this.#allocationsByTxKey.get(txKey) || [];
    const remaining = existing.filter((a) => {
      if (settlementId && a.settlementId === settlementId) return false;
      if (!settlementId && realizationId && a.realizationId === realizationId) return false;
      if (!settlementId && !realizationId) return false;
      return true;
    });
    if (remaining.length === 0) {
      this.#allocationsByTxKey.delete(txKey);
      this.#consumedByCanonicalHash.delete(row.canonicalRowHash);
      this.#consumedByTxKey.delete(txKey);
    } else {
      this.#allocationsByTxKey.set(txKey, remaining);
      const txTotal = BigInt(row.amountMinor);
      const allocSum = remaining.reduce((s, a) => s + BigInt(a.allocatedMinor), 0n);
      const last = remaining[remaining.length - 1];
      const lock = Object.freeze({
        realizationId: last.realizationId,
        settlementId: last.settlementId,
        actionId: last.actionId,
        canonicalRowHash: row.canonicalRowHash,
        transactionId: row.transactionId,
        allocatedMinor: allocSum.toString(),
        unallocatedRemainderMinor: (txTotal - allocSum).toString(),
        consumedAt: last.allocatedAt,
      });
      this.#consumedByCanonicalHash.set(row.canonicalRowHash, lock);
      this.#consumedByTxKey.set(txKey, lock);
    }
  }

  releaseEvidence(row, opts = {}) {
    this.releaseAllocation(row, opts);
  }

  /**
   * Re-verifies raw source content SHA-256, canonical row hash, row fields, tenant/entity ownership,
   * fail-closed account authority, date semantics, currency integrity, and allocation conservation.
   */
  verifyEvidenceRecord({
    evidenceRecord,
    expectedTenantId = null,
    expectedLegalEntityId = null,
    authorizedAccounts = null,
    allowSameRealizationId = null,
    requestedAllocatedMinor = null,
    requireVerifiedBankAuthority = false,
    requireBankValueDate = false,
    requireBankOriginAuthentication = false,
  }) {
    if (!evidenceRecord || typeof evidenceRecord !== 'object') {
      throw makeErr('ERR_ACTUAL_EVIDENCE_RECORD_REQUIRED', 'Evidence record object is required.');
    }

    const sourceId = String(evidenceRecord.sourceId || '').trim();
    const claimedSha256 = String(evidenceRecord.sourceSha256 || '').trim().toLowerCase();
    const rowNumber = Number(evidenceRecord.rowNumber);
    if (!sourceId || !SHA256_HEX_RE.test(claimedSha256) || !Number.isInteger(rowNumber) || rowNumber < 2) {
      throw makeErr(
        'ERR_UNVERIFIED_SOURCE_PROVENANCE',
        'Evidence record must reference a valid ingested sourceId, 64-char sourceSha256, and data rowNumber (>= 2).'
      );
    }

    const storedSource = this.#sourcesById.get(sourceId);
    if (!storedSource) {
      throw makeErr(
        'ERR_SOURCE_NOT_INGESTED',
        `Source "${sourceId}" has not been ingested through the trusted parser.`
      );
    }

    const actualSha256 = sha256(storedSource.rawText).toLowerCase();
    if (actualSha256 !== claimedSha256 || actualSha256 !== String(storedSource.artifact.sourceSha256).toLowerCase()) {
      throw makeErr(
        'ERR_SOURCE_CONTENT_HASH_MISMATCH',
        `Recalculated SHA-256 (${actualSha256.slice(0, 12)}...) does not match claimed hash (${claimedSha256.slice(0, 12)}...).`
      );
    }

    const rowKey = `${sourceId}::${rowNumber}`;
    const storedRow = this.#rowsByKey.get(rowKey);
    if (!storedRow) {
      throw makeErr(
        'ERR_SOURCE_ROW_NOT_FOUND',
        `Row ${rowNumber} does not exist as a valid parsed record in source "${sourceId}".`
      );
    }

    const recomputedRowHash = computeCanonicalRowHash({
      sourceId,
      sourceSha256: actualSha256,
      rowNumber,
      rawRow: storedRow.rawRow,
    });
    if (recomputedRowHash !== storedRow.canonicalRowHash) {
      throw makeErr('ERR_CANONICAL_ROW_HASH_TAMPERED', `Row ${rowNumber} failed canonical hash integrity check.`);
    }
    if (evidenceRecord.canonicalRowHash && String(evidenceRecord.canonicalRowHash).toLowerCase() !== recomputedRowHash) {
      throw makeErr(
        'ERR_CANONICAL_ROW_HASH_MISMATCH',
        `Caller canonicalRowHash does not match actual row ${rowNumber} hash.`
      );
    }

    // Tenant & legal entity isolation
    if (expectedTenantId && storedRow.tenantId !== String(expectedTenantId)) {
      throw makeErr(
        'ERR_EVIDENCE_TENANT_MISMATCH',
        `Evidence row belongs to tenant "${storedRow.tenantId}", expected "${expectedTenantId}".`
      );
    }
    if (expectedLegalEntityId && storedRow.legalEntityId && storedRow.legalEntityId !== String(expectedLegalEntityId)) {
      throw makeErr(
        'ERR_EVIDENCE_LEGAL_ENTITY_MISMATCH',
        `Evidence row belongs to legal entity "${storedRow.legalEntityId}", expected "${expectedLegalEntityId}".`
      );
    }

    const evAccountNorm = storedRow.evidenceType === 'BANK_STATEMENT_TRANSACTION'
      ? normalizeBankAccountId(evidenceRecord.accountId || evidenceRecord.bankAccountId || '')
      : String(evidenceRecord.accountId || evidenceRecord.bankAccountId || '').trim();
    const rowAccountNorm = storedRow.evidenceType === 'BANK_STATEMENT_TRANSACTION'
      ? normalizeBankAccountId(storedRow.accountId)
      : String(storedRow.accountId).trim();

    if (!evAccountNorm || evAccountNorm !== rowAccountNorm) {
      throw makeErr(
        'ERR_EVIDENCE_ACCOUNT_MISMATCH',
        `Caller account "${evAccountNorm}" does not match actual parsed row account "${rowAccountNorm}".`
      );
    }

    // Track A: Fail-closed bank account authority verification
    if (storedRow.evidenceType === 'BANK_STATEMENT_TRANSACTION') {
      if (Array.isArray(authorizedAccounts) && authorizedAccounts.length > 0 && this.#trustedAccountsById.size > 0) {
        const callerSet = new Set(authorizedAccounts.map(normalizeBankAccountId).filter(Boolean));
        for (const c of callerSet) {
          if (!this.#trustedAccountsById.has(c)) {
            throw makeErr(
              'ERR_CALLER_ACCOUNT_ALLOWLIST_OVERRIDE_FORBIDDEN',
              `Caller-supplied account "${c}" cannot override trusted tenant bank account configuration.`
            );
          }
        }
      }

      const sourceAuthRec = this.#sourceAuthenticityById.get(sourceId);
      const effSourceAuth = sourceAuthRec?.sourceAuthenticity || storedRow.sourceAuthenticity || SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED;
      if (effSourceAuth === SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED) {
        throw makeErr(
          'ERR_SOURCE_AUTHENTICITY_INVALIDATED',
          `Source "${sourceId}" authenticity has been invalidated and cannot support realization.`
        );
      }
      if (effSourceAuth === SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED) {
        if (!sourceAuthRec?.cryptoReceipt) {
          throw makeErr(
            'ERR_MISSING_BANK_ORIGIN_CRYPTO_RECEIPT',
            `Source "${sourceId}" lacks a verified cryptographic receipt.`
          );
        }
        if (this.#keyRegistry) {
          this.#keyRegistry.assertKeyActive(sourceAuthRec.cryptoReceipt.keyId, {
            providerId: sourceAuthRec.cryptoReceipt.providerId,
            purpose: PROOF_PURPOSE.BANK_ORIGIN,
          });
        }
      }
      if (requireBankOriginAuthentication && effSourceAuth !== SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED) {
        throw makeErr(
          'ERR_BANK_ORIGIN_AUTHENTICATION_REQUIRED',
          `Source "${sourceId}" has authenticity "${effSourceAuth}"; BANK_CONFIRMED_CASH requires BANK_ORIGIN_AUTHENTICATED.`
        );
      }

      if (requireVerifiedBankAuthority) {
        if (
          storedRow.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.USER_ATTESTED ||
          storedRow.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED ||
          storedRow.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.DOCUMENT_MANUALLY_REVIEWED
        ) {
          throw makeErr(
            'ERR_UNVERIFIED_BANK_ACCOUNT_FOR_CONFIRMED_CASH',
            `Bank account "${rowAccountNorm}" is only ${storedRow.accountAuthorityState} and cannot support BANK_CONFIRMED_CASH.`
          );
        }
        if (storedRow.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED) {
          throw makeErr(
            'ERR_UNAUTHORIZED_BANK_ACCOUNT',
            `Bank account "${rowAccountNorm}" has ACCOUNT_AUTHORITY_UNVERIFIED (missing trusted tenant account authorization).`
          );
        }
        if (!storedRow.accountAuthorized || storedRow.accountAuthorityState !== ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED) {
          throw makeErr(
            'ERR_UNAUTHORIZED_BANK_ACCOUNT',
            `Bank account "${rowAccountNorm}" is not independently verified (${storedRow.accountAuthorityState}) for tenant "${storedRow.tenantId}".`
          );
        }
        const acctRec = this.#trustedAccountsById.get(rowAccountNorm);
        if (acctRec?.verifiedCryptoReceipt && this.#keyRegistry) {
          this.#keyRegistry.assertKeyActive(acctRec.verifiedCryptoReceipt.keyId, {
            providerId: acctRec.verifiedCryptoReceipt.providerId,
            purpose: PROOF_PURPOSE.ACCOUNT_OWNERSHIP,
          });
        }
      } else if (
        storedRow.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED ||
        storedRow.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.NOT_AUTHORIZED
      ) {
        throw makeErr(
          'ERR_UNAUTHORIZED_BANK_ACCOUNT',
          `Bank account "${rowAccountNorm}" is not authorized (${storedRow.accountAuthorityState}) for tenant "${storedRow.tenantId}".`
        );
      }

      // Track B: Strict date semantics verification
      if (requireBankValueDate && (storedRow.dateQuarantined || storedRow.dateRole !== DATE_SEMANTIC_ROLE.BANK_VALUE_DATE || !storedRow.valueDate)) {
        throw makeErr(
          'ERR_AMBIGUOUS_OR_UNVERIFIED_BANK_DATE',
          `Row ${rowNumber} date (${storedRow.dateRole}, source="${storedRow.dateProvenance?.sourceFieldName}") is quarantined or not a verified BANK_VALUE_DATE.`
        );
      }

      // Track C: Strict currency integrity verification
      if (storedRow.currencyQuarantined) {
        throw makeErr(
          'ERR_CURRENCY_INTEGRITY_QUARANTINED',
          storedRow.currencyQuarantineReason || `Row ${rowNumber} failed currency integrity verification.`
        );
      }
    }

    const evTxId = String(evidenceRecord.transactionId || evidenceRecord.evidenceRef || '').trim();
    if (!evTxId || evTxId !== storedRow.transactionId) {
      throw makeErr(
        'ERR_EVIDENCE_TRANSACTION_ID_MISMATCH',
        `Caller transactionId "${evTxId}" does not match actual parsed row transactionId "${storedRow.transactionId}".`
      );
    }

    const evDate = evidenceRecord.valueDate || evidenceRecord.bankValueDate || evidenceRecord.evidenceDate;
    if (evDate !== storedRow.valueDate) {
      throw makeErr(
        'ERR_EVIDENCE_DATE_MISMATCH',
        `Caller date "${evDate}" does not match actual parsed row date "${storedRow.valueDate}".`
      );
    }

    const evCurrency = normalizeCurrency(evidenceRecord.currency || '');
    if (evCurrency !== storedRow.currency) {
      throw makeErr(
        'ERR_EVIDENCE_CURRENCY_MISMATCH',
        `Caller currency "${evCurrency}" does not match actual parsed row currency "${storedRow.currency}".`
      );
    }

    if (typeof evidenceRecord.amountMinor === 'number' && !Number.isInteger(evidenceRecord.amountMinor)) {
      throw makeErr('ERR_FLOAT_REALIZATION_AMOUNT_FORBIDDEN', `("${evidenceRecord.amountMinor}")`);
    }
    const evAmount = BigInt(evidenceRecord.amountMinor);
    if (evAmount !== BigInt(storedRow.amountMinor)) {
      throw makeErr(
        'ERR_EVIDENCE_ROW_AMOUNT_MISMATCH',
        `Caller amount (${evAmount.toString()}) does not match actual parsed row amount (${storedRow.amountMinor.toString()}).`
      );
    }

    if (evidenceRecord.evidenceType !== storedRow.evidenceType) {
      throw makeErr(
        'ERR_EVIDENCE_TYPE_MISMATCH',
        `Caller evidenceType "${evidenceRecord.evidenceType}" does not match parsed row type "${storedRow.evidenceType}".`
      );
    }

    if (storedRow.isDuplicateInSource) {
      throw makeErr(
        'ERR_DUPLICATE_SOURCE_TRANSACTION',
        `Transaction "${storedRow.transactionId}" at row ${rowNumber} is flagged as a duplicate and cannot be realized.`
      );
    }

    const existingLock = this.getConsumption(storedRow);
    const reqAlloc = requestedAllocatedMinor !== null && requestedAllocatedMinor !== undefined
      ? BigInt(requestedAllocatedMinor)
      : BigInt(storedRow.amountMinor);
    const remaining = this.getUnallocatedRemainderMinor(storedRow);
    if (existingLock && existingLock.realizationId !== allowSameRealizationId) {
      if (reqAlloc > remaining || remaining === 0n || requestedAllocatedMinor === null) {
        throw makeErr(
          'ERR_EVIDENCE_ALREADY_CONSUMED',
          `Transaction "${storedRow.transactionId}" is already bound to realization "${existingLock.realizationId}" (action "${existingLock.actionId}").`
        );
      }
    }

    return storedRow;
  }

  isSourceCryptographicallyActive(sourceId) {
    const rec = this.#sourceAuthenticityById.get(sourceId);
    if (!rec) return Object.freeze({ active: false, reason: 'SOURCE_NOT_INGESTED' });
    if (rec.sourceAuthenticity === SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED) {
      return Object.freeze({ active: false, reason: 'SOURCE_AUTHENTICITY_INVALIDATED' });
    }
    if (rec.sourceAuthenticity === SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED) {
      if (!rec.cryptoReceipt) return Object.freeze({ active: false, reason: 'MISSING_BANK_ORIGIN_CRYPTO_RECEIPT' });
      if (this.#keyRegistry) {
        const st = this.#keyRegistry.getKeyStatus(rec.cryptoReceipt.keyId);
        if (st.status !== 'ACTIVE') {
          return Object.freeze({ active: false, reason: `PROVIDER_KEY_${st.status}` });
        }
      }
    }
    return Object.freeze({ active: true, reason: null });
  }

  isAccountCryptographicallyActive(accountId) {
    const norm = normalizeBankAccountId(accountId);
    const acct = this.#trustedAccountsById.get(norm);
    if (!acct) return Object.freeze({ active: false, reason: 'UNKNOWN_BANK_ACCOUNT' });
    if (acct.authorityState !== ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED) {
      return Object.freeze({ active: false, reason: `ACCOUNT_${acct.authorityState}` });
    }
    if (acct.verifiedCryptoReceipt && this.#keyRegistry) {
      const st = this.#keyRegistry.getKeyStatus(acct.verifiedCryptoReceipt.keyId);
      if (st.status !== 'ACTIVE') {
        return Object.freeze({ active: false, reason: `ACCOUNT_KEY_${st.status}` });
      }
    }
    return Object.freeze({ active: true, reason: null });
  }
}

/**
 * Explainable candidate matching between parsed bank transactions and ActionCenter actions/findings.
 * NEVER auto-confirms; surfaces explicit match reasons, confidence score, and ambiguity disclosures.
 * Cycle 2.2.1 Track E: Requires exact amount equality + unique business ref + verified account/date/currency
 * for EXACT_CANDIDATE; quarantines over-allocation risks & grouped deposits.
 */
export function matchBankTransactionsToActions({
  transactions = [],
  actions = [],
  findings = [],
  evidenceRegistry = null,
  realizationLedger = null,
}) {
  const findingById = new Map(findings.map((f) => [f.findingId, f]));
  const ledgerSummary = realizationLedger && typeof realizationLedger.summarize === 'function'
    ? realizationLedger.summarize()
    : null;
  const realizedByActionId = new Map(
    (ledgerSummary?.records || []).map((r) => [r.actionId, BigInt(r.observedRealizedMinor || '0')])
  );

  const matches = [];

  for (const tx of transactions) {
    const unallocatedTxMinor = evidenceRegistry
      ? evidenceRegistry.getUnallocatedRemainderMinor(tx)
      : BigInt(tx.amountMinor);

    if (evidenceRegistry?.isTransactionConsumed(tx) && unallocatedTxMinor === 0n) {
      const lock = evidenceRegistry.getConsumption(tx);
      matches.push({
        transaction: tx,
        unallocatedMinor: '0',
        matchStatus: 'ALREADY_REALIZED',
        confidenceScore: 100,
        candidates: [],
        ambiguityReasons: [],
        matchReasons: [`Already bound to realization ${lock.realizationId} (${lock.actionId})`],
      });
      continue;
    }

    if (tx.isDuplicateInSource) {
      matches.push({
        transaction: tx,
        unallocatedMinor: unallocatedTxMinor.toString(),
        matchStatus: 'DUPLICATE_TX',
        confidenceScore: 0,
        candidates: [],
        ambiguityReasons: [`Duplicate of row ${tx.duplicateOfRow || 'earlier import'}`],
        matchReasons: [],
      });
      continue;
    }

    if (tx.dateQuarantined || tx.dateRole !== DATE_SEMANTIC_ROLE.BANK_VALUE_DATE || !tx.valueDate) {
      matches.push({
        transaction: tx,
        unallocatedMinor: unallocatedTxMinor.toString(),
        matchStatus: 'QUARANTINED_DATE',
        confidenceScore: 0,
        candidates: [],
        ambiguityReasons: [tx.dateQuarantineReason || 'UNVERIFIED_BANK_VALUE_DATE'],
        matchReasons: [],
      });
      continue;
    }

    if (tx.currencyQuarantined) {
      matches.push({
        transaction: tx,
        unallocatedMinor: unallocatedTxMinor.toString(),
        matchStatus: 'QUARANTINED_CURRENCY',
        confidenceScore: 0,
        candidates: [],
        ambiguityReasons: [tx.currencyQuarantineReason || 'CURRENCY_INTEGRITY_QUARANTINED'],
        matchReasons: [],
      });
      continue;
    }

    if (tx.sourceAuthenticity === SOURCE_AUTHENTICITY_STATE.AUTHENTICITY_INVALIDATED) {
      matches.push({
        transaction: tx,
        unallocatedMinor: unallocatedTxMinor.toString(),
        matchStatus: 'INVALIDATED_SOURCE',
        confidenceScore: 0,
        candidates: [],
        ambiguityReasons: ['Source authenticity has been invalidated'],
        matchReasons: [],
      });
      continue;
    }

    if (
      tx.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.ACCOUNT_AUTHORITY_UNVERIFIED ||
      tx.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.NOT_AUTHORIZED
    ) {
      matches.push({
        transaction: tx,
        unallocatedMinor: unallocatedTxMinor.toString(),
        matchStatus: 'UNAUTHORIZED_ACCOUNT',
        confidenceScore: 0,
        candidates: [],
        ambiguityReasons: [`Account ${tx.accountId} authority is ${tx.accountAuthorityState} (account not onboarded or unauthorized)`],
        matchReasons: [],
      });
      continue;
    }

    const candidates = [];
    const remUpper = `${tx.remittanceInfo} ${tx.transactionId}`.toUpperCase();
    const txMinor = unallocatedTxMinor;

    for (const act of actions) {
      if (act.status === 'REJECTED_BY_HUMAN' || act.status === 'BLOCKED_PENDING_LEGAL_DECISION') continue;
      if (act.currency !== tx.currency) continue;
      if (txMinor <= 0n) continue;

      const f = findingById.get(act.findingId);
      const reasons = [];
      let score = 0;

      const actExpectedMinor = BigInt(act.expectedImpactMinor || '0');
      const alreadyRealized = realizedByActionId.get(act.actionId) || 0n;
      const outstandingMinor = actExpectedMinor > alreadyRealized ? actExpectedMinor - alreadyRealized : 0n;

      const exactAmount = outstandingMinor > 0n && txMinor === outstandingMinor;
      const partialAmount = outstandingMinor > 0n && txMinor < outstandingMinor;
      const exceedsOutstanding = outstandingMinor > 0n && txMinor > outstandingMinor;

      if (exactAmount) {
        score += 45;
        reasons.push('EXACT_AMOUNT_MATCH');
      } else if (partialAmount) {
        score += 20;
        reasons.push('PARTIAL_AMOUNT_MATCH');
      } else if (exceedsOutstanding) {
        reasons.push('EXCEEDS_ACTION_OUTSTANDING_AMOUNT');
      }

      let hasUniqueBusinessRef = false;
      if (act.findingId && remUpper.includes(String(act.findingId).toUpperCase())) {
        score += 35;
        reasons.push('FINDING_ID_IN_REMITTANCE');
        hasUniqueBusinessRef = true;
      }
      if (act.actionId && remUpper.includes(String(act.actionId).toUpperCase())) {
        score += 35;
        reasons.push('ACTION_ID_IN_REMITTANCE');
        hasUniqueBusinessRef = true;
      }

      const objIds = f?.evidence?.objectIds || [];
      for (const oid of objIds) {
        const shortId = String(oid).split('::').pop();
        if (shortId && shortId.length >= 4 && remUpper.includes(shortId.toUpperCase())) {
          score += 30;
          reasons.push(`OBJECT_REF_MATCH(${shortId})`);
          hasUniqueBusinessRef = true;
          break;
        }
      }

      if (tx.counterparty && f?.explanation && f.explanation.toUpperCase().includes(tx.counterparty.toUpperCase())) {
        score += 15;
        reasons.push('COUNTERPARTY_NAME_MATCH');
      }

      if (score >= 20) {
        candidates.push({
          actionId: act.actionId,
          findingId: act.findingId,
          title: act.title,
          actionStatus: act.status,
          eligibleForRealization: act.status === 'EXECUTED_LOCALLY',
          expectedImpactMinor: act.expectedImpactMinor,
          outstandingMinor: outstandingMinor.toString(),
          currency: act.currency,
          exactAmount,
          partialAmount,
          exceedsOutstanding,
          hasUniqueBusinessRef,
          confidenceScore: Math.min(100, score),
          reasons,
        });
      }
    }

    candidates.sort((a, b) => b.confidenceScore - a.confidenceScore);

    const ambiguityReasons = [];
    const top = candidates[0] || null;

    if (candidates.length > 1) {
      ambiguityReasons.push(`MULTIPLE_CANDIDATE_ACTIONS(${candidates.length} actions match amount/references)`);
    }
    if (candidates.some((c) => c.partialAmount)) {
      ambiguityReasons.push('PARTIAL_SETTLEMENT_AMOUNT_DIFFERS_FROM_EXPECTED_IMPACT');
    }
    if (candidates.some((c) => c.exceedsOutstanding)) {
      ambiguityReasons.push('TRANSACTION_EXCEEDS_ACTION_OUTSTANDING_AMOUNT');
    }
    if (top && top.hasUniqueBusinessRef && !top.exactAmount) {
      ambiguityReasons.push('EXACT_REFERENCE_BUT_AMOUNT_MISMATCH');
    }
    if (candidates.some((c) => !c.eligibleForRealization)) {
      ambiguityReasons.push('TARGET_ACTION_NOT_YET_EXECUTED_LOCALLY');
    }

    // Detect grouped deposits potentially covering multiple actions (1:N split not yet supported)
    const refMatchedCandidates = candidates.filter((c) => c.hasUniqueBusinessRef);
    const isGroupedDeposit =
      refMatchedCandidates.length > 1 ||
      (candidates.length > 1 && top && top.exceedsOutstanding);
    if (isGroupedDeposit) {
      ambiguityReasons.push('GROUPED_DEPOSIT_MULTI_ACTION_SPLIT_NOT_SUPPORTED');
    }

    let matchStatus = 'UNMATCHED';
    if (isGroupedDeposit) {
      matchStatus = 'QUARANTINED_GROUPED_DEPOSIT';
    } else if (
      candidates.length === 1 &&
      top.exactAmount &&
      top.hasUniqueBusinessRef &&
      top.eligibleForRealization &&
      ambiguityReasons.length === 0
    ) {
      matchStatus = 'EXACT_CANDIDATE';
    } else if (candidates.length >= 1) {
      matchStatus = 'PARTIAL_OR_AMBIGUOUS';
    }

    matches.push({
      transaction: tx,
      unallocatedMinor: unallocatedTxMinor.toString(),
      matchStatus,
      confidenceScore: top?.confidenceScore || 0,
      candidates,
      ambiguityReasons,
      matchReasons: top?.reasons || [],
    });
  }

  return matches;
}
