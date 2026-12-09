// InvoiceGuard Evidence & Provenance Layer
// Links every object, event, relationship, process metric, and financial finding back to immutable
// content-derived SHA-256 hashes, original row numbers, transformation decisions, rule versions,
// calculation inputs/formulas, and explicit missing-evidence or provenance-limitation disclosures.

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

/**
 * Creates a content-hashed SourceArtifact.
 * Hashes ONLY actual raw source content (never filenames or metadata).
 */
export function createSourceArtifact({
  sourceId,
  filename,
  format = 'csv',
  rawText,
  tenantId,
  ingestedAt = new Date().toISOString(),
  consentGranted = false,
}) {
  if (rawText === null || rawText === undefined || typeof rawText !== 'string') {
    const err = new Error(`ERR_MISSING_SOURCE_CONTENT: Source "${sourceId}" requires actual rawText content for SHA-256 hashing`);
    err.code = 'ERR_MISSING_SOURCE_CONTENT';
    throw err;
  }
  const lines = rawText.length ? rawText.split(/\r?\n/).length : 0;
  return Object.freeze({
    sourceId: String(sourceId),
    filename: String(filename || `${sourceId}.${format}`),
    format,
    tenantId: String(tenantId),
    consentGranted: Boolean(consentGranted),
    ingestedAt,
    byteLength: new TextEncoder().encode(rawText).length,
    lineCount: lines,
    hashBasis: 'RAW_SOURCE_CONTENT_UTF8',
    sourceSha256: sha256(rawText),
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
  const cleanHash = String(sourceSha256 || '').trim();
  const rowNum = Number(rowNumber);
  return Object.freeze({
    sourceId: String(sourceId || ''),
    sourceSha256: cleanHash,
    rowNumber: Number.isInteger(rowNum) && rowNum > 0 ? rowNum : null,
    rawKey: rawKey !== null && rawKey !== undefined ? String(rawKey) : null,
    fieldMappings: fieldMappings && typeof fieldMappings === 'object' ? Object.freeze({ ...fieldMappings }) : Object.freeze({}),
    transformations: Object.freeze([...(transformations || [])]),
    warnings: Object.freeze([...(warnings || [])]),
  });
}

/**
 * Builds a tamper-evident EvidenceEnvelope hashing full source content hashes, record lineages
 * (including mappings & transformations), linked business objects, events, relations, rule pack,
 * calculation formula/inputs, assumptions, and explicit provenance limitations.
 */
export function createEvidenceEnvelope({
  findingKey,
  sourceArtifacts = [],
  recordLineages = [],
  objectIds = [],
  eventIds = [],
  relationIds = [],
  rulePackId = 'UNSPECIFIED',
  ruleVersion = '0.0.0',
  legalCitations = [],
  formulaExpression = '',
  inputsSnapshot = {},
  assumptions = [],
  missingEvidence = [],
  confidence,
}) {
  const artifactById = new Map();
  for (const a of sourceArtifacts || []) {
    if (a?.sourceId) artifactById.set(a.sourceId, a);
  }

  // Deduplicate & preserve full lineage details; attach content hash from artifact if lineage references it
  const seenLineage = new Set();
  const normalizedLineages = [];
  for (const l of recordLineages || []) {
    if (!l) continue;
    const artifact = artifactById.get(l.sourceId);
    const resolvedHash = l.sourceSha256 || artifact?.sourceSha256 || '';
    const dedupKey = `${l.sourceId}::${l.rowNumber}::${l.rawKey}::${resolvedHash}`;
    if (seenLineage.has(dedupKey)) continue;
    seenLineage.add(dedupKey);
    normalizedLineages.push({
      sourceId: String(l.sourceId || ''),
      sourceSha256: resolvedHash,
      rowNumber: l.rowNumber ?? null,
      rawKey: l.rawKey ?? null,
      fieldMappings: l.fieldMappings || {},
      transformations: [...(l.transformations || [])],
      warnings: [...(l.warnings || [])],
    });
  }

  // Scope sourceHashes to artifacts referenced by recordLineages when available, else all supplied artifacts
  const referencedSourceIds = new Set(normalizedLineages.map((l) => l.sourceId).filter(Boolean));
  const relevantArtifacts =
    referencedSourceIds.size > 0
      ? (sourceArtifacts || []).filter((a) => referencedSourceIds.has(a.sourceId))
      : sourceArtifacts || [];

  const sourceHashes = relevantArtifacts
    .map((a) => ({
      sourceId: a.sourceId,
      filename: a.filename,
      sourceSha256: a.sourceSha256,
      hashBasis: a.hashBasis || 'RAW_SOURCE_CONTENT_UTF8',
    }))
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));

  // Detect and explicitly disclose any provenance gaps rather than hiding detached evidence
  const provenanceLimitations = [];
  if (sourceHashes.length === 0) {
    provenanceLimitations.push('PROVENANCE_GAP_MISSING_SOURCE_ARTIFACT_HASH');
  }
  if (normalizedLineages.length === 0) {
    provenanceLimitations.push('PROVENANCE_GAP_MISSING_RECORD_ROW_LINEAGE');
  } else {
    if (normalizedLineages.some((l) => !l.sourceSha256 || l.sourceSha256.length !== 64)) {
      provenanceLimitations.push('PROVENANCE_GAP_INCOMPLETE_CONTENT_SHA256_ON_LINEAGE');
    }
    if (normalizedLineages.some((l) => l.rowNumber === null || l.rowNumber === undefined)) {
      provenanceLimitations.push('PROVENANCE_GAP_MISSING_ROW_NUMBER_ON_LINEAGE');
    }
  }
  if (!objectIds || objectIds.length === 0) {
    provenanceLimitations.push('PROVENANCE_GAP_NO_LINKED_BUSINESS_OBJECTS');
  }

  const allMissingEvidence = [...new Set([...(missingEvidence || []), ...provenanceLimitations])];

  const corePayload = {
    platformVersion: PLATFORM_VERSION,
    findingKey,
    sourceHashes,
    recordLineages: normalizedLineages,
    objectIds: [...new Set(objectIds)].sort(),
    eventIds: [...new Set(eventIds)].sort(),
    relationIds: [...new Set(relationIds)].sort(),
    rulePackId,
    ruleVersion,
    legalCitations: [...(legalCitations || [])],
    formulaExpression,
    inputsSnapshot,
    assumptions: [...(assumptions || [])],
    missingEvidence: allMissingEvidence,
    provenanceCompleteness: provenanceLimitations.length === 0 ? 'COMPLETE' : 'INCOMPLETE_DISCLOSED',
    provenanceLimitations,
  };
  const evidenceHash = sha256(canonicalJsonStringify(corePayload));
  return Object.freeze({
    ...corePayload,
    confidence,
    evidenceHash,
  });
}

export function verifyEvidenceEnvelope(envelope) {
  if (!envelope || typeof envelope !== 'object' || !envelope.evidenceHash) {
    return { valid: false, reason: 'MISSING_ENVELOPE_OR_HASH' };
  }
  const { confidence: _c, evidenceHash, ...corePayload } = envelope;
  const recomputed = sha256(canonicalJsonStringify(corePayload));
  return {
    valid: recomputed === evidenceHash,
    expectedHash: evidenceHash,
    recomputedHash: recomputed,
    provenanceCompleteness: envelope.provenanceCompleteness || 'UNKNOWN',
  };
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
    bundleFormat: 'invoiceguard-portable-evidence-v2',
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
      legalSignOffStatus: f.legalSignOffStatus ?? null,
      evidenceHash: f.evidence?.evidenceHash ?? null,
      provenanceCompleteness: f.evidence?.provenanceCompleteness ?? 'INCOMPLETE_DISCLOSED',
      sourceHashes: f.evidence?.sourceHashes ?? [],
      recordLineages: f.evidence?.recordLineages ?? [],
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
    'legal_signoff_status',
    'currency',
    'amount',
    'confidence',
    'human_review_state',
    'provenance_completeness',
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
    legal_signoff_status: f.legalSignOffStatus ?? '',
    currency: f.currency,
    amount: f.amountFormatted,
    confidence: f.confidence,
    human_review_state: f.humanReviewState,
    provenance_completeness: f.evidence?.provenanceCompleteness ?? 'INCOMPLETE_DISCLOSED',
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
