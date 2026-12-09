// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Explicitly mapped supplier/AP/payment source normalization.
//
// This module intentionally does not guess column meanings. A caller
// must provide a confirmed mapping or a constant value. This keeps
// ingestion compatible with PR #18's mapping-confirmation model while
// allowing reconciliation-specific supplier-statement fields.

import {
  normalizeCurrency,
  parseMoneyToMinor,
} from '../platform/contracts.js';
import { normalizeDocRef } from '../domain/identity-correlation.js';
import {
  AMOUNT_CONVENTION,
  BALANCE_EFFECT,
  createEvidencePointer,
  createReconciliationLine,
  normalizeIsoDate,
  normalizeScope,
  optionalText,
  RECONCILIATION_LINE_KIND,
  RECONCILIATION_SOURCE_KIND,
  SOURCE_AUTHENTICITY_CLAIM,
  stableRecoveryId,
} from './contracts.js';

const LINE_KIND_VALUES = new Set(
  Object.values(RECONCILIATION_LINE_KIND),
);

const DEFAULT_EFFECT_BY_LINE_KIND = Object.freeze({
  [RECONCILIATION_LINE_KIND.OPENING_BALANCE]:
    BALANCE_EFFECT.NO_PAYABLE_EFFECT,
  [RECONCILIATION_LINE_KIND.CLOSING_BALANCE]:
    BALANCE_EFFECT.NO_PAYABLE_EFFECT,
  [RECONCILIATION_LINE_KIND.INVOICE]:
    BALANCE_EFFECT.INCREASE_PAYABLE,
  [RECONCILIATION_LINE_KIND.CREDIT_NOTE]:
    BALANCE_EFFECT.DECREASE_PAYABLE,
  [RECONCILIATION_LINE_KIND.PAYMENT]:
    BALANCE_EFFECT.DECREASE_PAYABLE,
  [RECONCILIATION_LINE_KIND.ADJUSTMENT]:
    BALANCE_EFFECT.UNKNOWN,
  [RECONCILIATION_LINE_KIND.REVERSAL]:
    BALANCE_EFFECT.UNKNOWN,
  [RECONCILIATION_LINE_KIND.PURCHASE_ORDER]:
    BALANCE_EFFECT.NO_PAYABLE_EFFECT,
  [RECONCILIATION_LINE_KIND.RECEIPT]:
    BALANCE_EFFECT.NO_PAYABLE_EFFECT,
  [RECONCILIATION_LINE_KIND.GL_POSTING]:
    BALANCE_EFFECT.UNKNOWN,
  [RECONCILIATION_LINE_KIND.UNKNOWN]:
    BALANCE_EFFECT.UNKNOWN,
});

const CANONICAL_MAPPING_FIELDS = Object.freeze([
  'sourceRecordId',
  'lineKind',
  'supplierId',
  'supplierAccountId',
  'supplierName',
  'supplierTaxId',
  'supplierIban',
  'legalEntityAccountId',
  'primaryReference',
  'alternateReferences',
  'allocationReferences',
  'documentDate',
  'dueDate',
  'postingDate',
  'valueDate',
  'statementPeriodStart',
  'statementPeriodEnd',
  'currency',
  'amount',
  'debitAmount',
  'creditAmount',
  'openingBalance',
  'closingBalance',
  'runningBalance',
  'quantityMicro',
  'unitPrice',
  'purchaseOrderReference',
  'receiptReference',
  'reversalReference',
]);

function fail(code, detail = '') {
  const error = new Error(
    detail ? `${code}: ${detail}` : code,
  );
  error.code = code;
  throw error;
}

function normalizeHeader(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function buildCaseInsensitiveRow(row = {}) {
  const map = new Map();

  for (const [key, value] of Object.entries(row)) {
    map.set(normalizeHeader(key), {
      sourceHeader: key,
      value,
    });
  }

  return map;
}

function readMappedField(
  indexedRow,
  mapping,
  constants,
  canonicalField,
) {
  if (
    Object.prototype.hasOwnProperty.call(
      constants,
      canonicalField,
    )
  ) {
    return {
      value: constants[canonicalField],
      sourceHeader: null,
      fromConstant: true,
    };
  }

  const configuredHeader = mapping[canonicalField];

  if (!configuredHeader) {
    return {
      value: null,
      sourceHeader: null,
      fromConstant: false,
    };
  }

  const result = indexedRow.get(
    normalizeHeader(configuredHeader),
  );

  if (!result) {
    return {
      value: null,
      sourceHeader: String(configuredHeader),
      fromConstant: false,
      missingMappedHeader: true,
    };
  }

  return {
    value: result.value,
    sourceHeader: result.sourceHeader,
    fromConstant: false,
  };
}

function splitReferences(value) {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .map(normalizeDocRef)
          .filter(Boolean),
      ),
    ];
  }

  const raw = String(value ?? '').trim();
  if (!raw) return [];

  return [
    ...new Set(
      raw
        .split(/[;,|\n]+/)
        .map(normalizeDocRef)
        .filter(Boolean),
    ),
  ];
}

function normalizeIdentifier(value) {
  const result = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

  return result || null;
}

function normalizeTaxIdentifier(value) {
  const result = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  return result || null;
}

function normalizeIban(value) {
  const result = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  return result || null;
}

function resolveLineKind(
  rawValue,
  {
    lineKindValueMap = {},
    unknownLineKindPolicy = 'REJECT',
  } = {},
) {
  const raw = String(rawValue ?? '').trim();

  if (!raw) {
    if (unknownLineKindPolicy === 'PRESERVE_UNKNOWN') {
      return RECONCILIATION_LINE_KIND.UNKNOWN;
    }

    fail(
      'ERR_RECOVERY_LINE_KIND_REQUIRED',
      'Map lineKind or configure constants.lineKind',
    );
  }

  if (LINE_KIND_VALUES.has(raw)) return raw;

  const mapped =
    lineKindValueMap[raw] ||
    lineKindValueMap[raw.toUpperCase()] ||
    lineKindValueMap[normalizeHeader(raw)];

  if (mapped && LINE_KIND_VALUES.has(mapped)) {
    return mapped;
  }

  if (unknownLineKindPolicy === 'PRESERVE_UNKNOWN') {
    return RECONCILIATION_LINE_KIND.UNKNOWN;
  }

  fail(
    'ERR_UNMAPPED_RECOVERY_LINE_KIND',
    `"${raw}" has no confirmed mapping`,
  );
}

function determineEffect({
  lineKind,
  configuredEffect = null,
  amountMinor,
}) {
  if (configuredEffect) return configuredEffect;

  const defaultEffect =
    DEFAULT_EFFECT_BY_LINE_KIND[lineKind];

  if (
    defaultEffect &&
    defaultEffect !== BALANCE_EFFECT.UNKNOWN
  ) {
    return defaultEffect;
  }

  const amount = BigInt(amountMinor);

  if (amount > 0n) {
    return BALANCE_EFFECT.INCREASE_PAYABLE;
  }

  if (amount < 0n) {
    return BALANCE_EFFECT.DECREASE_PAYABLE;
  }

  return BALANCE_EFFECT.NO_PAYABLE_EFFECT;
}

function applyExpectedSign(amountMinor, effect) {
  const amount = BigInt(amountMinor);
  const absolute = amount < 0n ? -amount : amount;

  if (effect === BALANCE_EFFECT.INCREASE_PAYABLE) {
    return absolute;
  }

  if (effect === BALANCE_EFFECT.DECREASE_PAYABLE) {
    return -absolute;
  }

  if (effect === BALANCE_EFFECT.NO_PAYABLE_EFFECT) {
    return 0n;
  }

  return amount;
}

function parseOptionalMoney(
  value,
  currency,
  decimalProfile,
) {
  if (
    value === null ||
    value === undefined ||
    String(value).trim() === ''
  ) {
    return null;
  }

  return parseMoneyToMinor(
    value,
    currency,
    decimalProfile,
  );
}

function parseMappedAmount({
  amountConvention,
  amountValue,
  debitValue,
  creditValue,
  currency,
  decimalProfile,
  lineKind,
  configuredEffect,
}) {
  if (
    amountConvention ===
    AMOUNT_CONVENTION.DEBIT_CREDIT_COLUMNS
  ) {
    const debit =
      parseOptionalMoney(
        debitValue,
        currency,
        decimalProfile,
      ) ?? 0n;
    const credit =
      parseOptionalMoney(
        creditValue,
        currency,
        decimalProfile,
      ) ?? 0n;

    if (debit !== 0n && credit !== 0n) {
      fail(
        'ERR_RECOVERY_ROW_HAS_BOTH_DEBIT_AND_CREDIT',
      );
    }

    const amount = debit - credit;
    const effect = determineEffect({
      lineKind,
      configuredEffect,
      amountMinor: amount,
    });

    return {
      amountMinor:
        effect === BALANCE_EFFECT.UNKNOWN
          ? amount
          : applyExpectedSign(amount, effect),
      balanceEffect: effect,
    };
  }

  if (
    amountValue === null ||
    amountValue === undefined ||
    String(amountValue).trim() === ''
  ) {
    if (
      lineKind ===
        RECONCILIATION_LINE_KIND.OPENING_BALANCE ||
      lineKind ===
        RECONCILIATION_LINE_KIND.CLOSING_BALANCE
    ) {
      return {
        amountMinor: 0n,
        balanceEffect: BALANCE_EFFECT.NO_PAYABLE_EFFECT,
      };
    }

    fail('ERR_RECOVERY_AMOUNT_REQUIRED');
  }

  const parsed = parseMoneyToMinor(
    amountValue,
    currency,
    decimalProfile,
  );

  if (
    amountConvention ===
    AMOUNT_CONVENTION.SIGNED_BALANCE_EFFECT
  ) {
    return {
      amountMinor: parsed,
      balanceEffect: determineEffect({
        lineKind,
        configuredEffect,
        amountMinor: parsed,
      }),
    };
  }

  if (
    amountConvention ===
    AMOUNT_CONVENTION.ABSOLUTE_WITH_LINE_KIND
  ) {
    const effect = determineEffect({
      lineKind,
      configuredEffect,
      amountMinor: parsed,
    });

    if (effect === BALANCE_EFFECT.UNKNOWN) {
      fail(
        'ERR_RECOVERY_BALANCE_EFFECT_REQUIRED',
        `Line kind "${lineKind}" does not determine the sign`,
      );
    }

    return {
      amountMinor: applyExpectedSign(parsed, effect),
      balanceEffect: effect,
    };
  }

  fail(
    'ERR_INVALID_RECOVERY_AMOUNT_CONVENTION',
    String(amountConvention),
  );
}

function collectFieldReferences(
  resolvedFields,
) {
  const references = {};

  for (const [canonicalField, field] of Object.entries(
    resolvedFields,
  )) {
    if (field?.sourceHeader) {
      references[canonicalField] =
        field.sourceHeader;
    }
  }

  return references;
}

function assertMapping(mapping = {}) {
  const unknownFields = Object.keys(mapping).filter(
    (field) =>
      !CANONICAL_MAPPING_FIELDS.includes(field),
  );

  if (unknownFields.length) {
    fail(
      'ERR_UNKNOWN_RECOVERY_MAPPING_FIELDS',
      unknownFields.join(', '),
    );
  }
}

function validateSourceDescriptor(source = {}) {
  const sourceId = String(source.sourceId ?? '').trim();
  const sourceKind = source.sourceKind;

  if (!sourceId) {
    fail('ERR_RECOVERY_SOURCE_ID_REQUIRED');
  }

  if (
    !Object.values(
      RECONCILIATION_SOURCE_KIND,
    ).includes(sourceKind)
  ) {
    fail(
      'ERR_INVALID_RECONCILIATION_SOURCE_KIND',
      String(sourceKind),
    );
  }

  return Object.freeze({
    sourceId,
    sourceKind,
    filename: optionalText(source.filename),
    sourceSha256: optionalText(source.sourceSha256),
    authenticityClaim:
      source.authenticityClaim ||
      SOURCE_AUTHENTICITY_CLAIM.USER_SUPPLIED_UNAUTHENTICATED,
    importedAt: optionalText(source.importedAt),
    mappingVersion:
      optionalText(source.mappingVersion) ||
      'RECOVERY_MAPPING_V1',
    mappingConfirmed: Boolean(
      source.mappingConfirmed,
    ),
  });
}

function normalizeRow({
  rawRow,
  zeroBasedIndex,
  scope,
  source,
  mapping,
  constants,
  amountConvention,
  decimalProfile,
  lineKindValueMap,
  balanceEffectValueMap,
  unknownLineKindPolicy,
}) {
  const indexedRow = buildCaseInsensitiveRow(rawRow);
  const resolved = {};

  for (const field of CANONICAL_MAPPING_FIELDS) {
    resolved[field] = readMappedField(
      indexedRow,
      mapping,
      constants,
      field,
    );
  }

  const missingMappedHeaders = Object.entries(resolved)
    .filter(([, value]) => value.missingMappedHeader)
    .map(
      ([field, value]) =>
        `${field} -> ${value.sourceHeader}`,
    );

  if (missingMappedHeaders.length) {
    fail(
      'ERR_CONFIRMED_RECOVERY_MAPPING_HEADER_MISSING',
      missingMappedHeaders.join(', '),
    );
  }

  const lineKind = resolveLineKind(
    resolved.lineKind.value,
    {
      lineKindValueMap,
      unknownLineKindPolicy,
    },
  );

  const currency = normalizeCurrency(
    resolved.currency.value,
  );

  const rawConfiguredEffect =
    resolved.balanceEffect?.value ||
    constants.balanceEffect ||
    null;

  const configuredEffect = rawConfiguredEffect
    ? balanceEffectValueMap[rawConfiguredEffect] ||
      balanceEffectValueMap[
        String(rawConfiguredEffect).toUpperCase()
      ] ||
      rawConfiguredEffect
    : null;

  const parsedAmount = parseMappedAmount({
    amountConvention,
    amountValue: resolved.amount.value,
    debitValue: resolved.debitAmount.value,
    creditValue: resolved.creditAmount.value,
    currency,
    decimalProfile,
    lineKind,
    configuredEffect,
  });

  const primaryReference = optionalText(
    resolved.primaryReference.value,
  );
  const normalizedReference = primaryReference
    ? normalizeDocRef(primaryReference)
    : null;

  const alternateReferences = splitReferences(
    resolved.alternateReferences.value,
  );
  const allocationReferences = splitReferences(
    resolved.allocationReferences.value,
  );

  const sourceRecordId =
    optionalText(resolved.sourceRecordId.value) ||
    stableRecoveryId('SRCREC', {
      sourceId: source.sourceId,
      sourceSha256: source.sourceSha256,
      rowNumber: zeroBasedIndex + 2,
      normalizedReference,
      currency,
      amountMinor:
        parsedAmount.amountMinor.toString(),
    });

  const fieldReferences =
    collectFieldReferences(resolved);

  const evidence = createEvidencePointer({
    sourceId: source.sourceId,
    sourceSha256: source.sourceSha256,
    filename: source.filename,
    rowNumber: zeroBasedIndex + 2,
    fieldReferences,
    recordId: sourceRecordId,
    authenticityClaim:
      source.authenticityClaim,
    limitations: source.sourceSha256
      ? []
      : [
          'No source SHA-256 was supplied by the caller.',
        ],
  });

  const openingBalanceMinor =
    parseOptionalMoney(
      resolved.openingBalance.value,
      currency,
      decimalProfile,
    );

  const closingBalanceMinor =
    parseOptionalMoney(
      resolved.closingBalance.value,
      currency,
      decimalProfile,
    );

  const runningBalanceMinor =
    parseOptionalMoney(
      resolved.runningBalance.value,
      currency,
      decimalProfile,
    );

  const unitPriceMinor =
    parseOptionalMoney(
      resolved.unitPrice.value,
      currency,
      decimalProfile,
    );

  const limitations = [];

  if (!source.mappingConfirmed) {
    limitations.push(
      'Source mapping is not marked as human-confirmed.',
    );
  }

  if (
    !resolved.supplierId.value &&
    !resolved.supplierTaxId.value &&
    !resolved.supplierAccountId.value
  ) {
    limitations.push(
      'Supplier identity is limited to non-deterministic attributes.',
    );
  }

  if (
    source.sourceKind ===
      RECONCILIATION_SOURCE_KIND.BANK_STATEMENT &&
    !resolved.valueDate.value
  ) {
    limitations.push(
      'Bank value date is missing; no generic date was substituted.',
    );
  }

  if (
    lineKind ===
    RECONCILIATION_LINE_KIND.UNKNOWN
  ) {
    limitations.push(
      'Line kind is unresolved and cannot support deterministic financial classification.',
    );
  }

  return createReconciliationLine({
    scope,
    sourceKind: source.sourceKind,
    lineKind,
    sourceRecordId,
    supplierId: normalizeIdentifier(
      resolved.supplierId.value,
    ),
    supplierAccountId: normalizeIdentifier(
      resolved.supplierAccountId.value,
    ),
    supplierName: optionalText(
      resolved.supplierName.value,
    ),
    supplierTaxId: normalizeTaxIdentifier(
      resolved.supplierTaxId.value,
    ),
    supplierIban: normalizeIban(
      resolved.supplierIban.value,
    ),
    legalEntityAccountId: normalizeIdentifier(
      resolved.legalEntityAccountId.value,
    ),
    primaryReference,
    normalizedReference,
    alternateReferences,
    allocationReferences,
    documentDate: normalizeIsoDate(
      resolved.documentDate.value,
    ),
    dueDate: normalizeIsoDate(
      resolved.dueDate.value,
    ),
    postingDate: normalizeIsoDate(
      resolved.postingDate.value,
    ),
    valueDate: normalizeIsoDate(
      resolved.valueDate.value,
    ),
    statementPeriodStart: normalizeIsoDate(
      resolved.statementPeriodStart.value,
    ),
    statementPeriodEnd: normalizeIsoDate(
      resolved.statementPeriodEnd.value,
    ),
    currency,
    amountMinor: parsedAmount.amountMinor,
    balanceEffect: parsedAmount.balanceEffect,
    openingBalanceMinor,
    closingBalanceMinor,
    runningBalanceMinor,
    quantityMicro:
      resolved.quantityMicro.value === null ||
      resolved.quantityMicro.value === undefined ||
      String(
        resolved.quantityMicro.value,
      ).trim() === ''
        ? null
        : BigInt(resolved.quantityMicro.value),
    unitPriceMinor,
    purchaseOrderReference: optionalText(
      resolved.purchaseOrderReference.value,
    ),
    receiptReference: optionalText(
      resolved.receiptReference.value,
    ),
    reversalReference: optionalText(
      resolved.reversalReference.value,
    ),
    evidence,
    attributes: {
      importedAt: source.importedAt,
      mappingVersion: source.mappingVersion,
      mappingConfirmed: source.mappingConfirmed,
      rawLineKind: optionalText(
        resolved.lineKind.value,
      ),
    },
    limitations,
  });
}

export function normalizeMappedSource({
  scope,
  source,
  rows,
  mapping = {},
  constants = {},
  amountConvention =
    AMOUNT_CONVENTION.ABSOLUTE_WITH_LINE_KIND,
  decimalProfile = 'STRICT_ISO_DOT',
  lineKindValueMap = {},
  balanceEffectValueMap = {},
  unknownLineKindPolicy = 'REJECT',
  invalidRowPolicy = 'QUARANTINE',
} = {}) {
  const normalizedScope = normalizeScope(scope);
  const normalizedSource =
    validateSourceDescriptor(source);
  assertMapping(mapping);

  if (!Array.isArray(rows)) {
    fail('ERR_RECOVERY_SOURCE_ROWS_ARRAY_REQUIRED');
  }

  if (!normalizedSource.mappingConfirmed) {
    if (
      invalidRowPolicy !== 'QUARANTINE' &&
      invalidRowPolicy !== 'REJECT_SOURCE'
    ) {
      fail(
        'ERR_INVALID_RECOVERY_ROW_POLICY',
        String(invalidRowPolicy),
      );
    }
  }

  const lines = [];
  const rejectedRecords = [];

  for (
    let zeroBasedIndex = 0;
    zeroBasedIndex < rows.length;
    zeroBasedIndex += 1
  ) {
    const rawRow = rows[zeroBasedIndex];

    try {
      lines.push(
        normalizeRow({
          rawRow,
          zeroBasedIndex,
          scope: normalizedScope,
          source: normalizedSource,
          mapping,
          constants,
          amountConvention,
          decimalProfile,
          lineKindValueMap,
          balanceEffectValueMap,
          unknownLineKindPolicy,
        }),
      );
    } catch (error) {
      const rejected = Object.freeze({
        sourceId: normalizedSource.sourceId,
        rowNumber: zeroBasedIndex + 2,
        code:
          error?.code ||
          'ERR_RECOVERY_ROW_NORMALIZATION_FAILED',
        message: String(
          error?.message ||
            'Recovery row normalization failed',
        ),
        rawRecordDigest: stableRecoveryId(
          'REJECTED',
          rawRow,
        ),
      });

      if (invalidRowPolicy === 'REJECT_SOURCE') {
        error.rejectedRecord = rejected;
        throw error;
      }

      rejectedRecords.push(rejected);
    }
  }

  const limitations = [];

  if (!normalizedSource.mappingConfirmed) {
    limitations.push(
      'The mapping was not marked as confirmed; normalized rows require review before financial use.',
    );
  }

  if (!normalizedSource.sourceSha256) {
    limitations.push(
      'The source has no caller-supplied content hash. Filename and row number provide location, not content-integrity proof.',
    );
  }

  if (rejectedRecords.length) {
    limitations.push(
      `${rejectedRecords.length} source row(s) were quarantined and excluded from reconciliation.`,
    );
  }

  return Object.freeze({
    importId: stableRecoveryId('RIMPORT', {
      scope: normalizedScope,
      source: normalizedSource,
      lineIds: lines.map((line) => line.lineId),
      rejectedRecords,
    }),
    scope: normalizedScope,
    source: normalizedSource,
    lines: Object.freeze(lines),
    rejectedRecords: Object.freeze(rejectedRecords),
    coverage: Object.freeze({
      suppliedRowCount: rows.length,
      acceptedRowCount: lines.length,
      rejectedRowCount: rejectedRecords.length,
      acceptedPctBasisPoints:
        rows.length === 0
          ? 0
          : Math.floor(
              (lines.length * 10_000) / rows.length,
            ),
    }),
    limitations: Object.freeze(limitations),
  });
}

export function mergeNormalizedImports(
  imports = [],
  expectedScope = null,
) {
  if (!Array.isArray(imports)) {
    fail('ERR_RECOVERY_IMPORTS_ARRAY_REQUIRED');
  }

  const scope =
    expectedScope
      ? normalizeScope(expectedScope)
      : imports[0]?.scope
        ? normalizeScope(imports[0].scope)
        : null;

  if (!scope) {
    fail('ERR_RECOVERY_MERGE_SCOPE_REQUIRED');
  }

  const sourceIds = new Set();
  const lineIds = new Set();
  const lines = [];
  const rejectedRecords = [];
  const limitations = [];

  for (const sourceImport of imports) {
    const currentScope = normalizeScope(
      sourceImport.scope,
    );

    if (
      currentScope.tenantId !== scope.tenantId ||
      currentScope.clientWorkspaceId !==
        scope.clientWorkspaceId ||
      currentScope.legalEntityId !==
        scope.legalEntityId
    ) {
      fail(
        'ERR_RECOVERY_IMPORT_SCOPE_MISMATCH',
        sourceImport.importId,
      );
    }

    if (
      sourceIds.has(sourceImport.source.sourceId)
    ) {
      fail(
        'ERR_DUPLICATE_RECOVERY_SOURCE_ID',
        sourceImport.source.sourceId,
      );
    }

    sourceIds.add(sourceImport.source.sourceId);

    for (const line of sourceImport.lines) {
      if (lineIds.has(line.lineId)) {
        fail(
          'ERR_DUPLICATE_RECOVERY_LINE_ID',
          line.lineId,
        );
      }

      lineIds.add(line.lineId);
      lines.push(line);
    }

    rejectedRecords.push(
      ...(sourceImport.rejectedRecords || []),
    );
    limitations.push(
      ...(sourceImport.limitations || []),
    );
  }

  return Object.freeze({
    datasetId: stableRecoveryId('RDATASET', {
      scope,
      importIds: imports
        .map((item) => item.importId)
        .sort(),
    }),
    scope,
    imports: Object.freeze([...imports]),
    lines: Object.freeze(lines),
    rejectedRecords: Object.freeze(rejectedRecords),
    limitations: Object.freeze([
      ...new Set(limitations),
    ]),
  });
}
