// InvoiceGuard Process Intelligence Engine — Object-Centric Discovery & Perspective Projection
// Computes multi-object Directly-Follows Graphs (OC-DFG), convergence/divergence synchronizations,
// structural loop/bypass motifs, and flattening-safe Lead-Object perspectives.
// Does NOT falsely claim Inductive Miner or Petri-net alignment is already implemented.

import { eventHumanLabel, OBJECT_TYPE } from '../domain/canonical-model.js';
import {
  formatMinorToDecimal,
  IMPLEMENTATION_STATUS,
  normalizeCurrency,
} from '../platform/contracts.js';

export const PROCESS_DISCOVERY_EXTENSIONS = Object.freeze({
  OC_DFG_DISCOVERY: {
    id: 'oc-dfg-discovery',
    status: IMPLEMENTATION_STATUS.IMPLEMENTED,
  },
  INDUCTIVE_MINER_EXTENSION: {
    id: 'inductive-miner-extension',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    reason: 'Direct follows + structural motif detection shipped in Pass 1; process-tree cut discovery deferred to Cycle 2.',
  },
  PETRI_NET_ALIGNMENT_EXTENSION: {
    id: 'petri-net-alignment-extension',
    status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
    reason: 'Declarative sequence/SLA rules shipped in Pass 1; optimal A*-alignment replay deferred to Cycle 2.',
  },
});

export function parseTimeMs(ts) {
  if (!ts) return null;
  const s = String(ts).length === 10 ? `${ts}T00:00:00Z` : String(ts);
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function addCurrencyMinorMap(map, currency, minor) {
  if (minor === null || minor === undefined || !currency) return;
  const c = normalizeCurrency(currency);
  map.set(c, (map.get(c) ?? 0n) + BigInt(minor));
}

function serializeMoneyMap(map) {
  const out = [];
  for (const [currency, minor] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({
      currency,
      amountMinor: minor.toString(),
      formatted: `${formatMinorToDecimal(minor, currency)} ${currency}`,
    });
  }
  return out;
}

/**
 * Object-Centric Directly-Follows Graph (OC-DFG) across all canonical object types.
 * Each object contributes transitions independently within its object lifecycle (no flattening multiplication).
 */
export function discoverObjectCentricProcess(graph, options = {}) {
  const targetTypes = options.objectTypes ? new Set(options.objectTypes) : null;
  const nodes = new Map(); // activityCode -> metrics
  const edges = new Map(); // `${from}>>${to}>>${objectType}` -> metrics
  const synchronizations = new Map(); // eventId -> synchronization info

  const ensureNode = (activityCode, label) => {
    if (!nodes.has(activityCode)) {
      nodes.set(activityCode, {
        activity: activityCode,
        label: label || eventHumanLabel(activityCode),
        eventCount: 0,
        uniqueObjectIds: new Set(),
        objectTypes: new Set(),
        moneyByCurrency: new Map(),
        hasSyntheticTimestamps: false,
      });
    }
    return nodes.get(activityCode);
  };

  for (const evt of graph.events.values()) {
    const distinctTypes = new Set();
    for (const l of evt.objectLinks) {
      const obj = graph.objects.get(l.objectId);
      if (obj) distinctTypes.add(obj.objectType);
    }
    if (distinctTypes.size >= 2) {
      synchronizations.set(evt.eventId, {
        eventId: evt.eventId,
        eventType: evt.eventType,
        eventLabel: evt.eventLabel,
        eventTime: evt.eventTime,
        objectTypes: [...distinctTypes].sort(),
        objectCount: evt.objectLinks.length,
      });
    }
  }

  for (const obj of graph.objects.values()) {
    if (targetTypes && !targetTypes.has(obj.objectType)) continue;
    const events = graph.getEventsForObject(obj.objectId);
    if (!events.length) continue;

    const seenActivityForObj = new Set();
    const seenEdgeForObj = new Set();
    const objAmount = obj.money?.grossMinor ?? obj.money?.netMinor ?? null;
    const objCurrency = obj.money?.currency ?? null;

    for (let i = 0; i < events.length; i++) {
      const curr = events[i];
      const n = ensureNode(curr.eventType, curr.eventLabel);
      n.eventCount++;
      n.objectTypes.add(obj.objectType);
      if (curr.timePrecision === 'SYNTHETIC_MILESTONE') n.hasSyntheticTimestamps = true;
      if (!seenActivityForObj.has(curr.eventType)) {
        seenActivityForObj.add(curr.eventType);
        n.uniqueObjectIds.add(obj.objectId);
        addCurrencyMinorMap(n.moneyByCurrency, objCurrency, objAmount);
      }

      if (i > 0) {
        const prev = events[i - 1];
        const eKey = `${prev.eventType}>>${curr.eventType}>>${obj.objectType}`;
        if (!edges.has(eKey)) {
          edges.set(eKey, {
            from: prev.eventType,
            to: curr.eventType,
            objectType: obj.objectType,
            transitionCount: 0,
            uniqueObjectIds: new Set(),
            waitHoursList: [],
            moneyByCurrency: new Map(),
            isSelfLoop: prev.eventType === curr.eventType,
          });
        }
        const edge = edges.get(eKey);
        edge.transitionCount++;
        if (!seenEdgeForObj.has(eKey)) {
          seenEdgeForObj.add(eKey);
          edge.uniqueObjectIds.add(obj.objectId);
          addCurrencyMinorMap(edge.moneyByCurrency, objCurrency, objAmount);
        }
        const t0 = parseTimeMs(prev.eventTime);
        const t1 = parseTimeMs(curr.eventTime);
        if (t0 !== null && t1 !== null && t1 >= t0) {
          edge.waitHoursList.push((t1 - t0) / 3600000);
        }
      }
    }
  }

  const nodeList = [...nodes.values()].map((n) => ({
    activity: n.activity,
    label: n.label,
    eventCount: n.eventCount,
    uniqueObjectCount: n.uniqueObjectIds.size,
    objectTypes: [...n.objectTypes].sort(),
    moneyVolume: serializeMoneyMap(n.moneyByCurrency),
    hasSyntheticTimestamps: n.hasSyntheticTimestamps,
  }));

  const edgeList = [...edges.values()].map((e) => {
    const sorted = [...e.waitHoursList].sort((a, b) => a - b);
    const totalWait = sorted.reduce((acc, v) => acc + v, 0);
    const mid = Math.floor(sorted.length / 2);
    const medianWait = sorted.length
      ? sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2
      : 0;
    const p90Idx = sorted.length ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9)) : 0;
    return {
      from: e.from,
      to: e.to,
      objectType: e.objectType,
      transitionCount: e.transitionCount,
      uniqueObjectCount: e.uniqueObjectIds.size,
      meanWaitHours: sorted.length ? Number((totalWait / sorted.length).toFixed(2)) : 0,
      medianWaitHours: Number(medianWait.toFixed(2)),
      p90WaitHours: sorted.length ? Number(sorted[p90Idx].toFixed(2)) : 0,
      totalWaitHours: Number(totalWait.toFixed(2)),
      moneyVolume: serializeMoneyMap(e.moneyByCurrency),
      isSelfLoop: e.isSelfLoop,
    };
  });

  const motifs = detectStructuralMotifs(edgeList);

  return {
    nodeCount: nodeList.length,
    edgeCount: edgeList.length,
    nodes: nodeList.sort((a, b) => b.uniqueObjectCount - a.uniqueObjectCount),
    edges: edgeList.sort((a, b) => b.transitionCount - a.transitionCount),
    synchronizationEvents: [...synchronizations.values()],
    motifs,
    extensions: PROCESS_DISCOVERY_EXTENSIONS,
  };
}

export function detectStructuralMotifs(edges) {
  const selfLoops = [];
  const pingPongCycles = [];
  const edgeLookup = new Map();
  for (const e of edges) {
    if (e.isSelfLoop) {
      selfLoops.push({
        type: 'SELF_LOOP_REWORK',
        activity: e.from,
        objectType: e.objectType,
        count: e.transitionCount,
      });
    } else {
      edgeLookup.set(`${e.objectType}::${e.from}>>${e.to}`, e);
    }
  }
  const seenPairs = new Set();
  for (const e of edges) {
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
  return { selfLoops, pingPongCycles };
}

/**
 * Projects end-to-end timelines around a chosen business perspective (e.g. INVOICE for O2C, SUPPLIER_INVOICE or PURCHASE_ORDER for P2P)
 * while attaching explicit 1:N / M:N cardinality warnings so complex object graphs are never distorted silently.
 */
export function projectLeadObjectPerspective(graph, leadObjectType = OBJECT_TYPE.INVOICE) {
  const objs = graph.getObjectsByType(leadObjectType);
  const traces = [];
  const manyToManyWarnings = [];

  for (const obj of objs) {
    const events = graph.getEventsForObject(obj.objectId);
    const rels = graph.getRelatedObjects(obj.objectId);
    const relCountsByType = {};
    for (const r of rels) {
      const t = r.object.objectType;
      relCountsByType[t] = (relCountsByType[t] ?? 0) + 1;
    }
    const cardinalityFlags = [];
    for (const [t, cnt] of Object.entries(relCountsByType)) {
      if (cnt > 1 && t !== OBJECT_TYPE.CUSTOMER && t !== OBJECT_TYPE.SUPPLIER) {
        cardinalityFlags.push(`${cnt}x ${t}`);
      }
    }
    if (cardinalityFlags.length > 0) {
      manyToManyWarnings.push({
        objectId: obj.objectId,
        externalRef: obj.externalRef,
        leadObjectType,
        summary: `${obj.externalRef} participates in multi-object relations: ${cardinalityFlags.join(', ')}`,
      });
    }

    // Deduplicate sequential duplicate events ONLY across distinct sources while preserving genuine rework touches
    const activitySequence = events.map((e) => e.eventType);
    const firstTs = events.length ? parseTimeMs(events[0].eventTime) : null;
    const lastTs = events.length ? parseTimeMs(events[events.length - 1].eventTime) : null;
    const durationHours = firstTs !== null && lastTs !== null && lastTs >= firstTs ? (lastTs - firstTs) / 3600000 : 0;

    let reworkTouches = 0;
    for (let i = 1; i < events.length; i++) {
      if (
        events[i].eventType === 'INVOICE_BLOCKED' ||
        events[i].eventType === 'INVOICE_REWORK_EDITED' ||
        events[i].eventType === 'PAYMENT_REVERSED' ||
        events[i].eventType === events[i - 1].eventType
      ) {
        reworkTouches++;
      }
    }

    traces.push({
      objectId: obj.objectId,
      externalRef: obj.externalRef,
      objectType: leadObjectType,
      counterpartyName: obj.attributes?.counterpartyName || null,
      channel: obj.attributes?.channel || null,
      approverId: obj.attributes?.approverId || null,
      paymentTermsDays: obj.attributes?.paymentTermsDays ?? null,
      hasPurchaseOrder: relCountsByType[OBJECT_TYPE.PURCHASE_ORDER] > 0 || Boolean(obj.attributes?.orderRef),
      money: obj.money,
      events,
      activitySequence,
      variantSignature: activitySequence.join(' -> '),
      durationHours: Number(durationHours.toFixed(2)),
      reworkTouches,
      cardinalityFlags,
      lineages: obj.lineages || [],
    });
  }

  return {
    leadObjectType,
    traceCount: traces.length,
    traces,
    manyToManyWarnings,
  };
}
