// InvoiceGuard Process Intelligence V1 — Data Readiness, Clock Provenance & Mapping Diagnostics Adapter
// Explicitly surfaces timestamp quality, posting-date vs value-date conflation risks, ambiguous joins,
// and missing process milestones without inventing synthetic precision.

import { EVENT_TYPE, OBJECT_TYPE, TIME_PRECISION } from '../../domain/canonical-model.js';
import { parseTimeMs } from '../discovery.js';

export function assessProcessDataReadiness({
  graph,
  artifacts = [],
  profiles = [],
  rejectedRows = [],
  mappingOverrides = {},
  perspectiveId = 'O2C_INVOICE',
} = {}) {
  if (!graph) {
    return {
      overallStatus: 'INSUFFICIENT_DATA',
      readinessScorePct: 0,
      counts: { objects: 0, events: 0, relations: 0, artifacts: 0, rejectedRows: 0, ambiguousCorrelations: 0 },
      clockQuality: { exactCount: 0, dateOnlyCount: 0, syntheticCount: 0, syntheticPct: 0, dateOnlyPct: 0 },
      dateSemantics: {
        hasBankValueDates: false,
        hasPostingDatesOnly: false,
        negativeTransitionCount: 0,
      },
      mappingStatus: [],
      gaps: [
        {
          gapId: 'GAP-NO-GRAPH',
          severity: 'CRITICAL',
          title: 'No normalized object-centric graph available',
          detail: 'Upload CSV/TSV exports or an OCEL 2.0 JSON event log to begin analysis.',
          affectedCount: 0,
          remediation: 'Upload invoice and payment files or run the synthetic demo dataset.',
        },
      ],
      disclosures: ['No process events available; metrics cannot be computed.'],
    };
  }

  const totalObjects = graph.objects.size;
  const totalEvents = graph.events.size;
  const totalRelations = graph.objectRelations.length;
  const ambiguousCorrelationsCount = graph.ambiguousCorrelations.length;
  const rejectedRowsCount = rejectedRows.length;

  let exactCount = 0;
  let dateOnlyCount = 0;
  let syntheticCount = 0;
  let postingDateEventsCount = 0;
  let bankValueDateEventsCount = 0;
  const missingEventTimeIds = [];

  for (const evt of graph.events.values()) {
    if (!evt.eventTime || parseTimeMs(evt.eventTime) === null) {
      missingEventTimeIds.push(evt.eventId);
    }
    if (evt.timePrecision === TIME_PRECISION.EXACT_TIMESTAMP) exactCount++;
    else if (evt.timePrecision === TIME_PRECISION.DATE_ONLY_UTC) dateOnlyCount++;
    else if (evt.timePrecision === TIME_PRECISION.SYNTHETIC_MILESTONE) syntheticCount++;

    if (evt.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code || evt.eventType === EVENT_TYPE.PAYMENT_RELEASED.code) {
      const clockType = String(evt.attributes?.clockType || evt.attributes?.dateSource || '').toUpperCase();
      if (clockType.includes('POSTING') || evt.attributes?.isAccountingPostingFallback) {
        postingDateEventsCount++;
      } else {
        bankValueDateEventsCount++;
      }
    }
  }

  // Scan within each object lifecycle for negative timestamp transitions (clock skew / backdated docs)
  let negativeTransitionCount = 0;
  const negativeTransitionExamples = [];
  for (const obj of graph.objects.values()) {
    const evts = graph.getEventsForObject(obj.objectId);
    for (let i = 1; i < evts.length; i++) {
      const t0 = parseTimeMs(evts[i - 1].eventTime);
      const t1 = parseTimeMs(evts[i].eventTime);
      if (t0 !== null && t1 !== null && t1 < t0) {
        negativeTransitionCount++;
        if (negativeTransitionExamples.length < 10) {
          negativeTransitionExamples.push({
            objectId: obj.objectId,
            externalRef: obj.externalRef,
            from: evts[i - 1].eventType,
            fromTime: evts[i - 1].eventTime,
            to: evts[i].eventType,
            toTime: evts[i].eventTime,
          });
        }
      }
    }
  }

  // Coverage of key lifecycle object types
  const invoices = graph.getObjectsByType(OBJECT_TYPE.INVOICE);
  const supplierInvoices = graph.getObjectsByType(OBJECT_TYPE.SUPPLIER_INVOICE);
  const deliveries = graph.getObjectsByType(OBJECT_TYPE.DELIVERY);
  const goodsReceipts = graph.getObjectsByType(OBJECT_TYPE.GOODS_RECEIPT);
  const payments = graph.getObjectsByType(OBJECT_TYPE.PAYMENT);

  const gaps = [];
  const disclosures = [];

  if (totalEvents === 0 || totalObjects === 0) {
    gaps.push({
      gapId: 'GAP-EMPTY-LOG',
      severity: 'CRITICAL',
      title: 'Zero canonical objects or events extracted',
      detail: 'Input files did not produce any mappable objects or events.',
      affectedCount: rejectedRowsCount,
      remediation: 'Verify column header mappings in the Ingestion Mapping tab.',
    });
  }

  const syntheticPct = totalEvents ? Number(((syntheticCount / totalEvents) * 100).toFixed(1)) : 0;
  const dateOnlyPct = totalEvents ? Number(((dateOnlyCount / totalEvents) * 100).toFixed(1)) : 0;

  if (dateOnlyPct > 50) {
    disclosures.push(
      `${dateOnlyPct}% of events use DATE_ONLY_UTC precision (no HH:MM:SS); same-day transitions report 0h wait due to day-level granularity.`
    );
  }
  if (syntheticCount > 0) {
    gaps.push({
      gapId: 'GAP-SYNTHETIC-MILESTONES',
      severity: 'MEDIUM',
      title: 'Derived milestone timestamps present',
      detail: `${syntheticCount} events (${syntheticPct}%) carry SYNTHETIC_MILESTONE timestamps rather than raw source clocks.`,
      affectedCount: syntheticCount,
      remediation: 'Supply actual due date / acceptance timestamps to upgrade SLA and due-date conformance accuracy.',
    });
  }
  if (postingDateEventsCount > 0) {
    gaps.push({
      gapId: 'GAP-POSTING-DATE-PAYMENT',
      severity: 'HIGH',
      title: 'Accounting posting dates used without bank value dates',
      detail: `${postingDateEventsCount} payment event(s) rely on posting/fallback timestamps. Posting dates must not be treated as proof of cash receipt.`,
      affectedCount: postingDateEventsCount,
      remediation: 'Map explicit bankValueDate / fecha valor or upload bank evidence.',
    });
  }
  if (ambiguousCorrelationsCount > 0) {
    gaps.push({
      gapId: 'GAP-AMBIGUOUS-CORRELATIONS',
      severity: 'HIGH',
      title: 'Quarantined ambiguous document/payment correlations',
      detail: `${ambiguousCorrelationsCount} cross-table match(es) lacked deterministic IDs and were quarantined instead of guessed.`,
      affectedCount: ambiguousCorrelationsCount,
      remediation: 'Resolve counterparty reference or allocate payments explicitly via invoice reference.',
    });
  }
  if (rejectedRowsCount > 0) {
    gaps.push({
      gapId: 'GAP-REJECTED-ROWS',
      severity: 'MEDIUM',
      title: 'Malformed or unparseable source rows excluded',
      detail: `${rejectedRowsCount} row(s) had invalid dates/amounts/missing keys and were isolated cleanly.`,
      affectedCount: rejectedRowsCount,
      remediation: 'Inspect rejected row log and confirm decimal/date format conventions.',
    });
  }
  if (invoices.length > 0 && deliveries.length === 0) {
    gaps.push({
      gapId: 'GAP-O2C-NO-DELIVERIES',
      severity: 'HIGH',
      title: 'Customer invoices lack delivery / service-completion dates',
      detail: 'Delivery-to-billing lag and statutory Ley 3/2004 default due-date checks fall back to INSUFFICIENT_DATA.',
      affectedCount: invoices.length,
      remediation: 'Include a deliveries table or deliveryDate column in customer invoices.',
    });
  }
  if (supplierInvoices.length > 0 && goodsReceipts.length === 0) {
    gaps.push({
      gapId: 'GAP-P2P-NO-GRN',
      severity: 'HIGH',
      title: 'Supplier invoices lack Goods Receipt (3-way match) events',
      detail: 'P2P-CONF-02 (GRN before invoice approval) cannot verify physical receipt timing.',
      affectedCount: supplierInvoices.length,
      remediation: 'Include PO/Goods Receipt records or receiptDate column.',
    });
  }
  if (negativeTransitionCount > 0) {
    gaps.push({
      gapId: 'GAP-NEGATIVE-DURATIONS',
      severity: 'MEDIUM',
      title: 'Backward or out-of-sequence event timestamps detected',
      detail: `${negativeTransitionCount} consecutive lifecycle transitions move backward in time (e.g., invoice before order/delivery); clamped out of positive wait averages.`,
      affectedCount: negativeTransitionCount,
      remediation: 'Inspect timezone offsets and source document dating on highlighted records.',
    });
  }

  const mappingStatus = (profiles || []).map((p) => {
    const proposals = Array.isArray(p.mappingProposals) ? p.mappingProposals : [];
    const overridesForSource = mappingOverrides?.[p.sourceId] || {};
    return {
      sourceId: p.sourceId || null,
      artifactId: p.artifact?.artifactId || p.artifactId || p.sourceId,
      fileName: p.filename || p.fileName || p.sourceId,
      detectedRole: overridesForSource.__role || p.datasetRole || p.detectedRole || 'UNKNOWN',
      rowCount: p.rowCount ?? 0,
      dateConvention: p.dateConventionSuggestion || 'ISO',
      decimalConvention: p.decimalConventionSuggestion || 'AUTO',
      formulaWarningCount: p.formulaWarnings?.length ?? 0,
      raggedRowCount: p.raggedRows?.length ?? 0,
      mappedFieldsCount: proposals.filter((m) => Boolean(overridesForSource[m.sourceColumn] ?? m.canonicalField)).length,
      mappingConfirmed: Boolean(overridesForSource.__confirmed ?? true),
      unmappedHeaders: proposals
        .filter((m) => !(overridesForSource[m.sourceColumn] ?? m.canonicalField))
        .map((m) => m.sourceColumn),
    };
  });

  let score = totalEvents > 0 && totalObjects > 0 ? 100 : 0;
  if (score > 0) {
    score -= Math.min(25, gaps.filter((g) => g.severity === 'HIGH').length * 10);
    score -= Math.min(15, gaps.filter((g) => g.severity === 'MEDIUM').length * 5);
    if (rejectedRowsCount > 0 && totalObjects > 0) {
      score -= Math.min(15, Math.round((rejectedRowsCount / (totalObjects + rejectedRowsCount)) * 30));
    }
    score = Math.max(10, Math.min(100, score));
  }

  const overallStatus =
    totalEvents === 0 || totalObjects === 0
      ? 'INSUFFICIENT_DATA'
      : gaps.some((g) => g.severity === 'CRITICAL')
        ? 'INSUFFICIENT_DATA'
        : gaps.length > 0
          ? 'PARTIAL_WITH_GAPS'
          : 'READY';

  return {
    overallStatus,
    perspectiveId,
    readinessScorePct: score,
    counts: {
      objects: totalObjects,
      events: totalEvents,
      relations: totalRelations,
      artifacts: artifacts.length,
      invoices: invoices.length,
      supplierInvoices: supplierInvoices.length,
      deliveries: deliveries.length,
      goodsReceipts: goodsReceipts.length,
      payments: payments.length,
      rejectedRows: rejectedRowsCount,
      ambiguousCorrelations: ambiguousCorrelationsCount,
      missingEventTimes: missingEventTimeIds.length,
    },
    clockQuality: {
      exactCount,
      dateOnlyCount,
      syntheticCount,
      exactPct: totalEvents ? Number(((exactCount / totalEvents) * 100).toFixed(1)) : 0,
      dateOnlyPct,
      syntheticPct,
    },
    dateSemantics: {
      bankValueDateEventsCount,
      postingDateEventsCount,
      hasPostingDatesOnly: bankValueDateEventsCount === 0 && postingDateEventsCount > 0,
      negativeTransitionCount,
      negativeTransitionExamples,
    },
    mappingStatus,
    gaps,
    disclosures,
  };
}
