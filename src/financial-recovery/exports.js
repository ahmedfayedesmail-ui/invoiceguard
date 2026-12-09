// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Evidence-backed local exports: reconciliation pack, exception CSV,
// recovery summary and JSON bundles. All output is produced in memory for the
// user to save locally; nothing is transmitted.

import {
  assertScopeIsolation,
  normalizeScope,
  optionalText,
  stableRecoveryId,
} from './contracts.js';

export const EXPORT_FORMAT = Object.freeze({
  JSON: 'JSON',
  CSV: 'CSV',
  TEXT: 'TEXT',
});

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function csvCell(value) {
  if (value === null || value === undefined) return '';

  const text = String(value);

  if (/^[=+\-@\t\r]/.test(text)) {
    return `"'${text.replace(/"/g, '""')}"`;
  }

  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export function toCsv(rows, columns) {
  const header = columns.map((column) => csvCell(column.label)).join(',');
  const body = safeArray(rows).map((row) =>
    columns.map((column) => csvCell(column.value(row))).join(','),
  );

  return [header, ...body].join('\r\n');
}

function formatMinor(amount) {
  if (!amount?.currency) return '';

  const minor = BigInt(amount.amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;

  return `${negative ? '-' : ''}${(absolute / 100n).toString()}.${String(absolute % 100n).padStart(2, '0')} ${amount.currency}`;
}

function evidenceSummary(evidence) {
  return safeArray(evidence)
    .map((reference) =>
      [
        reference.filename || reference.sourceId || '',
        reference.rowNumber !== null && reference.rowNumber !== undefined
          ? `row ${reference.rowNumber}`
          : '',
        reference.sourceSha256 ? `sha256:${reference.sourceSha256.slice(0, 12)}…` : '',
      ]
        .filter(Boolean)
        .join(' '),
    )
    .join(' | ');
}

const EXCEPTION_COLUMNS = Object.freeze([
  { label: 'exception_id', value: (row) => row.exceptionId },
  { label: 'exception_class', value: (row) => row.exceptionClass },
  { label: 'layer', value: (row) => row.layer || '' },
  { label: 'severity', value: (row) => row.severity || '' },
  { label: 'supplier_key', value: (row) => row.supplierKey || '' },
  { label: 'currency', value: (row) => row.currency || '' },
  { label: 'amount', value: (row) => formatMinor(row.amount) },
  { label: 'signed_difference', value: (row) => formatMinor(row.signedDifference) },
  { label: 'value_state', value: (row) => row.valueState || '' },
  { label: 'match_method', value: (row) => row.method || '' },
  { label: 'confidence', value: (row) => row.confidence ?? '' },
  { label: 'related_line_ids', value: (row) => safeArray(row.relatedLineIds).join(';') },
  { label: 'next_review_action', value: (row) => row.nextReviewAction || '' },
  { label: 'review_state', value: (row) => row.reviewState || 'UNREVIEWED' },
  { label: 'evidence', value: (row) => evidenceSummary(row.evidence) },
  { label: 'limitations', value: (row) => safeArray(row.limitations).join(' / ') },
]);

const OPPORTUNITY_COLUMNS = Object.freeze([
  { label: 'opportunity_id', value: (row) => row.opportunityId },
  { label: 'type', value: (row) => row.type },
  { label: 'supplier_key', value: (row) => row.supplierKey || '' },
  { label: 'currency', value: (row) => row.currency },
  { label: 'amount', value: (row) => formatMinor(row.amount) },
  { label: 'value_state', value: (row) => row.valueState },
  { label: 'included_in_totals', value: (row) => (row.includedInTotals ? 'yes' : 'no') },
  { label: 'economic_key', value: (row) => row.economicKey || '' },
  { label: 'superseded_by', value: (row) => row.supersededByOpportunityId || '' },
  { label: 'related_exception_ids', value: (row) => safeArray(row.relatedExceptionIds).join(';') },
  { label: 'evidence', value: (row) => evidenceSummary(row.evidence) },
  { label: 'limitations', value: (row) => safeArray(row.limitations).join(' / ') },
]);

const CALENDAR_COLUMNS = Object.freeze([
  { label: 'obligation_id', value: (row) => row.obligationId },
  { label: 'supplier_key', value: (row) => row.supplierKey || '' },
  { label: 'reference', value: (row) => row.reference || '' },
  { label: 'currency', value: (row) => row.currency },
  { label: 'open_amount', value: (row) => formatMinor(row.openAmount) },
  { label: 'due_date', value: (row) => row.dueDate || '' },
  { label: 'due_date_basis', value: (row) => row.dueDateBasis },
  { label: 'days_until_due', value: (row) => row.daysUntilDue ?? '' },
  { label: 'timing_bucket', value: (row) => row.timingBucket },
  { label: 'simulated_discount_net_benefit', value: (row) => formatMinor(row.bestDiscountNetBenefit) },
  { label: 'disputed', value: (row) => (row.disputed ? 'yes' : 'no') },
  { label: 'recovery_hold', value: (row) => (row.recoveryHold ? 'yes' : 'no') },
  { label: 'limitations', value: (row) => safeArray(row.limitations).join(' / ') },
]);

function withReviewState(records, reviewQueue, idField) {
  const stateById = new Map(
    safeArray(reviewQueue).map((item) => [item.recordId, item.reviewState]),
  );

  return safeArray(records).map((record) => ({
    ...record,
    reviewState: stateById.get(record[idField]) || 'UNREVIEWED',
  }));
}

export function exportExceptionsCsv({ scope, session } = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, session?.scope, 'session export');

  return toCsv(
    withReviewState(
      session.reconciliation?.exceptions,
      session.reviewQueue,
      'exceptionId',
    ),
    EXCEPTION_COLUMNS,
  );
}

export function exportOpportunitiesCsv({ scope, session } = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, session?.scope, 'session export');

  return toCsv(
    safeArray(session.recoveryAnalysis?.opportunities),
    OPPORTUNITY_COLUMNS,
  );
}

export function exportPaymentCalendarCsv({ scope, session } = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, session?.scope, 'session export');

  return toCsv(safeArray(session.paymentCalendar?.items), CALENDAR_COLUMNS);
}

function coverageLines(reconciliation, t) {
  return safeArray(reconciliation?.coverage).map(
    (coverage) =>
      `${t('export.layer')}: ${coverage.layer} — ${coverage.state}${
        coverage.reason ? ` (${coverage.reason})` : ''
      }`,
  );
}

function valueStateLines(recoveryAnalysis, t) {
  const lines = [];

  for (const summary of safeArray(recoveryAnalysis?.currencySummaries)) {
    for (const bucket of safeArray(summary.byValueState)) {
      lines.push(
        `${t(`valueState.${bucket.valueState}`)}: ${formatMinor(bucket.amount)} (${bucket.count ?? ''})`,
      );
    }
  }

  return lines;
}

export function buildReconciliationPackText({
  scope,
  session,
  translate = (key) => key,
  companyName = null,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, session?.scope, 'session export');

  const t = translate;
  const reconciliation = session.reconciliation;
  const sections = [];

  sections.push(
    `${t('export.title')}${companyName ? ` — ${companyName}` : ''}`,
    `${t('export.period')}: ${session.periodId || t('common.notSpecified')}`,
    `${t('export.asOfDate')}: ${session.asOfDate}`,
    `${t('export.sessionId')}: ${session.sessionId}`,
    '',
    t('export.coverageHeading'),
    ...coverageLines(reconciliation, t),
    '',
    t('export.balancesHeading'),
    ...safeArray(reconciliation?.rollForwards).map(
      (roll) =>
        `${roll.supplierKey || ''} ${roll.currency}: ${t('export.opening')} ${formatMinor(
          roll.openingBalance,
        )}, ${t('export.closingStated')} ${formatMinor(
          roll.closingBalance,
        )}, ${t('export.closingCalculated')} ${formatMinor(
          roll.calculatedClosingBalance,
        )} — ${roll.verificationComplete ? t('export.verified') : t('export.notVerified')}`,
    ),
    '',
    t('export.exceptionsHeading'),
    ...withReviewState(
      reconciliation?.exceptions,
      session.reviewQueue,
      'exceptionId',
    ).map(
      (exception) =>
        `[${exception.exceptionClass}] ${formatMinor(exception.amount)} ${
          exception.supplierKey || ''
        } — ${t('export.reviewState')}: ${exception.reviewState} — ${t(
          'export.evidence',
        )}: ${evidenceSummary(exception.evidence) || t('common.none')}`,
    ),
    '',
    t('export.valueStatesHeading'),
    ...valueStateLines(session.recoveryAnalysis, t),
    '',
    t('export.limitationsHeading'),
    ...safeArray(session.limitations).map((limitation) => `• ${limitation}`),
  );

  return sections.join('\n');
}

function bigintSafeReplacer(_key, value) {
  return typeof value === 'bigint' ? value.toString() : value;
}

export function buildSessionExportBundle({
  scope,
  session,
  translate = (key) => key,
  companyName = null,
  includeSourceLines = false,
} = {}) {
  const normalizedScope = normalizeScope(scope);

  assertScopeIsolation(normalizedScope, session?.scope, 'session export');

  if (!session.exportReady) {
    fail('ERR_EXPORT_SESSION_NOT_READY');
  }

  const files = [
    {
      filename: 'reconciliation-pack.txt',
      format: EXPORT_FORMAT.TEXT,
      content: buildReconciliationPackText({
        scope: normalizedScope,
        session,
        translate,
        companyName,
      }),
    },
    {
      filename: 'exceptions.csv',
      format: EXPORT_FORMAT.CSV,
      content: exportExceptionsCsv({ scope: normalizedScope, session }),
    },
    {
      filename: 'recovery-opportunities.csv',
      format: EXPORT_FORMAT.CSV,
      content: exportOpportunitiesCsv({ scope: normalizedScope, session }),
    },
    {
      filename: 'payment-calendar.csv',
      format: EXPORT_FORMAT.CSV,
      content: exportPaymentCalendarCsv({ scope: normalizedScope, session }),
    },
    {
      filename: 'session.json',
      format: EXPORT_FORMAT.JSON,
      content: JSON.stringify(
        includeSourceLines
          ? session
          : { ...session, stages: session.stages.map((stage) => ({ ...stage, output: stage.stage === 'MAP' ? null : stage.output })) },
        bigintSafeReplacer,
        2,
      ),
    },
  ];

  return Object.freeze({
    exportBundleId: stableRecoveryId('REXPORT', {
      scope: normalizedScope,
      sessionId: session.sessionId,
      filenames: files.map((file) => file.filename),
    }),
    scope: normalizedScope,
    sessionId: session.sessionId,
    generatedLocally: true,
    transmitted: false,
    files: Object.freeze(files.map((file) => Object.freeze(file))),
    limitations: Object.freeze([
      'Exports are generated in memory for local saving; nothing is uploaded.',
      'CSV cells beginning with formula characters are prefixed to prevent spreadsheet formula injection.',
      'All amounts are reported by financial truth state; no realized savings are claimed.',
    ]),
  });
}
