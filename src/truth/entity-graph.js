// src/truth/entity-graph.js
// Referential intelligence: discovers entity relationships from canonical records,
// assigns confidence, and reports conflicts and orphans.
// Every inferred relationship carries its evidence. Uncertain matches never become confirmed facts.
 
import { createHash } from 'node:crypto';
 
export class GraphError extends Error {
  constructor(code, message) { super(message); this.name = 'GraphError'; this.code = code; }
}
 
const RELATIONSHIP_TYPES = Object.freeze([
  'EXACT_ID_MATCH', 'REFERENCE_MATCH', 'COUNTERPARTY_MATCH', 'APPLIES_TO_MATCH', 'PROBABLE'
]);
 
function hashOf(parts) {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex').slice(0, 20);
}
 
function normalise(value) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/[\s\-_.\/]+/g, '');
}
 
/** Build a full entity graph from canonical documents. */
export function buildEntityGraph(canonical) {
  const docs = canonical.documents ?? [];
  const edges = [];
  const entities = new Map(); // normalisedId -> { id, type, keys: Set, documents: Set }
  const issues = [];
 
  // Index every document by each normalised reference it carries.
  const byRef = new Map();
  for (const doc of docs) {
    for (const ref of [doc.id, ...doc.references]) {
      const key = normalise(ref);
      if (!key) continue;
      if (!byRef.has(key)) byRef.set(key, []);
      byRef.get(key).push(doc);
    }
  }
 
  // Entity consolidation: documents that share a normalised reference are candidates for the same entity.
  for (const doc of docs) {
    const entityKey = normalise(doc.id);
    if (!entities.has(entityKey)) {
      entities.set(entityKey, { id: doc.id, type: doc.type, normalisedId: entityKey, keys: new Set([entityKey]), documentKeys: new Set() });
    }
    entities.get(entityKey).documentKeys.add(doc.key);
    for (const ref of doc.references) {
      const rk = normalise(ref);
      if (!rk || rk === entityKey) continue;
      entities.get(entityKey).keys.add(rk);
    }
  }
 
  // Relationship discovery.
  const seen = new Set();
 
  const addEdge = (fromDoc, toDoc, type, confidence, basis, evidenceNote) => {
    const edgeId = hashOf([fromDoc.key, toDoc.key, type]);
    if (seen.has(edgeId)) return;
    seen.add(edgeId);
    edges.push(Object.freeze({
      edgeId, type, confidence, basis,
      from: { key: fromDoc.key, type: fromDoc.type, id: fromDoc.id },
      to: { key: toDoc.key, type: toDoc.type, id: toDoc.id },
      evidence: evidenceNote
    }));
  };
 
  for (const doc of docs) {
    // 1. Exact id match across documents (e.g. a payment referencing an invoice id).
    for (const ref of doc.references) {
      const rk = normalise(ref);
      const targets = byRef.get(rk) ?? [];
      for (const target of targets) {
        if (target.key === doc.key) continue;
        addEdge(doc, target, 'REFERENCE_MATCH', 0.95, 'observed', 'Reference "' + ref + '" in ' + doc.key + ' matches id/reference of ' + target.key + '.');
      }
    }
 
    // 2. applies-to link (credit notes and corrections point to their original).
    if (doc.appliesTo) {
      const ak = normalise(doc.appliesTo);
      const targets = byRef.get(ak) ?? [];
      for (const target of targets) {
        if (target.key === doc.key) continue;
        addEdge(doc, target, 'APPLIES_TO_MATCH', 0.98, 'observed', doc.key + ' explicitly applies to ' + target.key + '.');
      }
    }
 
    // 3. Counterparty match (same counterparty across invoice and payment is a probable link, not a proof).
    if (doc.counterpartyId) {
      const ck = normalise(doc.counterpartyId);
      for (const other of docs) {
        if (other.key === doc.key || !other.counterpartyId) continue;
        if (normalise(other.counterpartyId) === ck && doc.type !== other.type) {
          addEdge(doc, other, 'COUNTERPARTY_MATCH', 0.5, 'estimated',
            'Both ' + doc.key + ' and ' + other.key + ' involve counterparty "' + doc.counterpartyId + '". This is a candidate relationship only.');
        }
      }
    }
  }
 
  // Orphans: documents with references that resolve to nothing.
  const orphans = [];
  for (const doc of docs) {
    for (const ref of doc.references) {
      const rk = normalise(ref);
      const targets = (byRef.get(rk) ?? []).filter((d) => d.key !== doc.key);
      if (!targets.length && rk) {
        orphans.push({ documentKey: doc.key, unresolvedReference: ref, normalised: rk });
      }
    }
  }
 
  // Conflicts: two documents of the same type sharing an exact id.
  const conflicts = [];
  for (const [key, group] of byRef) {
    const byType = {};
    for (const doc of group) {
      byType[doc.type] = byType[doc.type] ?? [];
      byType[doc.type].push(doc.key);
    }
    for (const [type, keys] of Object.entries(byType)) {
      if (keys.length > 1) {
        conflicts.push({ normalisedKey: key, type, documentKeys: keys });
        issues.push({ code: 'CONFLICTING_RECORDS', severity: 'warning', message: keys.length + ' ' + type + ' records share the identifier "' + key + '".' , ids: keys });
      }
    }
  }
 
  return Object.freeze({
    schema: 'invoiceguard.entity-graph.v1',
    entityCount: entities.size,
    edgeCount: edges.length,
    orphanCount: orphans.length,
    conflictCount: conflicts.length,
    entities: [...entities.values()].map((e) => Object.freeze({ ...e, keys: [...e.keys], documentKeys: [...e.documentKeys] })),
    edges,
    orphans,
    conflicts,
    issues,
    statement: 'Relationships with confidence below 0.9 are probable candidates, not confirmed facts. Counterparty matches are estimates only.'
  });
}
 
/** All edges connected to a document key, respecting confidence threshold. */
export function edgesFor(graph, documentKey, minConfidence = 0.0) {
  return graph.edges.filter((e) => (e.from.key === documentKey || e.to.key === documentKey) && e.confidence >= minConfidence);
}
