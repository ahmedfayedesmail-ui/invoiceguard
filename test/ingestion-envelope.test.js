import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalJson, createSourceEnvelope, sha256Hex, verifySourceEnvelope,
  SOURCE_ENVELOPE_SCHEMA, SOURCE_ENVELOPE_MAX_BYTES, SOURCE_ENVELOPE_MAX_RECORDS
} from '../src/ingestion/envelope.js';

const raw = Buffer.from('date,amount,currency\n2026-12-06,10.00,EUR\n');
const recordHash = sha256Hex(Buffer.from('2026-12-06,10.00,EUR'));
const base = () => ({
  id: 'import-test-1',
  tenantScopeRef: 'workspace-ref-opaque-01',
  createdAt: '2026-12-06T10:00:00.000Z',
  artifactBytes: raw,
  fileName: 'bank.csv',
  mediaType: 'text/csv',
  source: {
    channel: 'FILE_UPLOAD',
    system: 'BANK_EXPORT',
    capturedAt: '2026-12-06T09:00:00.000Z',
    accountRef: 'masked-account-ref',
    period: { from: '2026-12-01', to: '2026-12-06' }
  },
  parser: {
    id: 'bank-statement-csv',
    version: '1.0.0',
    outputSchema: 'invoiceguard.bank-transaction.v1',
    mappingProfileVersion: 'profile-3'
  },
  expectedRecordCount: 2,
  records: [
    {
      sourceLocator: { kind: 'csv-row', value: 2 },
      rawRecordHash: recordHash,
      normalized: { amountMinor: '1000', currency: 'EUR', date: '2026-12-06' },
      disposition: 'ACCEPTED',
      issues: []
    },
    {
      sourceLocator: { kind: 'csv-row', value: 3 },
      rawRecordHash: sha256Hex(Buffer.from('rejected-row')),
      normalized: null,
      disposition: 'REJECTED',
      issues: [{ code: 'INVALID_AMOUNT', severity: 'ERROR', message: 'Amount does not match declared separators.' }]
    }
  ]
});

test('creates a verifiable source envelope with source, parser and row-level provenance', () => {
  const envelope = createSourceEnvelope(base());
  assert.equal(envelope.schema, SOURCE_ENVELOPE_SCHEMA);
  assert.equal(envelope.artifact.sha256, sha256Hex(raw));
  assert.equal(envelope.coverage.sourceRecordCount, 2);
  assert.equal(envelope.coverage.acceptedRecordCount, 1);
  assert.equal(envelope.coverage.rejectedRecordCount, 1);
  assert.equal(envelope.records[0].normalized.amountMinor, '1000');
  assert.equal(verifySourceEnvelope(envelope).ok, true);
});

test('canonical JSON sorts keys recursively and normalizes negative zero', () => {
  assert.equal(canonicalJson({ z: 1, a: { y: -0, x: true } }), '{"a":{"x":true,"y":0},"z":1}');
  assert.equal(canonicalJson([2, 1]), '[2,1]');
});

test('rejects non-canonical values instead of silently dropping or changing data', () => {
  assert.throws(() => canonicalJson({ amount: undefined }), /Undefined value/);
  assert.throws(() => canonicalJson({ amount: Number.NaN }), /Non-finite number/);
  assert.throws(() => canonicalJson({ amount: 9007199254740992 }), /Unsafe integer/);
  const cyclic = {}; cyclic.self = cyclic;
  assert.throws(() => canonicalJson(cyclic), /Cyclic value/);
  assert.throws(() => canonicalJson(new Date()), /plain JSON objects/);
  assert.throws(() => canonicalJson([, 1]), /Sparse array/);
});

test('requires explicit outcomes for every source record and forbids duplicate source locations', () => {
  const incomplete = base();
  delete incomplete.expectedRecordCount;
  assert.throws(() => createSourceEnvelope(incomplete), /expectedRecordCount is required/);
  assert.throws(() => createSourceEnvelope({ ...base(), expectedRecordCount: 3 }), /expectedRecordCount is required/);
  const duplicate = base();
  duplicate.records[1].sourceLocator = { kind: 'csv-row', value: 2 };
  assert.throws(() => createSourceEnvelope(duplicate), /same source location/);
});

test('rejects untrusted or malformed provenance, timestamps and record identity', () => {
  assert.throws(() => createSourceEnvelope({ ...base(), source: { ...base().source, capturedAt: '2026-12-06 09:00:00' } }), /explicit timezone/);
  assert.throws(() => createSourceEnvelope({ ...base(), parser: { id: '', version: '1', outputSchema: 'x' } }), /non-empty string/);
  assert.throws(() => createSourceEnvelope({ ...base(), records: [{ ...base().records[0], rawRecordHash: 'not-a-hash' }], expectedRecordCount: 1 }), /lowercase SHA-256/);
  assert.throws(() => createSourceEnvelope({ ...base(), records: [{ ...base().records[0], disposition: 'MAYBE' }], expectedRecordCount: 1 }), /unsupported disposition/);
});

test('rejects oversized or empty files before building an envelope', () => {
  assert.throws(() => createSourceEnvelope({ ...base(), artifactBytes: Buffer.alloc(0) }), /non-empty/);
  assert.throws(() => createSourceEnvelope({ ...base(), maxArtifactBytes: 10 }), /configured 10 byte limit/);
});

test('a per-call artifact limit may lower, but cannot raise, the hard envelope size cap', () => {
  assert.throws(() => createSourceEnvelope({
    ...base(), maxArtifactBytes: SOURCE_ENVELOPE_MAX_BYTES + 1
  }), /cannot exceed the hard 25 MB limit/);
});

test('detects changes to normalized records, row locators, record order, coverage and manifest metadata', () => {
  const original = createSourceEnvelope(base());
  const cases = [
    (x) => { x.records[0].normalized.amountMinor = '1001'; },
    (x) => { x.records[0].sourceLocator.value = 4; },
    (x) => { x.records.reverse(); },
    (x) => { x.coverage.acceptedRecordCount = 99; },
    (x) => { x.parser.version = '9.9.9'; }
  ];
  for (const mutate of cases) {
    const altered = structuredClone(original);
    mutate(altered);
    assert.equal(verifySourceEnvelope(altered).ok, false);
  }
});

test('keeps the exact source artifact identity separate from normalized output identity', () => {
  const a = createSourceEnvelope(base());
  const changedMapping = base();
  changedMapping.id = 'import-test-2';
  changedMapping.parser.mappingProfileVersion = 'profile-4';
  changedMapping.records[0].normalized.amountMinor = '999';
  const b = createSourceEnvelope(changedMapping);
  assert.equal(a.artifact.sha256, b.artifact.sha256);
  assert.notEqual(a.records[0].normalizedHash, b.records[0].normalizedHash);
  assert.notEqual(a.integrity.envelopeHash, b.integrity.envelopeHash);
});

test('rejects tampering with raw row digest, record disposition or issue evidence', () => {
  const original = createSourceEnvelope(base());
  for (const mutate of [
    x => { x.records[0].rawRecordHash = sha256Hex(Buffer.from('different')); },
    x => { x.records[0].disposition = 'REVIEW'; },
    x => { x.records[0].issues.push({ code: 'NEW', severity: 'WARNING', message: 'Changed' }); }
  ]) {
    const altered = structuredClone(original);
    mutate(altered);
    assert.equal(verifySourceEnvelope(altered).ok, false);
  }
});

test('does not persist or expose source artifact bytes in the envelope', () => {
  const envelope = createSourceEnvelope(base());
  assert.equal(Object.hasOwn(envelope, 'artifactBytes'), false);
  assert.equal(JSON.stringify(envelope).includes('2026-12-06,10.00,EUR'), false);
  assert.equal(envelope.artifact.byteLength, raw.byteLength);
});


test('rejects object accessors, symbol keys and custom array properties from canonical data', () => {
  const withGetter = {};
  Object.defineProperty(withGetter, 'amount', { enumerable: true, get() { return '10'; } });
  assert.throws(() => canonicalJson(withGetter), /data properties/);
  const withSymbol = { amount: '10' };
  withSymbol[Symbol('hidden')] = 'secret';
  assert.throws(() => canonicalJson(withSymbol), /Symbol properties/);
  const withArrayProperty = [1, 2];
  withArrayProperty.extra = 'not serialized';
  assert.throws(() => canonicalJson(withArrayProperty), /only indexed items/);
});

test('source record identity is stable across parser mapping changes but envelope identity changes', () => {
  const a = createSourceEnvelope(base());
  const changed = base();
  changed.id = 'import-test-3';
  changed.parser.mappingProfileVersion = 'profile-99';
  changed.records[0].normalized.amountMinor = '1234';
  const b = createSourceEnvelope(changed);
  assert.equal(a.records[0].recordId, b.records[0].recordId);
  assert.notEqual(a.records[0].recordHash, b.records[0].recordHash);
  assert.notEqual(a.integrity.envelopeHash, b.integrity.envelopeHash);
});


test('rejects impossible calendar dates, times and timezone offsets', () => {
  for (const capturedAt of [
    '2026-02-31T09:00:00Z',
    '2026-12-06T25:00:00Z',
    '2026-12-06T09:00:00+24:00',
    '2026-12-06T09:00:00+02:99'
  ]) {
    assert.throws(() => createSourceEnvelope({
      ...base(), source: { ...base().source, capturedAt }
    }), /real calendar timestamp/);
  }
});


test('copies normalized records and source-period metadata so later adapter mutation cannot alter the envelope', () => {
  const input = base();
  const envelope = createSourceEnvelope(input);
  input.records[0].normalized.amountMinor = '999999';
  input.source.period.from = '1900-01-01';
  assert.equal(envelope.records[0].normalized.amountMinor, '1000');
  assert.equal(envelope.source.period.from, '2026-12-01');
  assert.equal(verifySourceEnvelope(envelope).ok, true);
});


test('same artifact rows receive different identities in different tenant scopes', () => {
  const a = createSourceEnvelope(base());
  const otherTenant = base();
  otherTenant.tenantScopeRef = 'workspace-ref-opaque-02';
  const b = createSourceEnvelope(otherTenant);
  assert.equal(a.artifact.sha256, b.artifact.sha256);
  assert.notEqual(a.records[0].recordId, b.records[0].recordId);
  assert.notEqual(a.integrity.envelopeHash, b.integrity.envelopeHash);
});

test('requires an opaque tenant scope reference before producing source identities', () => {
  const input = base();
  delete input.tenantScopeRef;
  assert.throws(() => createSourceEnvelope(input), /tenant scope reference/);
});

 
test('rejects record counts above the hard safe limit before constructing row evidence', () => {
  const row = base().records[0];
  const records = Array.from({ length: SOURCE_ENVELOPE_MAX_RECORDS + 1 }, (_, index) => ({
    ...row,
    sourceLocator: { kind: 'csv-row', value: index + 2 }
  }));
  assert.throws(() => createSourceEnvelope({
    ...base(),
    expectedRecordCount: records.length,
    records
  }), /hard 20,000-record safe limit/);
});

 
test('verifier rejects envelopes above the hard record ceiling', () => {
  const envelope = createSourceEnvelope(base());
  envelope.records = Array.from({ length: SOURCE_ENVELOPE_MAX_RECORDS + 1 }, () => envelope.records[0]);
  assert.equal(verifySourceEnvelope(envelope).ok, false);
  assert.equal(verifySourceEnvelope(envelope).errors[0].code, 'TOO_MANY_SOURCE_RECORDS');
});
