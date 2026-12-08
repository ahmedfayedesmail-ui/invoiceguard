// src/truth/process-bridge.js
// Converts canonical events into the WITNESS event-log schema, runs process analysis,
// and translates process findings back into the evidence envelope.
// Financial context (amount per event) is attached by this bridge; the process engine never sees money directly.

import { analyzeProcessEventLog, PROCESS_EVENT_LOG_SCHEMA } from '../../sfa/process/ocel/process-mining.js';
import { discoverProcessModel } from '../../sfa/process/ocel/process-model-discovery.js';
import { buildProcessInsights } from '../../sfa/process/ocel/process-insights.js';
import { createFinding } from '../core/evidence.js';
import { createHash } from 'node:crypto';

function hashOf(parts) { return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 16); }

export const MAX_BRIDGE_EVENTS = 50_000;

export function buildEventLog(canonical, { runId = null, maxEvents = MAX_BRIDGE_EVENTS } = {}) {
  const allEvents = canonical.events ?? [];
  if (!allEvents.length) return null;
  const truncated = allEvents.length > maxEvents;
  const events = truncated ? allEvents.slice(0, maxEvents) : allEvents;
  const missingTime = (canonical.issues ?? []).some((i) => i.code === 'EVENT_WITHOUT_TIME' || i.code === 'DATE_TIMEZONE_REQUIRED');

  return {
    schema: PROCESS_EVENT_LOG_SCHEMA,
    runId: runId ?? canonical.runId,
    observedAt: canonical.createdAt,
    source: { system: canonical.sourceSystem, adapterSchema: 'invoiceguard-canonical.v1', activityLabelPolicy: 'invoiceguard-document-type-v1' },
    extraction: {
      status: (truncated || missingTime) ? 'incomplete' : 'extracted',
      structurallyValid: true,
      eventCount: events.length,
      totalEventCount: allEvents.length,
      truncated,
      droppedEventCount: truncated ? allEvents.length - events.length : 0
    },
    events: events.map((e) => ({
      caseId: e.caseId,
      activity: e.activity,
      timestamp: e.timestamp,
      eventId: e.eventId,
      amount: e.amountSerialized?.decimal ?? null,
      currency: e.amountSerialized?.currency ?? null
    }))
  };
}

export function analyseProcess(canonical, options = {}) {
  const maxEvents = options.maxEvents ?? MAX_BRIDGE_EVENTS;
  const eventLog = buildEventLog(canonical, { ...options, maxEvents });
  if (!eventLog || !eventLog.events.length) {
    return { status: 'NO_EVENTS', comparable: false, truncated: false, totalEventCount: 0, droppedEventCount: 0, analysis: null, model: null, insights: null, findings: [], eventCount: 0 };
  }

  const truncated = eventLog.extraction.truncated === true;
  let analysis;
  try {
    analysis = analyzeProcessEventLog(eventLog, { maxEvents, maxCases: 20_000, maxVariants: 2_000 });
  } catch (error) {
    return { status: 'ANALYSIS_FAILED', comparable: false, truncated, totalEventCount: eventLog.extraction.totalEventCount, droppedEventCount: eventLog.extraction.droppedEventCount, error: error.message, analysis: null, model: null, insights: null, findings: [], eventCount: eventLog.events.length };
  }

  const comparable = Boolean(analysis.comparable) && !truncated;
  const model = comparable ? discoverProcessModel(analysis, { minTransitionCases: 1 }) : null;
  const insights = buildProcessInsights({ analysis, conformance: null, drift: null, locale: options.locale ?? 'en', minimumCases: 2 });

  const findings = [];
  if (comparable && analysis.summary) {
    const { reworkCount, totalCases } = analysis.summary;
    if (reworkCount > 0 && totalCases > 0) {
      const reworkRate = reworkCount / totalCases;
      if (reworkRate > 0.5) {
        findings.push(createFinding({
          id: 'process-rework-' + hashOf([canonical.runId, 'rework']),
          kind: 'process_rework_detected', severity: 'medium',
          title: 'More than half of the business cases in this dataset contain repeated activities.',
          action: 'Review the most common repeated steps in the process view to identify where rework is occurring.',
          valueClass: 'calculated', financialClass: 'informational', direction: 'unknown',
          confidence: 0.8, confidenceMethod: 'rework-count-over-case-count',
          amount: null, objects: [], events: [],
          evidence: [{ sourceSystem: canonical.sourceSystem, sourceRef: 'process-analysis', line: 0, excerpt: 'reworkCount=' + reworkCount + ', totalCases=' + totalCases, observedAt: canonical.createdAt }],
          calculation: 'reworkCount ' + reworkCount + ' / totalCases ' + totalCases + ' = ' + reworkRate.toFixed(2) + ' rework rate.',
          assumptions: ['A repeated activity in a single case is counted as rework.'],
          limits: ['This describes repeated activities in the event log; it does not prove a business-rule violation or identify the root cause.'],
          tenantId: null, datasetId: canonical.runId
        }));
      }
    }
  }

  const safeguards = [
    'The process view is built from the same records as the financial checks; it shows observed transitions only.',
    'An incomplete event log is not comparable and does not produce a trusted model.',
    'No financial, invoice, payment or marketplace state is changed by process analysis.'
  ];
  if (truncated) {
    safeguards.push('Event log was truncated at ' + maxEvents + ' events (' + eventLog.extraction.droppedEventCount + ' events omitted); process extraction is marked INCOMPLETE.');
  }

  return {
    status: comparable ? 'COMPLETE' : 'INCOMPLETE',
    comparable,
    truncated,
    eventCount: eventLog.events.length,
    totalEventCount: eventLog.extraction.totalEventCount,
    droppedEventCount: eventLog.extraction.droppedEventCount,
    analysis,
    model,
    insights,
    findings,
    safeguards
  };
}
