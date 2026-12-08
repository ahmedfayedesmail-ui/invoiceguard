// src/truth/canonical.js
// One normalisation step for every document the platform accepts, and one canonical event stream
// built from the same records. Finance and process analysis read these, so a process finding and a
// financial finding always talk about the same objects.
 
import { createHash } from 'node:crypto';
import { fromDecimal, money, serialize as serializeMoney, isMoney, zero } from '../core/money.js';
import { normaliseCurrency, instantOf, statusAt } from '../core/currency.js';
import { provenance } from '../core/evidence.js';
 
export const CANONICAL_SCHEMA = 'invoiceguard.canonical.v1';
 
function hashOf(parts) {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex');
}
 
function readAmount(record, field, currency, issues, context) {
  const raw = record[field];
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    if (isMoney(raw)) return raw;
    if (typeof raw === 'object' && raw.minor !== undefined) return money(raw.minor, raw.currency ?? currency);
    if (typeof raw === 'string') return fromDecimal(raw, currency);
    if (typeof raw === 'number') {
      issues.push({ code: 'AMOUNT_GIVEN_AS_NUMBER', severity: 'warning', message: context + ': the ' + field + ' arrived as a floating-point number. It was refused.', ids: [context] });
      return null;
    }
    issues.push({ code: 'AMOUNT_UNREADABLE', severity: 'warning', message: context + ': the ' + field + ' could not be read.', ids: [context] });
    return null;
  } catch (error) {
    issues.push({ code: error.code ?? 'AMOUNT_UNREADABLE', severity: 'warning', message: context + ': ' + error.message, ids: [context] });
    return null;
  }
}
 
function readInstant(value, field, issues, context, sourceTimezoneOffset = null) {
  if (!value) return null;
  try { return instantOf(value, field, { sourceTimezoneOffset }).toISOString(); } catch (error) {
    const code = error.code === 'DATE_TIMEZONE_REQUIRED' ? 'DATE_TIMEZONE_REQUIRED' : 'DATE_UNREADABLE';
    issues.push({ code, severity: 'warning', message: context + ': ' + error.message, ids: [context] });
    return null;
  }
}
 
export function canonicalise(input = {}) {
  const issues = [];
  const runId = String(input.runId ?? 'run-' + Date.now());
  const sourceSystem = String(input.sourceSystem ?? 'upload');
  const sourceTimezoneOffset = input.sourceTimezoneOffset ?? null;
  const now = input.now ? instantOf(input.now, 'run time', { sourceTimezoneOffset }).toISOString() : new Date().toISOString();
  const raw = input.documents ?? {};
  const documents = [];
  const events = [];
 
  const push = (doc) => { documents.push(Object.freeze(doc)); return doc; };
 
  const normaliseOne = (record, type, index) => {
    const context = type + ' ' + (record.id ?? record.number ?? '#' + (index + 1));
    let currency;
    try { currency = normaliseCurrency(record.currency); } catch {
      issues.push({ code: 'CURRENCY_MISSING', severity: 'warning', message: context + ': no readable currency; excluded from money checks.', ids: [context] });
      return null;
    }
    const issuedAt = readInstant(record.issuedAt ?? record.date ?? record.bookedAt, 'date', issues, context, sourceTimezoneOffset);
    if (issuedAt) {
      const life = statusAt(currency, issuedAt);
      if (life.status !== 'ACTIVE') {
        issues.push({ code: 'CURRENCY_NOT_ACTIVE_ON_DATE', severity: 'warning', message: context + ': ' + currency + ' was ' + life.status.toLowerCase().replace(/_/g, ' ') + ' on ' + issuedAt.slice(0, 10) + '.', ids: [context] });
      }
    }
    const total = readAmount(record, 'total', currency, issues, context);
    const tax = readAmount(record, 'tax', currency, issues, context);
    if (!total) return null;
 
    const id = String(record.id ?? record.number ?? type + '-' + (index + 1));
    const references = [...new Set(
      [record.number, record.invoiceNumber, record.orderId, record.shipmentId, record.reference, ...(record.references ?? [])]
        .filter((x) => x !== null && x !== undefined && String(x).trim() !== '')
        .map((x) => String(x).trim())
    )];
 
    const prov = provenance({
      sourceSystem: record.sourceSystem ?? sourceSystem,
      sourceRef: record.sourceRef ?? record.file ?? (type + 's'),
      line: Number.isInteger(record.line) ? record.line : index + 1,
      excerpt: record.excerpt ?? [id, record.counterparty ?? '', serializeMoney(total).decimal, currency, issuedAt ?? ''].filter(Boolean).join(' | '),
      observedAt: record.observedAt ?? now,
      ingestRunId: runId,
      recordHash: hashOf([type, id, currency, total.minor.toString(), issuedAt ?? ''])
    });
 
    return push({
      key: type + ':' + id,
      type, id,
      number: record.number ? String(record.number) : null,
      counterparty: record.counterparty ? String(record.counterparty) : null,
      counterpartyId: record.counterpartyId ? String(record.counterpartyId) : null,
      currency, total,
      tax: tax ?? zero(currency),
      issuedAt,
      dueAt: readInstant(record.dueAt, 'due date', issues, context, sourceTimezoneOffset),
      references,
      appliesTo: record.appliesTo ? String(record.appliesTo) : null,
      description: record.description ? String(record.description) : null,
      provenance: prov
    });
  };
 
  const lists = [
    ['invoice', raw.invoices], ['credit_note', raw.creditNotes], ['payment', raw.payments],
    ['order', raw.orders], ['shipment', raw.shipments], ['settlement_line', raw.settlementLines]
  ];
  for (const [type, list] of lists) {
    if (!Array.isArray(list)) continue;
    list.forEach((record, index) => normaliseOne(record, type, index));
  }
 
  const seen = new Map();
  const deduped = [];
  for (const doc of documents) {
    if (seen.has(doc.key)) {
      issues.push({ code: 'DUPLICATE_RECORD_KEY', severity: 'warning', message: 'Two records share ' + doc.key + '. The first was kept.', ids: [doc.key] });
      continue;
    }
    seen.set(doc.key, doc);
    deduped.push(doc);
  }
 
  const ACTIVITY = {
    invoice: 'Invoice issued', credit_note: 'Credit note issued', payment: 'Payment recorded',
    order: 'Order placed', shipment: 'Shipment dispatched', settlement_line: 'Settlement line booked'
  };
 
  for (const doc of deduped) {
    if (!doc.issuedAt) {
      issues.push({ code: 'EVENT_WITHOUT_TIME', severity: 'warning', message: doc.key + ' has no readable date, so it is excluded from the process view.', ids: [doc.key] });
      continue;
    }
    const objects = [{ type: doc.type, id: doc.id, qualifier: 'subject' }];
    for (const ref of doc.references) if (ref !== doc.id) objects.push({ type: 'reference', id: ref, qualifier: 'mentions' });
    if (doc.counterpartyId || doc.counterparty) objects.push({ type: 'counterparty', id: String(doc.counterpartyId ?? doc.counterparty), qualifier: 'with' });
    events.push(Object.freeze({
      eventId: 'evt-' + hashOf([doc.key, doc.issuedAt]).slice(0, 20),
      activity: ACTIVITY[doc.type] ?? doc.type,
      timestamp: doc.issuedAt,
      caseId: doc.references.find((r) => r !== doc.id) ?? doc.id,
      documentKey: doc.key,
      amountSerialized: serializeMoney(doc.total),
      objects
    }));
  }
 
  events.sort((a, b) => a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0);
 
  return Object.freeze({
    schema: CANONICAL_SCHEMA,
    runId, sourceSystem, createdAt: now,
    issues,
    documents: deduped,
    events,
    stats: {
      documentCount: deduped.length, eventCount: events.length,
      issueCount: issues.length,
      blockingIssues: issues.filter((i) => i.severity === 'blocking').length,
      documentsByType: Object.fromEntries(
        ['invoice', 'credit_note', 'payment', 'order', 'shipment', 'settlement_line']
          .map((t) => [t, deduped.filter((d) => d.type === t).length])
      )
    }
  });
}
