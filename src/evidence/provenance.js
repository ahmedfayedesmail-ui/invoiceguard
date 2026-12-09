// InvoiceGuard Evidence & Provenance Layer
// Links every object, event, process metric, and financial finding back to immutable source SHA-256 hashes,
// row numbers, transformation steps, legal/policy citations, and explicit missing-evidence disclosures.

import { sha256 } from '../loop/sha256.js';
import { PLATFORM_VERSION } from '../platform/contracts.js';

export function canonicalJsonStringify(value) {
  return JSON.stringify(sortCanonical(value));
}

function sortCanonical(val) {
  if (typeof val === 'bigint') return val.toString();
  if (Array.isArray(val)) return val.map(sortCanonical);
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (val[k] !== undefined) out[k] = sortCanonical(val[k]);
    }
    return out;
  }
  return val;
}

export function createSourceArtifact({
  sourceId,
  filename,
  format = 'csv',
  rawText,
  tenantId,
  ingestedAt = new Date().toISOString(),
  consentGranted = false,
}) {
  const text = String(rawText ?? '');
  const lines = text.length ? text.split(/\r?\n/).length : 0;
  return Object.freeze({
    sourceId: String(sourceId),
    filename: String(filename || `${sourceId}.${format}`),
    format,
    tenantId: String(tenantId),
    consentGranted: Boolean(consentGranted),
    ingestedAt,
    byteLength: new TextEncoder().encode(text).length,
    lineCount: lines,
    sourceSha256: sha256(text),
  });
}

export function createRecordLineage({
  sourceId,
  sourceSha256,
  rowNumber,
  rawKey = null,
  fieldMappings = {},
  transformations = [],
  warnings = [],
}) {
  return Object.freeze({
    sourceId: String(sourceId),
    sourceSha256: String(sourceSha256 || ''),
    rowNumber: Number(rowNumber),
    rawKey: rawKey !== null && rawKey !== undefined ? String(rawKey) : null,
    fieldMappings,
    transformations,
    warnings,
  });
}

export function createEvidenceEnvelope({
  findingKey,
  sourceArtifacts = [],
  recordLineages = [],
  objectIds = [],
  eventIds = [],
  rulePackId = 'UNSPECIFIED',
  ruleVersion = '0.0.0',
  legalCitations = [],
  formulaExpression = '',
  inputsSnapshot = {},
  assumptions = [],
  missingEvidence = [],
  confidence,
}) {
  const corePayload = {
    platformVersion: PLATFORM_VERSION,
    findingKey,
    sourceHashes: sourceArtifacts.map((a) => ({ sourceId: a.sourceId, sourceSha256: a.sourceSha256 })),
    recordLineages: recordLineages.map((l) => ({
      sourceId: l.sourceId,
      rowNumber: l.rowNumber,
      rawKey: l.rawKey,
    })),
    objectIds: [...new Set(objectIds)].sort(),
    eventIds: [...new Set(eventIds)].sort(),
    rulePackId,
    ruleVersion,
    legalCitations,
    formulaExpression,
    inputsSnapshot,
    assumptions,
    missingEvidence,
  };
  const evidenceHash = sha256(canonicalJsonStringify(corePayload));
  return Object.freeze({
    ...corePayload,
    recordLineages,
    confidence,
    evidenceHash,
  });
}

/**
 * Prevent CSV/Excel formula injection (OWASP CWE-1236) while keeping genuine signed numbers intact.
 */
export function neutralizeSpreadsheetCell(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (!s) return '';
  if (/^-[0-9]+([.,][0-9]+)?$/.test(s)) return s;
  const first = s[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return `'${s}`;
  }
  return s;
}

export function toSafeCsv(headers, rows) {
  const escape = (cell) => {
    const safe = neutralizeSpreadsheetCell(cell);
    if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
    return safe;
  };
  const lines = [headers.map(escape).join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => escape(r[h])).join(','));
  }
  return lines.join('\n');
}

export function buildPortableEvidenceBundle({
  workspaceSummary,
  findings = [],
  actions = [],
  realizations = [],
  generatedAt = new Date().toISOString(),
}) {
  const manifest = {
    bundleFormat: 'invoiceguard-portable-evidence-v1',
    platformVersion: PLATFORM_VERSION,
    generatedAt,
    workspaceSummary,
    findingsCount: findings.length,
    findings: findings.map((f) => ({
      findingId: f.findingId,
      engineId: f.engineId,
      findingType: f.findingType,
      financialState: f.financialState,
      currency: f.currency,
      amountFormatted: f.amountFormatted,
      confidence: f.confidence,
      humanReviewState: f.humanReviewState,
      evidenceHash: f.evidence?.evidenceHash ?? null,
      rulePackId: f.rulePackId,
      ruleVersion: f.ruleVersion,
      legalCitations: f.evidence?.legalCitations ?? [],
      assumptions: f.evidence?.assumptions ?? [],
      missingEvidence: f.evidence?.missingEvidence ?? [],
    })),
    actions,
    realizations,
  };

  const manifestJson = canonicalJsonStringify(manifest);
  const manifestSha256 = sha256(manifestJson);

  const csvHeaders = [
    'finding_id',
    'engine_id',
    'finding_type',
    'financial_state',
    'currency',
    'amount',
    'confidence',
    'human_review_state',
    'rule_pack',
    'primary_object_id',
    'counterparty_name',
    'summary',
    'evidence_hash',
  ];
  const csvRows = findings.map((f) => ({
    finding_id: f.findingId,
    engine_id: f.engineId,
    finding_type: f.findingType,
    financial_state: f.financialState,
    currency: f.currency,
    amount: f.amountFormatted,
    confidence: f.confidence,
    human_review_state: f.humanReviewState,
    rule_pack: `${f.rulePackId}@${f.ruleVersion}`,
    primary_object_id: f.objectIds?.[0] ?? '',
    counterparty_name: f.counterpartyName ?? '',
    summary: f.title ?? '',
    evidence_hash: f.evidence?.evidenceHash ?? '',
  }));

  return {
    manifest: { ...manifest, manifestSha256 },
    manifestJson: JSON.stringify({ ...manifest, manifestSha256 }, null, 2),
    findingsCsv: toSafeCsv(csvHeaders, csvRows),
    manifestSha256,
  };
}
