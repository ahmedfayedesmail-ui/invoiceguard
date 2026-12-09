// InvoiceGuard Process Intelligence V1 — Object-Centric Process Discovery & Perspective Flattening
// Implements multi-object OC-DFG discovery, M:N convergence/divergence hotspot detection,
// open WIP visibility, and flattening-safe Lead-Object projections with explicit M:N warnings.

import {
  EVENT_TYPE,
  eventHumanLabel,
  OBJECT_TYPE,
  ObjectCentricGraph,
} from '../../domain/canonical-model.js';
import { parseTimeMs } from '../discovery.js';
import {
  addMoneyToBucket,
  computeQuantilesSampleAware,
  PERSPECTIVE_CATALOG,
  serializeMoneyBucket,
} from '../contracts.js';

const TERMINAL_EVENT_BY_TYPE = Object.freeze({
  [OBJECT_TYPE.INVOICE]: EVENT_TYPE.PAYMENT_RECEIVED.code,
  [OBJECT_TYPE.SUPPLIER_INVOICE]: EVENT_TYPE.PAYMENT_RELEASED.code,
  [OBJECT_TYPE.SALES_ORDER]: EVENT_TYPE.PAYMENT_RECEIVED.code,
  [OBJECT_TYPE.PURCHASE_ORDER]: EVENT_TYPE.PAYMENT_RELEASED.code,
  [OBJECT_TYPE.DELIVERY]: EVENT_TYPE.INVOICE_ISSUED.code,
  [OBJECT_TYPE.GOODS_RECEIPT]: EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code,
  [OBJECT_TYPE.PAYMENT]: EVENT_TYPE.PAYMENT_RECEIVED.code,
});

function isTraceCompleted(objType, events) {
  const target = TERMINAL_EVENT_BY_TYPE[objType];
  if (!events.length) return false;
  if (target && events.some((e) => e.eventType === target)) return true;
  if (objType === OBJECT_TYPE.PAYMENT && events.some((e) => e.eventType === EVENT_TYPE.PAYMENT_RELEASED.code)) {
    return true;
  }
  return false;
}

/**
 * Deterministically filters an ObjectCentricGraph across date window, counterparties,
 * currencies, entityIds, or objectTypes without mutating the source graph.
 */
export function filterObjectCentricGraph(graph, filters = {}) {
  if (!graph) {
    return { filteredGraph: null, isFiltered: false, filterSummary: { active: false } };
  }
  const dateFromMs = filters.dateFrom ? parseTimeMs(filters.dateFrom) : null;
  const dateToMs = filters.dateTo ? parseTimeMs(filters.dateTo) : null;
  const counterparties = new Set(
    [...(filters.counterparties || []), ...(filters.counterparty ? [filters.counterparty] : [])]
      .filter(Boolean)
      .map((s) => String(s).trim().toLowerCase())
  );
  const currencies = new Set(
    [...(filters.currencies || []), ...(filters.currency ? [filters.currency] : [])]
      .filter(Boolean)
      .map((s) => String(s).trim().toUpperCase())
  );
  const objectTypes = new Set((filters.objectTypes || []).filter(Boolean));
  const entityIds = new Set(
    [...(filters.entityIds || []), ...(filters.entityId ? [filters.entityId] : [])]
      .filter(Boolean)
      .map((s) => String(s).trim())
  );

  const hasFilters =
    dateFromMs !== null ||
    dateToMs !== null ||
    counterparties.size > 0 ||
    currencies.size > 0 ||
    objectTypes.size > 0 ||
    entityIds.size > 0;

  if (!hasFilters) {
    return {
      filteredGraph: graph,
      isFiltered: false,
      filterSummary: {
        active: false,
        includedObjects: graph.objects.size,
        includedEvents: graph.events.size,
      },
    };
  }

  const fg = new ObjectCentricGraph({ tenantId: graph.tenantId });
  const keptObjectIds = new Set();

  for (const obj of graph.objects.values()) {
    if (objectTypes.size > 0 && !objectTypes.has(obj.objectType)) continue;
    if (entityIds.size > 0 && !entityIds.has(String(obj.entityId || ''))) continue;

    if (currencies.size > 0) {
      const c = obj.money?.currency ? String(obj.money.currency).toUpperCase() : null;
      if (c && !currencies.has(c)) continue;
    }

    if (counterparties.size > 0) {
      const name = String(obj.attributes?.counterpartyName || '').trim().toLowerCase();
      const cid = String(obj.attributes?.counterpartyId || obj.objectId || '').trim().toLowerCase();
      const ext = String(obj.externalRef || '').trim().toLowerCase();
      if (!counterparties.has(name) && !counterparties.has(cid) && !counterparties.has(ext)) {
        continue;
      }
    }

    if (dateFromMs !== null || dateToMs !== null) {
      const evts = graph.getEventsForObject(obj.objectId);
      const anyInWindow = evts.some((e) => {
        const ms = parseTimeMs(e.eventTime);
        if (ms === null) return false;
        if (dateFromMs !== null && ms < dateFromMs) return false;
        if (dateToMs !== null && ms > dateToMs + 86399999) return false;
        return true;
      });
      if (!anyInWindow) continue;
    }

    keptObjectIds.add(obj.objectId);
    fg.upsertObject(obj);
  }

  for (const rel of graph.objectRelations) {
    if (keptObjectIds.has(rel.sourceObjectId) && keptObjectIds.has(rel.targetObjectId)) {
      fg.linkObjects(rel.sourceObjectId, rel.targetObjectId, rel.qualifier, rel.metadata);
    }
  }

  for (const evt of graph.events.values()) {
    const ms = parseTimeMs(evt.eventTime);
    if (dateFromMs !== null && (ms === null || ms < dateFromMs)) continue;
    if (dateToMs !== null && (ms === null || ms > dateToMs + 86399999)) continue;

    const matchingLinks = (evt.objectLinks || []).filter((l) => keptObjectIds.has(l.objectId));
    if (!matchingLinks.length) continue;

    fg.addEvent({
      ...evt,
      objectLinks: matchingLinks,
    });
  }

  fg.ambiguousCorrelations = [...graph.ambiguousCorrelations];
  fg.ingestionWarnings = [...graph.ingestionWarnings];

  return {
    filteredGraph: fg,
    isFiltered: true,
    filterSummary: {
      active: true,
      dateFrom: filters.dateFrom || null,
      dateTo: filters.dateTo || null,
      counterparties: [...counterparties],
      currencies: [...currencies],
      objectTypes: [...objectTypes],
      includedObjects: fg.objects.size,
      includedEvents: fg.events.size,
    },
  };
}

/**
 * Full V1 Object-Centric Process Discovery:
 * Computes multi-object OC-DFG nodes & edges with sample-aware wait quantiles,
 * M:N convergence/divergence hotspots, structural loops & bypasses, and open WIP summary.
 */
export function discoverObjectCentricGraphV1(graph, options = {}) {
  const targetTypes = options.objectTypes ? new Set(options.objectTypes) : null;
  const nodes = new Map();
  const edges = new Map();
  const synchronizations = new Map();

  let maxObservedMs = 0;
  for (const evt of graph.events.values()) {
    const ms = parseTimeMs(evt.eventTime);
    if (ms !== null && ms > maxObservedMs) maxObservedMs = ms;
  }
  const refCutoffMs = parseTimeMs(options.observationCutoffDate) ?? (maxObservedMs > 0 ? maxObservedMs : Date.now());

  const ensureNode = (activityCode, label) => {
    if (!nodes.has(activityCode)) {
      nodes.set(activityCode, {
        activity: activityCode,
        label: label || eventHumanLabel(activityCode),
        phase: EVENT_TYPE[activityCode]?.phase || 'OTHER',
        order: EVENT_TYPE[activityCode]?.order ?? 99,
        eventCount: 0,
        uniqueObjectIds: new Set(),
        objectTypes: new Set(),
        moneyByCurrency: new Map(),
        hasSyntheticTimestamps: false,
        openWipHereCount: 0,
        sampleObjectIds: [],
        sampleEventIds: [],
      });
    }
    return nodes.get(activityCode);
  };

  // Convergence: multi-object synchronization events (M:N join points)
  const convergenceHotspots = [];
  for (const evt of graph.events.values()) {
    const distinctTypes = new Set();
    const linkedObjectIds = [];
    for (const l of evt.objectLinks || []) {
      const obj = graph.objects.get(l.objectId);
      if (obj) {
        distinctTypes.add(obj.objectType);
        linkedObjectIds.push(obj.objectId);
      }
    }
    if (distinctTypes.size >= 2 || linkedObjectIds.length >= 2) {
      const rec = {
        eventId: evt.eventId,
        eventType: evt.eventType,
        eventLabel: evt.eventLabel || eventHumanLabel(evt.eventType),
        eventTime: evt.eventTime,
        objectTypes: [...distinctTypes].sort(),
        linkedObjectCount: linkedObjectIds.length,
        isMultiTypeSync: distinctTypes.size >= 2,
        isMultiInstanceConvergence: linkedObjectIds.length >= 2,
        sampleObjectIds: linkedObjectIds.slice(0, 10),
      };
      synchronizations.set(evt.eventId, rec);
      if (convergenceHotspots.length < 50) convergenceHotspots.push(rec);
    }
  }

  // Divergence: objects splitting into multiple child/linked objects (e.g. SO -> N Deliveries, PO -> N Invoices)
  const divergenceHotspots = [];
  const openWipByType = new Map();

  for (const obj of graph.objects.values()) {
    if (targetTypes && !targetTypes.has(obj.objectType)) continue;
    const rels = graph.getRelatedObjects(obj.objectId);
    const outgoingByQualifier = new Map();
    for (const r of rels) {
      const bucketKey = `${r.direction}::${r.qualifier}::${r.object.objectType}`;
      if (!outgoingByQualifier.has(bucketKey)) outgoingByQualifier.set(bucketKey, []);
      outgoingByQualifier.get(bucketKey).push(r.object.objectId);
    }
    for (const [bKey, childIds] of outgoingByQualifier.entries()) {
      const [, qualifier, linkedType] = bKey.split('::');
      if (
        childIds.length >= 2 &&
        linkedType !== OBJECT_TYPE.CUSTOMER &&
        linkedType !== OBJECT_TYPE.SUPPLIER &&
        linkedType !== OBJECT_TYPE.LEGAL_ENTITY
      ) {
        if (divergenceHotspots.length < 50) {
          divergenceHotspots.push({
            objectId: obj.objectId,
            externalRef: obj.externalRef,
            objectType: obj.objectType,
            qualifier,
            linkedObjectType: linkedType,
            linkedCount: childIds.length,
            sampleLinkedIds: childIds.slice(0, 10),
          });
        }
      }
    }

    const events = graph.getEventsForObject(obj.objectId);
    if (!events.length) continue;

    const seenActivityForObj = new Set();
    const seenEdgeForObj = new Set();
    const objAmount = obj.money?.grossMinor ?? obj.money?.netMinor ?? null;
    const objCurrency = obj.money?.currency ?? null;
    const completed = isTraceCompleted(obj.objectType, events);
    const lastEvt = events[events.length - 1];

    if (!completed) {
      if (!openWipByType.has(obj.objectType)) {
        openWipByType.set(obj.objectType, {
          objectType: obj.objectType,
          count: 0,
          moneyByCurrency: new Map(),
          ageDaysList: [],
          byLastActivity: new Map(),
          sampleObjectIds: [],
        });
      }
      const wb = openWipByType.get(obj.objectType);
      wb.count++;
      addMoneyToBucket(wb.moneyByCurrency, objAmount, objCurrency);
      const firstMs = parseTimeMs(events[0].eventTime);
      if (firstMs !== null && refCutoffMs >= firstMs) {
        wb.ageDaysList.push((refCutoffMs - firstMs) / 86400000);
      }
      wb.byLastActivity.set(lastEvt.eventType, (wb.byLastActivity.get(lastEvt.eventType) ?? 0) + 1);
      if (wb.sampleObjectIds.length < 15) wb.sampleObjectIds.push(obj.objectId);
      ensureNode(lastEvt.eventType, lastEvt.eventLabel).openWipHereCount++;
    }

    for (let i = 0; i < events.length; i++) {
      const curr = events[i];
      const n = ensureNode(curr.eventType, curr.eventLabel);
      n.eventCount++;
      n.objectTypes.add(obj.objectType);
      if (curr.timePrecision === 'SYNTHETIC_MILESTONE') n.hasSyntheticTimestamps = true;
      if (n.sampleEventIds.length < 25 && !n.sampleEventIds.includes(curr.eventId)) {
        n.sampleEventIds.push(curr.eventId);
      }
      if (!seenActivityForObj.has(curr.eventType)) {
        seenActivityForObj.add(curr.eventType);
        n.uniqueObjectIds.add(obj.objectId);
        addMoneyToBucket(n.moneyByCurrency, objAmount, objCurrency);
        if (n.sampleObjectIds.length < 25) n.sampleObjectIds.push(obj.objectId);
      }

      if (i > 0) {
        const prev = events[i - 1];
        const eKey = `${prev.eventType}>>${curr.eventType}>>${obj.objectType}`;
        if (!edges.has(eKey)) {
          edges.set(eKey, {
            edgeKey: eKey,
            from: prev.eventType,
            to: curr.eventType,
            fromLabel: eventHumanLabel(prev.eventType),
            toLabel: eventHumanLabel(curr.eventType),
            objectType: obj.objectType,
            transitionCount: 0,
            uniqueObjectIds: new Set(),
            waitHoursList: [],
            unknownDurationCount: 0,
            negativeDurationCount: 0,
            dateOnlyCoarseCount: 0,
            moneyByCurrency: new Map(),
            isSelfLoop: prev.eventType === curr.eventType,
            sampleObjectIds: [],
          });
        }
        const edge = edges.get(eKey);
        edge.transitionCount++;
        if (!seenEdgeForObj.has(eKey)) {
          seenEdgeForObj.add(eKey);
          edge.uniqueObjectIds.add(obj.objectId);
          addMoneyToBucket(edge.moneyByCurrency, objAmount, objCurrency);
          if (edge.sampleObjectIds.length < 25) edge.sampleObjectIds.push(obj.objectId);
        }

        const t0 = parseTimeMs(prev.eventTime);
        const t1 = parseTimeMs(curr.eventTime);
        if (t0 === null || t1 === null) {
          edge.unknownDurationCount++;
        } else if (t1 < t0) {
          edge.negativeDurationCount++;
        } else {
          const waitH = (t1 - t0) / 3600000;
          edge.waitHoursList.push(waitH);
          if (waitH === 0 && prev.timePrecision === 'DATE_ONLY_UTC' && curr.timePrecision === 'DATE_ONLY_UTC') {
            edge.dateOnlyCoarseCount++;
          }
        }
      }
    }
  }

  const nodeList = [...nodes.values()]
    .map((n) => ({
      activity: n.activity,
      label: n.label,
      phase: n.phase,
      order: n.order,
      eventCount: n.eventCount,
      uniqueObjectCount: n.uniqueObjectIds.size,
      objectTypes: [...n.objectTypes].sort(),
      openWipHereCount: n.openWipHereCount,
      moneyVolume: serializeMoneyBucket(n.moneyByCurrency),
      hasSyntheticTimestamps: n.hasSyntheticTimestamps,
      sampleObjectIds: n.sampleObjectIds,
      sampleEventIds: n.sampleEventIds,
    }))
    .sort((a, b) => a.order - b.order || b.uniqueObjectCount - a.uniqueObjectCount);

  const edgeList = [...edges.values()]
    .map((e) => {
      const wq = computeQuantilesSampleAware(e.waitHoursList);
      const totalWait = e.waitHoursList.reduce((acc, v) => acc + v, 0);
      return {
        edgeKey: e.edgeKey,
        from: e.from,
        to: e.to,
        fromLabel: e.fromLabel,
        toLabel: e.toLabel,
        objectType: e.objectType,
        transitionCount: e.transitionCount,
        uniqueObjectCount: e.uniqueObjectIds.size,
        waitQuantilesHours: wq,
        meanWaitHours: wq.mean ?? 0,
        medianWaitHours: wq.median ?? 0,
        p75WaitHours: wq.p75 ?? 0,
        p90WaitHours: wq.p90 ?? 0,
        p95WaitHours: wq.p95 ?? 0,
        totalWaitHours: Number(totalWait.toFixed(2)),
        unknownDurationCount: e.unknownDurationCount,
        negativeDurationCount: e.negativeDurationCount,
        dateOnlyCoarseCount: e.dateOnlyCoarseCount,
        moneyVolume: serializeMoneyBucket(e.moneyByCurrency),
        isSelfLoop: e.isSelfLoop,
        sampleObjectIds: e.sampleObjectIds,
      };
    })
    .sort((a, b) => b.transitionCount - a.transitionCount);

  // Structural loops, ping-pongs, and control-bypass motifs
  const selfLoops = [];
  const pingPongCycles = [];
  const edgeLookup = new Map();
  for (const e of edgeList) {
    if (e.isSelfLoop) {
      selfLoops.push({
        type: 'SELF_LOOP_REWORK',
        activity: e.from,
        objectType: e.objectType,
        count: e.transitionCount,
        affectedObjects: e.uniqueObjectCount,
        sampleObjectIds: e.sampleObjectIds,
      });
    } else {
      edgeLookup.set(`${e.objectType}::${e.from}>>${e.to}`, e);
    }
  }
  const seenPairs = new Set();
  for (const e of edgeList) {
    if (e.isSelfLoop) continue;
    const rev = edgeLookup.get(`${e.objectType}::${e.to}>>${e.from}`);
    if (rev) {
      const pairKey = [e.from, e.to].sort().join('<>') + `::${e.objectType}`;
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        pingPongCycles.push({
          type: 'TWO_STEP_BACKFLOW_CYCLE',
          objectType: e.objectType,
          activities: [e.from, e.to],
          forwardCount: e.transitionCount,
          backwardCount: rev.transitionCount,
        });
      }
    }
  }
  const bypassMotifs = [];
  for (const e of edgeList) {
    if (e.from === EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code && e.to === EVENT_TYPE.PAYMENT_RELEASED.code) {
      bypassMotifs.push({
        type: 'AP_APPROVAL_BYPASS_DIRECT_PAYMENT',
        edgeKey: e.edgeKey,
        objectType: e.objectType,
        count: e.transitionCount,
        sampleObjectIds: e.sampleObjectIds,
      });
    }
    if (e.from === EVENT_TYPE.SALES_ORDER_CREATED.code && e.to === EVENT_TYPE.INVOICE_ISSUED.code) {
      bypassMotifs.push({
        type: 'O2C_BILLED_WITHOUT_INTERMEDIATE_DELIVERY',
        edgeKey: e.edgeKey,
        objectType: e.objectType,
        count: e.transitionCount,
        sampleObjectIds: e.sampleObjectIds,
      });
    }
  }

  const openWipSummary = [...openWipByType.values()].map((wb) => ({
    objectType: wb.objectType,
    openCount: wb.count,
    moneyVolume: serializeMoneyBucket(wb.moneyByCurrency),
    ageQuantilesDays: computeQuantilesSampleAware(wb.ageDaysList),
    byLastActivity: [...wb.byLastActivity.entries()]
      .map(([activity, count]) => ({ activity, label: eventHumanLabel(activity), count }))
      .sort((a, b) => b.count - a.count),
    sampleObjectIds: wb.sampleObjectIds,
  }));

  return {
    nodeCount: nodeList.length,
    edgeCount: edgeList.length,
    nodes: nodeList,
    edges: edgeList,
    synchronizationEvents: [...synchronizations.values()],
    convergenceDivergence: {
      convergenceCount: convergenceHotspots.length,
      divergenceCount: divergenceHotspots.length,
      convergenceHotspots: convergenceHotspots.slice(0, 25),
      divergenceHotspots: divergenceHotspots.slice(0, 25),
    },
    motifs: { selfLoops, pingPongCycles, bypassMotifs },
    openWipSummary,
  };
}

function buildTraceRecord(graph, obj, leadObjectType, events, rels, manyToManyWarnings) {
  const relCountsByType = {};
  const linkedObjectIds = [];
  for (const r of rels) {
    const t = r.object.objectType;
    relCountsByType[t] = (relCountsByType[t] ?? 0) + 1;
    linkedObjectIds.push(r.object.objectId);
  }
  const cardinalityFlags = [];
  for (const [t, cnt] of Object.entries(relCountsByType)) {
    if (cnt > 1 && t !== OBJECT_TYPE.CUSTOMER && t !== OBJECT_TYPE.SUPPLIER && t !== OBJECT_TYPE.LEGAL_ENTITY) {
      cardinalityFlags.push(`${cnt}x ${t}`);
    }
  }
  const isManyToMany = cardinalityFlags.length > 0;
  if (isManyToMany) {
    manyToManyWarnings.push({
      objectId: obj.objectId,
      externalRef: obj.externalRef,
      leadObjectType,
      summary: `${obj.externalRef} participates in M:N multi-object relations: ${cardinalityFlags.join(', ')}`,
    });
  }

  const activitySequence = events.map((e) => e.eventType);
  const firstMs = events.length ? parseTimeMs(events[0].eventTime) : null;
  const lastMs = events.length ? parseTimeMs(events[events.length - 1].eventTime) : null;
  let durationHours = null;
  let hasUnknownDuration = false;
  let hasNegativeDuration = false;
  if (events.length === 0) {
    hasUnknownDuration = true;
  } else if (firstMs === null || lastMs === null) {
    hasUnknownDuration = true;
  } else if (lastMs < firstMs) {
    hasNegativeDuration = true;
  } else {
    durationHours = Number(((lastMs - firstMs) / 3600000).toFixed(2));
  }

  let reworkTouches = 0;
  for (let i = 1; i < events.length; i++) {
    const tPrev = parseTimeMs(events[i - 1].eventTime);
    const tCurr = parseTimeMs(events[i].eventTime);
    if (tPrev !== null && tCurr !== null && tCurr < tPrev) hasNegativeDuration = true;
    if (tPrev === null || tCurr === null) hasUnknownDuration = true;
    if (
      events[i].eventType === EVENT_TYPE.INVOICE_BLOCKED.code ||
      events[i].eventType === EVENT_TYPE.INVOICE_REWORK_EDITED.code ||
      events[i].eventType === EVENT_TYPE.PAYMENT_REVERSED.code ||
      events[i].eventType === EVENT_TYPE.DISPUTE_OPENED.code ||
      events[i].eventType === events[i - 1].eventType
    ) {
      reworkTouches++;
    }
  }

  const completed = isTraceCompleted(obj.objectType, events);
  let isOverdueOrLate = false;
  const dueMs = parseTimeMs(obj.attributes?.dueDate);
  const paidEvt = [...events].reverse().find(
    (e) => e.eventType === EVENT_TYPE.PAYMENT_RECEIVED.code || e.eventType === EVENT_TYPE.PAYMENT_RELEASED.code
  );
  if (dueMs !== null && paidEvt) {
    const paidMs = parseTimeMs(paidEvt.eventTime);
    if (paidMs !== null && paidMs > dueMs) isOverdueOrLate = true;
  } else if (dueMs !== null && !completed) {
    isOverdueOrLate = true;
  }

  const precisionCounts = { exact: 0, dateOnly: 0, synthetic: 0 };
  const artifactSet = new Set();
  for (const e of events) {
    if (e.timePrecision === 'EXACT_TIMESTAMP') precisionCounts.exact++;
    else if (e.timePrecision === 'DATE_ONLY_UTC') precisionCounts.dateOnly++;
    else if (e.timePrecision === 'SYNTHETIC_MILESTONE') precisionCounts.synthetic++;
    if (e.lineage?.artifactId) artifactSet.add(e.lineage.artifactId);
  }
  for (const l of obj.lineages || []) {
    if (l?.artifactId) artifactSet.add(l.artifactId);
  }

  return {
    objectId: obj.objectId,
    externalRef: obj.externalRef,
    objectType: obj.objectType,
    counterpartyId: obj.attributes?.counterpartyId || null,
    counterpartyName: obj.attributes?.counterpartyName || null,
    channel: obj.attributes?.channel || null,
    approverId: obj.attributes?.approverId || null,
    paymentTermsDays: obj.attributes?.paymentTermsDays ?? null,
    hasPurchaseOrder: relCountsByType[OBJECT_TYPE.PURCHASE_ORDER] > 0 || Boolean(obj.attributes?.orderRef),
    isManyToMany,
    isCompleted: completed,
    isOverdueOrLate,
    lastActivity: events.length ? events[events.length - 1].eventType : null,
    firstEventTime: events.length ? events[0].eventTime : null,
    lastEventTime: events.length ? events[events.length - 1].eventTime : null,
    money: obj.money
      ? {
          currency: obj.money.currency || null,
          grossMinor: obj.money.grossMinor !== undefined && obj.money.grossMinor !== null ? String(obj.money.grossMinor) : null,
          netMinor: obj.money.netMinor !== undefined && obj.money.netMinor !== null ? String(obj.money.netMinor) : null,
          taxMinor: obj.money.taxMinor !== undefined && obj.money.taxMinor !== null ? String(obj.money.taxMinor) : null,
        }
      : null,
    currency: obj.money?.currency || null,
    amountMinor: (obj.money?.grossMinor ?? obj.money?.netMinor ?? null)?.toString() ?? null,
    events: events.map((e) => ({
      ...e,
      amountMinor: e.amountMinor !== undefined && e.amountMinor !== null ? String(e.amountMinor) : null,
    })),
    activitySequence,
    variantSignature: activitySequence.join(' -> '),
    durationHours,
    hasUnknownDuration,
    hasNegativeDuration,
    reworkTouches,
    timePrecisionSummary: precisionCounts,
    linkedObjectIds,
    sourceArtifactRefs: [...artifactSet],
  };
}

/**
 * Perspective-aware projection onto a chosen lead object (or composite COUNTERPARTY portfolio)
 * with explicit M:N cardinality flattening disclosure.
 */
export function projectLeadObjectPerspectiveV1(graph, perspectiveIdOrType = 'O2C_INVOICE') {
  const catalogEntry =
    PERSPECTIVE_CATALOG[perspectiveIdOrType] ||
    Object.values(PERSPECTIVE_CATALOG).find((p) => p.leadObjectType === perspectiveIdOrType) || {
      perspectiveId: String(perspectiveIdOrType),
      leadObjectType: String(perspectiveIdOrType),
      domain: 'CUSTOM',
      label: `Custom Perspective (${perspectiveIdOrType})`,
      flatteningNote: 'Flattened single-object projection; multi-object relations are disclosed explicitly.',
    };

  const leadObjectType = catalogEntry.leadObjectType;
  const traces = [];
  const manyToManyWarnings = [];

  if (leadObjectType === 'COUNTERPARTY') {
    const parties = [
      ...graph.getObjectsByType(OBJECT_TYPE.CUSTOMER),
      ...graph.getObjectsByType(OBJECT_TYPE.SUPPLIER),
    ];
    for (const p of parties) {
      const rels = graph.getRelatedObjects(p.objectId);
      const evtMap = new Map();
      for (const e of graph.getEventsForObject(p.objectId)) evtMap.set(e.eventId, e);
      for (const r of rels) {
        for (const e of graph.getEventsForObject(r.object.objectId)) evtMap.set(e.eventId, e);
      }
      const events = [...evtMap.values()].sort((a, b) =>
        a.eventTime !== b.eventTime ? (a.eventTime < b.eventTime ? -1 : 1) : a.eventId.localeCompare(b.eventId)
      );
      traces.push(buildTraceRecord(graph, p, 'COUNTERPARTY', events, rels, manyToManyWarnings));
    }
  } else {
    const objs = graph.getObjectsByType(leadObjectType);
    for (const obj of objs) {
      const events = graph.getEventsForObject(obj.objectId);
      const rels = graph.getRelatedObjects(obj.objectId);
      traces.push(buildTraceRecord(graph, obj, leadObjectType, events, rels, manyToManyWarnings));
    }
  }

  const m2mCount = manyToManyWarnings.length;
  const flatteningRiskLevel = m2mCount === 0 ? 'NONE' : m2mCount <= 3 ? 'MODERATE' : 'HIGH';

  return {
    perspectiveId: catalogEntry.perspectiveId,
    perspectiveLabel: catalogEntry.label,
    domain: catalogEntry.domain,
    leadObjectType,
    totalTraces: traces.length,
    traces,
    flatteningDisclosure: {
      riskLevel: flatteningRiskLevel,
      affectedM2MObjectsCount: m2mCount,
      flatteningNote: catalogEntry.flatteningNote,
      manyToManyWarnings: manyToManyWarnings.slice(0, 50),
    },
  };
}
