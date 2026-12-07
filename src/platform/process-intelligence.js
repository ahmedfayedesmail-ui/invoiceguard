import { parseProcessCsv } from '../../sfa/process/ocel/process-csv-adapter.js';
import { parseProcessXes } from '../../sfa/process/ocel/process-xes-adapter.js';
import { importOcel2Json } from '../../sfa/process/ocel/process-ocel2-adapter.js';
import { analyzeProcessEventLog, PROCESS_EVENT_LOG_SCHEMA } from '../../sfa/process/ocel/process-mining.js';
import { discoverProcessModel } from '../../sfa/process/ocel/process-model-discovery.js';
import { checkProcessConformance } from '../../sfa/process/ocel/process-conformance.js';
import { compareProcessVariantDrift } from '../../sfa/process/ocel/process-variant-drift.js';
import { buildProcessInsights } from '../../sfa/process/ocel/process-insights.js';

import { checkOcelIntegrity } from './dataset-analysis.js';

export const PLATFORM_PROCESS_INPUT_LIMIT_BYTES = 7 * 1024 * 1024;
export const PLATFORM_PROCESS_EVENT_LIMIT = 50_000;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function assertContent(content) {
  if (typeof content !== 'string') fail('Process content must be supplied as text.');
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > PLATFORM_PROCESS_INPUT_LIMIT_BYTES) fail('Process input exceeds the 7 MB platform preview limit.', 413);
}
function localeOf(value) {
  return ['en', 'es', 'ar'].includes(value) ? value : 'en';
}

/** Adapt the existing InvoiceGuard issue projection without inventing transitions or timestamps. */
export function buildIssueProcessEventLog(projection) {
  if (!projection || !Array.isArray(projection.issues) || !Array.isArray(projection.imports)) {
    fail('A valid InvoiceGuard issue projection is required.');
  }
  const imports = new Map(projection.imports.map((item) => [item.id, item]));
  const events = [];
  let incomplete = false;
  for (const item of projection.imports) {
    if ((item.defects?.length ?? 0) > 0 || (item.scopeNotes?.length ?? 0) > 0) incomplete = true;
  }
  for (const issue of projection.issues) {
    for (const [index, record] of (issue.history ?? []).entries()) {
      const source = imports.get(record.import);
      if (!source?.importedAt) { incomplete = true; continue; }
      events.push({
        caseId: String(issue.key),
        activity: `ISSUE_${String(record.status || 'UNKNOWN').toUpperCase()}`,
        timestamp: source.importedAt,
        eventId: `history:${issue.key}:${record.import}:${index}`
      });
    }
    for (const [index, event] of (issue.events ?? []).entries()) {
      if (!event.createdAt) { incomplete = true; continue; }
      events.push({
        caseId: String(issue.key),
        activity: `SELLER_${String(event.type || 'EVENT').toUpperCase()}`,
        timestamp: event.createdAt,
        eventId: `seller:${issue.key}:${event.id ?? index}`
      });
    }
  }
  return {
    schema: PROCESS_EVENT_LOG_SCHEMA,
    source: {
      system: 'InvoiceGuard',
      adapterSchema: 'invoiceguard-issue-projection.v1',
      activityLabelPolicy: 'invoiceguard-issue-family-state-v1'
    },
    extraction: {
      status: incomplete ? 'incomplete' : 'extracted',
      structurallyValid: true,
      eventCount: events.length,
      sourceImportCount: projection.imports.length,
      sourceIssueCount: projection.issues.length,
      note: 'Issue lifecycle and seller-authored actions only; this is not proof of invoice payment or tax acceptance.'
    },
    events
  };
}

function analyzeEventLog(eventLog, options = {}) {
  const analysis = analyzeProcessEventLog(eventLog, {
    maxEvents: PLATFORM_PROCESS_EVENT_LIMIT,
    maxCases: 20_000,
    maxVariants: 2_000
  });
  let model = null;
  let conformance = null;
  let drift = null;
  if (analysis.comparable) {
    model = discoverProcessModel(analysis, { minTransitionCases: 1 });
    if (options.referenceModel) conformance = checkProcessConformance(eventLog, options.referenceModel);
    if (options.previousAnalysis) drift = compareProcessVariantDrift(options.previousAnalysis, analysis);
  }
  const insights = buildProcessInsights({
    analysis, conformance, drift,
    locale: localeOf(options.locale),
    minimumCases: 10
  });
  return {
    schema: 'invoiceguard.process-analysis-result.v1',
    status: analysis.comparable ? 'COMPLETE' : 'INCOMPLETE',
    comparable: analysis.comparable,
    analysis, model, conformance, drift, insights,
    safeguards: [
      'Incomplete or ambiguous source logs are not comparable and do not produce a trusted process model.',
      'A discovered directly-follows model describes observed transitions; it does not prove that the process is correct.',
      'A candidate reference model is not an approved business policy unless a reviewer supplied and approved it.',
      'No financial, invoice, payment or marketplace state is changed by process analysis.'
    ]
  };
}

/** Analyze CSV, XES, OCEL 2.0 JSON, event-log JSON, or an InvoiceGuard issue projection. */
export function analyzePlatformProcess(input = {}) {
  const format = String(input.format ?? '').toLowerCase();
  let eventLog;
  if (format === 'csv') {
    assertContent(input.content);
    const mapping = input.mapping ?? {};
    eventLog = parseProcessCsv(input.content, {
      delimiter: input.delimiter ?? 'comma',
      caseIdColumn: mapping.caseId,
      activityColumn: mapping.activity,
      timestampColumn: mapping.timestamp,
      eventIdColumn: mapping.eventId,
      sequenceColumn: mapping.sequence,
      maxRows: PLATFORM_PROCESS_EVENT_LIMIT + 1,
      runId: input.runId
    });
  } else if (format === 'xes') {
    assertContent(input.content);
    eventLog = parseProcessXes(input.content, {
      caseIdKey: input.mapping?.caseIdKey,
      activityKey: input.mapping?.activityKey,
      timestampKey: input.mapping?.timestampKey,
      eventIdKey: input.mapping?.eventIdKey,
      sequenceKey: input.mapping?.sequenceKey,
      maxEvents: PLATFORM_PROCESS_EVENT_LIMIT,
      maxTraces: 20_000,
      runId: input.runId
    });
  } else if (format === 'ocel2-json') {
    assertContent(input.content);
    let document;
    try { document = JSON.parse(input.content); } catch { fail('OCEL 2.0 content is not valid JSON.'); }
    const guard = checkOcelIntegrity(document, { strictRefs: true });
    if (guard.issues.some((i) => i.severity === 'blocking')) {
      return {
        schema: 'invoiceguard.process-analysis-result.v1', status: 'REFUSED', comparable: false, integrity: guard.issues,
        refused: { code: guard.issues.find((i) => i.severity === 'blocking').code }, objectCentric: null, analysis: null, model: null,
        conformance: null, drift: null, insights: null,
        safeguards: ['The log has repeated event ids or links to objects it never declares; it was not analysed.']
      };
    }
    const objectCentric = importOcel2Json(document, {
      caseObjectType: input.caseObjectType ?? null,
      maxEvents: PLATFORM_PROCESS_EVENT_LIMIT,
      maxObjects: 50_000,
      maxRelationships: 200_000,
      maxAttributes: 200_000
    });
    if (!objectCentric.caseProjection) {
      return {
        schema: 'invoiceguard.process-analysis-result.v1',
        status: objectCentric.status.toUpperCase(),
        comparable: false, objectCentric, analysis: null, model: null,
        conformance: null, drift: null, insights: null,
        safeguards: ['OCEL 2.0 remains object-centric until the user explicitly selects a case object type. No case notion is guessed.']
      };
    }
    eventLog = objectCentric.caseProjection.eventLog;
    return { ...analyzeEventLog(eventLog, input), objectCentric };
  } else if (format === 'invoiceguard-issue-projection') {
    eventLog = buildIssueProcessEventLog(input.projection);
  } else if (format === 'event-log-json') {
    assertContent(input.content);
    try { eventLog = JSON.parse(input.content); } catch { fail('Event-log content is not valid JSON.'); }
  } else {
    fail('format must be one of: csv, xes, ocel2-json, event-log-json, invoiceguard-issue-projection.');
  }
  return analyzeEventLog(eventLog, input);
}
