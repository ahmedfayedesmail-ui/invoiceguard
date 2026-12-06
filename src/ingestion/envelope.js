import { createHash, randomUUID } from 'node:crypto';

export const SOURCE_ENVELOPE_SCHEMA = 'invoiceguard.source-envelope.v1';
export const SOURCE_ENVELOPE_MAX_BYTES = 25 * 1024 * 1024;
export const SOURCE_ENVELOPE_MAX_RECORDS = 20_000;
export const RECORD_DISPOSITIONS = Object.freeze(['ACCEPTED', 'REJECTED', 'REVIEW', 'IGNORED']);
const HASH_RE = /^[a-f0-9]{64}$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/;

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function plainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Stable JSON representation: sorted object keys; rejects values JSON.stringify would silently lose. */
export function canonicalJson(value) {
  const seen = new WeakSet();
  const encode = (item, path) => {
    if (item === null) return 'null';
    if (typeof item === 'string' || typeof item === 'boolean') return JSON.stringify(item);
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) fail('NON_CANONICAL_VALUE', 'Non-finite number at ' + path + '.');
      if (Number.isInteger(item) && !Number.isSafeInteger(item)) fail('UNSAFE_INTEGER', 'Unsafe integer at ' + path + '; use an exact decimal or minor-unit string.');
      return Object.is(item, -0) ? '0' : JSON.stringify(item);
    }
    if (typeof item !== 'object') fail('NON_CANONICAL_VALUE', 'Unsupported value at ' + path + '.');
    if (seen.has(item)) fail('CYCLIC_VALUE', 'Cyclic value at ' + path + '.');
    seen.add(item);
    let result;
    if (Array.isArray(item)) {
      const ownKeys = Reflect.ownKeys(item).filter(key => key !== 'length');
      for (const key of ownKeys) {
        if (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length) {
          fail('NON_CANONICAL_ARRAY_PROPERTY', 'Arrays may contain only indexed items at ' + path + '.');
        }
      }
      for (let i = 0; i < item.length; i++) {
        if (!Object.hasOwn(item, i)) fail('SPARSE_ARRAY', 'Sparse array item at ' + path + '[' + i + '].');
        const descriptor = Object.getOwnPropertyDescriptor(item, String(i));
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) fail('NON_CANONICAL_ARRAY_ITEM', 'Array items must be enumerable data properties at ' + path + '[' + i + '].');
      }
      result = '[' + item.map((child, i) => encode(child, path + '[' + i + ']')).join(',') + ']';
    } else {
      if (!plainObject(item)) fail('NON_PLAIN_OBJECT', 'Only plain JSON objects are accepted at ' + path + '.');
      if (Object.getOwnPropertySymbols(item).length) fail('SYMBOL_PROPERTY', 'Symbol properties are not allowed at ' + path + '.');
      const descriptors = Object.getOwnPropertyDescriptors(item);
      const keys = Reflect.ownKeys(descriptors).sort();
      const pairs = [];
      for (const key of keys) {
        const descriptor = descriptors[key];
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) fail('NON_CANONICAL_PROPERTY', 'Object properties must be enumerable data properties at ' + path + '.' + key + '.');
        const child = descriptor.value;
        if (child === undefined) fail('UNDEFINED_VALUE', 'Undefined value at ' + path + '.' + key + '.');
        pairs.push(JSON.stringify(key) + ':' + encode(child, path + '.' + key));
      }
      result = '{' + pairs.join(',') + '}';
    }
    seen.delete(item);
    return result;
  };
  return encode(value, '$');
}

export function sha256Hex(bytes) {
  if (!(bytes instanceof Uint8Array)) fail('INVALID_ARTIFACT_BYTES', 'Artifact bytes must be a Buffer or Uint8Array.');
  return createHash('sha256').update(bytes).digest('hex');
}

function digest(domain, value) {
  return createHash('sha256').update(domain).update('\n').update(canonicalJson(value)).digest('hex');
}

function requiredText(value, field, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    fail('INVALID_' + field.toUpperCase(), field + ' must be a non-empty string of at most ' + max + ' characters.');
  }
  return value.trim();
}

function validTimestamp(value, field) {
  const match = typeof value === 'string' ? ISO_DATE_RE.exec(value) : null;
  if (!match) fail('INVALID_TIMESTAMP', field + ' must be an ISO-8601 timestamp with an explicit timezone.');
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  const calendarValid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day && hour <= 23 && minute <= 59 && second <= 59;
  const zoneValid = match[8] === undefined || (Number(match[9]) <= 23 && Number(match[10]) <= 59);
  if (!calendarValid || !zoneValid || Number.isNaN(Date.parse(value))) {
    fail('INVALID_TIMESTAMP', field + ' must be a real calendar timestamp with a valid explicit timezone.');
  }
  return value;
}

function normalizeLocator(locator) {
  if (!plainObject(locator)) fail('INVALID_SOURCE_LOCATOR', 'Every source record needs a plain source locator.');
  const kind = requiredText(locator.kind, 'source locator kind', 48);
  const value = locator.value;
  if (!(typeof value === 'string' && value.length > 0 && value.length <= 512) &&
      !(Number.isSafeInteger(value) && value > 0)) {
    fail('INVALID_SOURCE_LOCATOR', 'Source locator value must be a non-empty string or a positive safe integer.');
  }
  return { kind, value };
}

function normalizeIssues(issues = []) {
  if (!Array.isArray(issues)) fail('INVALID_ISSUES', 'Record issues must be an array.');
  return issues.map((issue) => {
    if (!plainObject(issue)) fail('INVALID_ISSUE', 'Every issue must be a plain object.');
    const severity = requiredText(issue.severity, 'issue severity', 16).toUpperCase();
    if (!['INFO', 'WARNING', 'ERROR', 'FATAL'].includes(severity)) fail('INVALID_ISSUE_SEVERITY', 'Issue severity must be INFO, WARNING, ERROR or FATAL.');
    return {
      code: requiredText(issue.code, 'issue code', 80),
      severity,
      message: requiredText(issue.message, 'issue message', 500)
    };
  });
}

function recordMaterial(record) {
  return {
    sourceLocator: record.sourceLocator,
    rawRecordHash: record.rawRecordHash,
    normalizedHash: record.normalizedHash,
    disposition: record.disposition,
    issues: record.issues
  };
}

function expectedRecordId(tenantScopeRef, artifactSha256, sourceLocator, rawRecordHash) {
  return digest('invoiceguard.source-record-id.v1', { tenantScopeRef, artifactSha256, sourceLocator, rawRecordHash });
}

function expectedRecordHash(record) {
  return digest('invoiceguard.source-record.v1', recordMaterial(record));
}

function envelopeMaterial(envelope) {
  const { integrity, ...material } = envelope;
  return material;
}

function coverageFor(records) {
  const counts = { accepted: 0, rejected: 0, review: 0, ignored: 0 };
  for (const record of records) counts[record.disposition.toLowerCase()]++;
  return {
    sourceRecordCount: records.length,
    accountedRecordCount: records.length,
    acceptedRecordCount: counts.accepted,
    rejectedRecordCount: counts.rejected,
    reviewRecordCount: counts.review,
    ignoredRecordCount: counts.ignored,
    complete: true
  };
}

/**
 * Build a versioned, content-addressed description of an ingested source.
 * Artifact bytes are hashed in memory and are NOT persisted by this function.
 */
export function createSourceEnvelope(input) {
  if (!plainObject(input)) fail('INVALID_ENVELOPE_INPUT', 'Envelope input must be a plain object.');
  const bytes = input.artifactBytes;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) fail('INVALID_ARTIFACT_BYTES', 'A non-empty Buffer or Uint8Array artifact is required.');
  const maxBytes = input.maxArtifactBytes ?? SOURCE_ENVELOPE_MAX_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > SOURCE_ENVELOPE_MAX_BYTES) {
    fail('INVALID_ARTIFACT_LIMIT', 'maxArtifactBytes must be a positive safe integer and cannot exceed the hard 25 MB limit.');
  }
  if (bytes.byteLength > maxBytes) {
    fail('ARTIFACT_TOO_LARGE', 'Artifact exceeds the configured ' + maxBytes + ' byte limit.');
  }

  const artifactSha256 = sha256Hex(bytes);
  const tenantScopeRef = requiredText(input.tenantScopeRef, 'tenant scope reference', 100);
  const sourceInput = input.source;
  const parserInput = input.parser;
  if (!plainObject(sourceInput) || !plainObject(parserInput)) fail('INVALID_PROVENANCE', 'Source and parser provenance must be plain objects.');

  const source = {
    channel: requiredText(sourceInput.channel, 'source channel', 40),
    system: requiredText(sourceInput.system, 'source system', 120),
    capturedAt: validTimestamp(sourceInput.capturedAt, 'source.capturedAt'),
    ...(sourceInput.accountRef ? { accountRef: requiredText(sourceInput.accountRef, 'source account reference', 160) } : {}),
    ...(sourceInput.externalImportRef ? { externalImportRef: requiredText(sourceInput.externalImportRef, 'external import reference', 200) } : {}),
    ...(sourceInput.period ? { period: JSON.parse(canonicalJson(sourceInput.period)) } : {})
  };
  const parser = {
    id: requiredText(parserInput.id, 'parser id', 120),
    version: requiredText(parserInput.version, 'parser version', 80),
    outputSchema: requiredText(parserInput.outputSchema, 'parser output schema', 120),
    mappingProfileVersion: parserInput.mappingProfileVersion == null ? null : requiredText(parserInput.mappingProfileVersion, 'mapping profile version', 80)
  };
  canonicalJson(source);
  canonicalJson(parser);

  const inputRecords = input.records;
  if (!Array.isArray(inputRecords)) fail('INVALID_RECORDS', 'Envelope records must be an array, including rejected and ignored source rows.');
  if (inputRecords.length > SOURCE_ENVELOPE_MAX_RECORDS) {
    fail('TOO_MANY_SOURCE_RECORDS', 'Envelope exceeds the hard 20,000-record safe limit; use a separately reviewed streaming contract.');
  }
  if (!Number.isSafeInteger(input.expectedRecordCount) || input.expectedRecordCount < 0 ||
      input.expectedRecordCount !== inputRecords.length) {
    fail('INCOMPLETE_SOURCE_COVERAGE', 'expectedRecordCount is required and every source record must have an accepted, rejected, review or ignored outcome.');
  }

  const seenLocators = new Set();
  const records = inputRecords.map((raw, index) => {
    if (!plainObject(raw)) fail('INVALID_RECORD', 'Record ' + (index + 1) + ' must be a plain object.');
    const sourceLocator = normalizeLocator(raw.sourceLocator);
    const locatorKey = canonicalJson(sourceLocator);
    if (seenLocators.has(locatorKey)) fail('DUPLICATE_SOURCE_LOCATOR', 'Two records cannot claim the same source location.');
    seenLocators.add(locatorKey);
    if (typeof raw.rawRecordHash !== 'string' || !HASH_RE.test(raw.rawRecordHash)) {
      fail('INVALID_RAW_RECORD_HASH', 'Record ' + (index + 1) + ' needs a lowercase SHA-256 hash of the source record.');
    }
    if (!RECORD_DISPOSITIONS.includes(raw.disposition)) fail('INVALID_RECORD_DISPOSITION', 'Record ' + (index + 1) + ' has an unsupported disposition.');
    if (!Object.hasOwn(raw, 'normalized')) fail('MISSING_NORMALIZED_RECORD', 'Record ' + (index + 1) + ' needs a normalized value, including null for a rejected or ignored row.');
    const normalized = JSON.parse(canonicalJson(raw.normalized));
    const normalizedHash = digest('invoiceguard.normalized-record.v1', normalized);
    const record = {
      recordId: expectedRecordId(tenantScopeRef, artifactSha256, sourceLocator, raw.rawRecordHash),
      sourceLocator,
      rawRecordHash: raw.rawRecordHash,
      normalized,
      normalizedHash,
      disposition: raw.disposition,
      issues: normalizeIssues(raw.issues)
    };
    record.recordHash = expectedRecordHash(record);
    return record;
  });

  const createdAt = validTimestamp(input.createdAt ?? new Date().toISOString(), 'createdAt');
  const envelope = {
    schema: SOURCE_ENVELOPE_SCHEMA,
    id: input.id == null ? randomUUID() : requiredText(input.id, 'envelope id', 100),
    tenantScopeRef,
    createdAt,
    source,
    artifact: {
      sha256: artifactSha256,
      byteLength: bytes.byteLength,
      mediaType: requiredText(input.mediaType ?? 'application/octet-stream', 'media type', 120),
      ...(input.fileName ? { fileName: requiredText(input.fileName, 'file name', 255) } : {})
    },
    parser,
    coverage: coverageFor(records),
    records
  };
  envelope.integrity = {
    algorithm: 'SHA-256',
    envelopeHash: digest('invoiceguard.source-envelope.v1', envelopeMaterial(envelope))
  };
  return envelope;
}

/** Verify content, record IDs, record hashes, dispositions, coverage and envelope digest. */
export function verifySourceEnvelope(envelope) {
  try {
    if (!plainObject(envelope) || envelope.schema !== SOURCE_ENVELOPE_SCHEMA) fail('INVALID_ENVELOPE', 'Unsupported source envelope schema.');
    if (!Array.isArray(envelope.records) || !plainObject(envelope.artifact) || !HASH_RE.test(envelope.artifact.sha256 ?? '')) {
      fail('INVALID_ENVELOPE', 'Envelope record or artifact structure is invalid.');
    }
    if (envelope.records.length > SOURCE_ENVELOPE_MAX_RECORDS) {
      fail('TOO_MANY_SOURCE_RECORDS', 'Envelope exceeds the hard 20,000-record safe limit.');
    }
    if (!Number.isSafeInteger(envelope.artifact.byteLength) || envelope.artifact.byteLength <= 0) {
      fail('INVALID_ARTIFACT_LENGTH', 'Artifact byteLength must be a positive safe integer.');
    }
    requiredText(envelope.id, 'envelope id', 100);
    requiredText(envelope.tenantScopeRef, 'tenant scope reference', 100);
    validTimestamp(envelope.createdAt, 'createdAt');
    requiredText(envelope.artifact.mediaType, 'media type', 120);
    if (!plainObject(envelope.source) || !plainObject(envelope.parser)) fail('INVALID_PROVENANCE', 'Envelope source or parser provenance is invalid.');
    requiredText(envelope.source.channel, 'source channel', 40);
    requiredText(envelope.source.system, 'source system', 120);
    validTimestamp(envelope.source.capturedAt, 'source.capturedAt');
    requiredText(envelope.parser.id, 'parser id', 120);
    requiredText(envelope.parser.version, 'parser version', 80);
    requiredText(envelope.parser.outputSchema, 'parser output schema', 120);

    const seen = new Set();
    for (const record of envelope.records) {
      if (!plainObject(record) || !plainObject(record.sourceLocator)) fail('INVALID_RECORD', 'Envelope contains a malformed record.');
      const sourceLocator = normalizeLocator(record.sourceLocator);
      const locator = canonicalJson(sourceLocator);
      if (seen.has(locator)) fail('DUPLICATE_SOURCE_LOCATOR', 'Envelope repeats a source locator.');
      seen.add(locator);
      if (typeof record.rawRecordHash !== 'string' || !HASH_RE.test(record.rawRecordHash)) fail('INVALID_RAW_RECORD_HASH', 'Envelope contains an invalid raw-record digest.');
      if (!RECORD_DISPOSITIONS.includes(record.disposition)) fail('INVALID_RECORD_DISPOSITION', 'Envelope contains an invalid record disposition.');
      if (canonicalJson(normalizeIssues(record.issues)) !== canonicalJson(record.issues)) fail('INVALID_ISSUES', 'Envelope contains non-canonical issue evidence.');
      if (record.normalizedHash !== digest('invoiceguard.normalized-record.v1', record.normalized)) {
        fail('NORMALIZED_HASH_MISMATCH', 'Normalized record hash mismatch at ' + locator + '.');
      }
      if (record.recordId !== expectedRecordId(envelope.tenantScopeRef, envelope.artifact.sha256, sourceLocator, record.rawRecordHash)) {
        fail('RECORD_ID_MISMATCH', 'Source record identity mismatch at ' + locator + '.');
      }
      if (record.recordHash !== expectedRecordHash(record)) fail('RECORD_HASH_MISMATCH', 'Source record digest mismatch at ' + locator + '.');
    }
    if (!Number.isSafeInteger(envelope.coverage?.sourceRecordCount) ||
        envelope.coverage.sourceRecordCount !== envelope.records.length) {
      fail('INCOMPLETE_SOURCE_COVERAGE', 'Envelope does not account for its declared source-record count.');
    }
    const expectedCoverage = coverageFor(envelope.records);
    if (canonicalJson(envelope.coverage) !== canonicalJson(expectedCoverage)) fail('COVERAGE_MISMATCH', 'Envelope coverage counters do not match its records.');
    const expectedEnvelopeHash = digest('invoiceguard.source-envelope.v1', envelopeMaterial(envelope));
    if (envelope.integrity?.algorithm !== 'SHA-256' || envelope.integrity?.envelopeHash !== expectedEnvelopeHash) {
      fail('ENVELOPE_HASH_MISMATCH', 'Envelope integrity digest does not match its content.');
    }
    return { ok: true, errors: [] };
  } catch (error) {
    return { ok: false, errors: [{ code: error.code ?? 'INVALID_ENVELOPE', message: error.message }] };
  }
}
