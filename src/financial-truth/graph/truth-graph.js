// InvoiceGuard Financial Truth Graph — Property Graph w/ Source Provenance, Ambiguity Quarantine & Economic Transactions
// Preserves full row/field lineage, resolution method, confidence, and BigInt minor-unit precision.

import { assertTenantIsolation, normalizeCurrency } from '../../platform/contracts.js';
import { createRecordLineage } from '../../evidence/provenance.js';
import { AMBIGUITY_STATE, RESOLUTION_METHOD, TRUTH_NODE_TYPE } from '../contracts.js';

export class FinancialTruthGraph {
  constructor({
    tenantId,
    legalEntityId = null,
    clientWorkspaceId = null,
    mappingVersion = 'UNCONFIRMED',
    mappingConfirmed = false,
  }) {
    if (!tenantId || !String(tenantId).trim()) {
      const err = new Error('ERR_TENANT_ID_REQUIRED_FOR_TRUTH_GRAPH');
      err.code = 'ERR_TENANT_ID_REQUIRED_FOR_TRUTH_GRAPH';
      throw err;
    }
    this.tenantId = String(tenantId).trim();
    this.legalEntityId = legalEntityId ? String(legalEntityId).trim() : null;
    this.clientWorkspaceId = clientWorkspaceId ? String(clientWorkspaceId).trim() : null;
    this.mappingVersion = String(mappingVersion);
    this.mappingConfirmed = Boolean(mappingConfirmed);

    this.nodes = new Map(); // nodeId -> node
    this.edges = new Map(); // edgeId -> edge
    this.outEdges = new Map(); // nodeId -> Set<edgeId>
    this.inEdges = new Map(); // nodeId -> Set<edgeId>
    this.edgeDedupe = new Set(); // `${sourceNodeId}::${edgeType}::${targetNodeId}::${subKey}`

    this.sourceArtifacts = new Map(); // sourceId -> SourceArtifact
    this.rejectedRecords = [];
    this.ambiguousMatches = [];
    this.economicTransactions = new Map(); // txId -> cluster summary
    this.nodeToTxId = new Map(); // nodeId -> txId
    this.coverageMatrix = null;
  }

  assertScopeMatch(recordTenantId, recordEntityId = null, label = 'truth_record') {
    assertTenantIsolation(this.tenantId, recordTenantId || this.tenantId, label);
    if (this.legalEntityId && recordEntityId && String(recordEntityId) !== this.legalEntityId) {
      const err = new Error(
        `ERR_LEGAL_ENTITY_ISOLATION_VIOLATION: "${label}" entity "${recordEntityId}" does not match "${this.legalEntityId}"`
      );
      err.code = 'ERR_LEGAL_ENTITY_ISOLATION_VIOLATION';
      throw err;
    }
  }

  registerArtifact(artifact) {
    if (!artifact?.sourceId) return;
    assertTenantIsolation(this.tenantId, artifact.tenantId, `artifact:${artifact.sourceId}`);
    this.sourceArtifacts.set(artifact.sourceId, artifact);
  }

  addNode({
    nodeId,
    nodeType,
    externalRef = null,
    attributes = {},
    money = null,
    quantities = null,
    provenance = null,
  }) {
    const cleanId = String(nodeId || '').trim();
    if (!cleanId) throw new Error('ERR_MISSING_TRUTH_NODE_ID');
    if (!Object.values(TRUTH_NODE_TYPE).includes(nodeType)) {
      throw new Error(`ERR_UNKNOWN_TRUTH_NODE_TYPE("${nodeType}")`);
    }

    const normalizedMoney =
      money && money.currency
        ? {
            currency: normalizeCurrency(money.currency),
            grossMinor: money.grossMinor !== undefined && money.grossMinor !== null ? BigInt(money.grossMinor) : null,
            netMinor: money.netMinor !== undefined && money.netMinor !== null ? BigInt(money.netMinor) : null,
            taxMinor: money.taxMinor !== undefined && money.taxMinor !== null ? BigInt(money.taxMinor) : null,
            unitPriceMinor: money.unitPriceMinor !== undefined && money.unitPriceMinor !== null ? BigInt(money.unitPriceMinor) : null,
            openMinor: money.openMinor !== undefined && money.openMinor !== null ? BigInt(money.openMinor) : null,
          }
        : null;

    const lineage = provenance
      ? createRecordLineage({
          sourceId: provenance.sourceFileId,
          sourceSha256: provenance.sourceSha256,
          rowNumber: provenance.rowNumber,
          rawKey: provenance.rawKey || externalRef || cleanId,
          fieldMappings: provenance.fieldMappings || {},
          transformations: provenance.transformations || [],
          warnings: provenance.warnings || [],
        })
      : null;

    const provRecord = provenance
      ? {
          sourceFileId: provenance.sourceFileId,
          sourceFilename: provenance.sourceFilename || provenance.sourceFileId,
          sourceSha256: provenance.sourceSha256 || '',
          rowNumber: provenance.rowNumber ?? null,
          fieldReferences: provenance.fieldReferences || {},
          importedAt: provenance.importedAt || new Date().toISOString(),
          mappingVersion: provenance.mappingVersion || this.mappingVersion,
          mappingConfirmed: Boolean(provenance.mappingConfirmed ?? this.mappingConfirmed),
          lineage,
        }
      : null;

    const existing = this.nodes.get(cleanId);
    if (existing) {
      const mergedMoney = normalizedMoney
        ? {
            currency: normalizedMoney.currency || existing.money?.currency,
            grossMinor: normalizedMoney.grossMinor ?? existing.money?.grossMinor ?? null,
            netMinor: normalizedMoney.netMinor ?? existing.money?.netMinor ?? null,
            taxMinor: normalizedMoney.taxMinor ?? existing.money?.taxMinor ?? null,
            unitPriceMinor: normalizedMoney.unitPriceMinor ?? existing.money?.unitPriceMinor ?? null,
            openMinor: normalizedMoney.openMinor ?? existing.money?.openMinor ?? null,
          }
        : existing.money;
      const merged = {
        ...existing,
        externalRef: externalRef || existing.externalRef,
        attributes: { ...existing.attributes, ...attributes },
        money: mergedMoney,
        quantities: quantities ? { ...(existing.quantities || {}), ...quantities } : existing.quantities,
        provenanceRecords: provRecord ? [...existing.provenanceRecords, provRecord] : existing.provenanceRecords,
        lineages: lineage ? [...existing.lineages, lineage] : existing.lineages,
      };
      this.nodes.set(cleanId, merged);
      return merged;
    }

    const node = {
      nodeId: cleanId,
      nodeType,
      tenantId: this.tenantId,
      legalEntityId: this.legalEntityId,
      externalRef: externalRef || cleanId,
      attributes: { ...attributes },
      money: normalizedMoney,
      quantities: quantities ? { ...quantities } : null,
      provenanceRecords: provRecord ? [provRecord] : [],
      lineages: lineage ? [lineage] : [],
    };
    this.nodes.set(cleanId, node);
    if (!this.outEdges.has(cleanId)) this.outEdges.set(cleanId, new Set());
    if (!this.inEdges.has(cleanId)) this.inEdges.set(cleanId, new Set());
    return node;
  }

  getNode(nodeId) {
    return this.nodes.get(String(nodeId)) || null;
  }

  getNodesByType(nodeType) {
    const out = [];
    for (const n of this.nodes.values()) {
      if (n.nodeType === nodeType) out.push(n);
    }
    return out;
  }

  addEdge({
    edgeType,
    sourceNodeId,
    targetNodeId,
    resolutionMethod = RESOLUTION_METHOD.EXACT_PRIMARY_KEY,
    confidence = 'HIGH_DETERMINISTIC',
    ambiguityState = AMBIGUITY_STATE.RESOLVED_DETERMINISTIC,
    matchingEvidence = '',
    money = null,
    metadata = {},
    subKey = '',
  }) {
    const src = String(sourceNodeId || '');
    const tgt = String(targetNodeId || '');
    if (!this.nodes.has(src) || !this.nodes.has(tgt)) return null;
    const dedupeKey = `${src}::${edgeType}::${tgt}::${subKey}`;
    if (this.edgeDedupe.has(dedupeKey)) return null;
    this.edgeDedupe.add(dedupeKey);

    const edgeId = `EDGE-${this.edges.size + 1}`;
    const edge = {
      edgeId,
      edgeType,
      sourceNodeId: src,
      targetNodeId: tgt,
      resolutionMethod,
      confidence,
      ambiguityState,
      matchingEvidence: String(matchingEvidence || ''),
      money:
        money && money.currency && money.amountMinor !== undefined && money.amountMinor !== null
          ? { currency: normalizeCurrency(money.currency), amountMinor: BigInt(money.amountMinor) }
          : null,
      metadata: { ...metadata },
    };
    this.edges.set(edgeId, edge);
    this.outEdges.get(src).add(edgeId);
    this.inEdges.get(tgt).add(edgeId);
    return edge;
  }

  getOutgoingEdges(nodeId, edgeTypeFilter = null) {
    const ids = this.outEdges.get(String(nodeId));
    if (!ids) return [];
    const out = [];
    for (const eid of ids) {
      const e = this.edges.get(eid);
      if (e && (!edgeTypeFilter || e.edgeType === edgeTypeFilter)) out.push(e);
    }
    return out;
  }

  getIncomingEdges(nodeId, edgeTypeFilter = null) {
    const ids = this.inEdges.get(String(nodeId));
    if (!ids) return [];
    const out = [];
    for (const eid of ids) {
      const e = this.edges.get(eid);
      if (e && (!edgeTypeFilter || e.edgeType === edgeTypeFilter)) out.push(e);
    }
    return out;
  }

  getNeighbors(nodeId, edgeTypeFilter = null) {
    const out = [];
    for (const e of this.getOutgoingEdges(nodeId, edgeTypeFilter)) {
      const node = this.nodes.get(e.targetNodeId);
      if (node) out.push({ direction: 'OUTGOING', edge: e, node });
    }
    for (const e of this.getIncomingEdges(nodeId, edgeTypeFilter)) {
      const node = this.nodes.get(e.sourceNodeId);
      if (node) out.push({ direction: 'INCOMING', edge: e, node });
    }
    return out;
  }

  getEdgesForNodes(nodeIds = []) {
    const set = new Set((nodeIds || []).map(String));
    const out = [];
    for (const e of this.edges.values()) {
      if (set.has(e.sourceNodeId) || set.has(e.targetNodeId)) out.push(e);
    }
    return out;
  }

  quarantineAmbiguousMatch(record) {
    this.ambiguousMatches.push(Object.freeze({ ...record }));
  }

  getTransactionForNode(nodeId) {
    const txId = this.nodeToTxId.get(String(nodeId));
    return txId ? this.economicTransactions.get(txId) || null : null;
  }

  getSummary() {
    const nodeCountsByType = {};
    for (const n of this.nodes.values()) {
      nodeCountsByType[n.nodeType] = (nodeCountsByType[n.nodeType] ?? 0) + 1;
    }
    const edgeCountsByType = {};
    const resolutionCounts = {};
    for (const e of this.edges.values()) {
      edgeCountsByType[e.edgeType] = (edgeCountsByType[e.edgeType] ?? 0) + 1;
      resolutionCounts[e.resolutionMethod] = (resolutionCounts[e.resolutionMethod] ?? 0) + 1;
    }
    return {
      tenantId: this.tenantId,
      legalEntityId: this.legalEntityId,
      clientWorkspaceId: this.clientWorkspaceId,
      mappingVersion: this.mappingVersion,
      mappingConfirmed: this.mappingConfirmed,
      totalNodes: this.nodes.size,
      totalEdges: this.edges.size,
      totalEconomicTransactions: this.economicTransactions.size,
      ambiguousMatchesCount: this.ambiguousMatches.length,
      rejectedRecordsCount: this.rejectedRecords.length,
      nodeCountsByType,
      edgeCountsByType,
      resolutionCounts,
      coverageMatrix: this.coverageMatrix,
    };
  }

  toSerializableSnapshot() {
    const serializeMoney = (m) =>
      m
        ? {
            currency: m.currency || null,
            amountMinor: m.amountMinor !== undefined && m.amountMinor !== null ? m.amountMinor.toString() : undefined,
            grossMinor: m.grossMinor !== undefined && m.grossMinor !== null ? m.grossMinor.toString() : undefined,
            netMinor: m.netMinor !== undefined && m.netMinor !== null ? m.netMinor.toString() : undefined,
            taxMinor: m.taxMinor !== undefined && m.taxMinor !== null ? m.taxMinor.toString() : undefined,
            unitPriceMinor: m.unitPriceMinor !== undefined && m.unitPriceMinor !== null ? m.unitPriceMinor.toString() : undefined,
            openMinor: m.openMinor !== undefined && m.openMinor !== null ? m.openMinor.toString() : undefined,
          }
        : null;

    const serializeQuantities = (q) => {
      if (!q) return null;
      const out = {};
      for (const [k, v] of Object.entries(q)) {
        out[k] = typeof v === 'bigint' ? v.toString() : v;
      }
      return out;
    };

    return {
      summary: this.getSummary(),
      nodes: [...this.nodes.values()].map((n) => ({
        nodeId: n.nodeId,
        nodeType: n.nodeType,
        externalRef: n.externalRef,
        attributes: n.attributes,
        money: serializeMoney(n.money),
        quantities: serializeQuantities(n.quantities),
        provenanceCount: n.provenanceRecords.length,
        primaryProvenance: n.provenanceRecords[0]
          ? {
              sourceFileId: n.provenanceRecords[0].sourceFileId,
              sourceFilename: n.provenanceRecords[0].sourceFilename,
              sourceSha256: n.provenanceRecords[0].sourceSha256,
              rowNumber: n.provenanceRecords[0].rowNumber,
              fieldReferences: n.provenanceRecords[0].fieldReferences,
              mappingVersion: n.provenanceRecords[0].mappingVersion,
            }
          : null,
      })),
      edges: [...this.edges.values()].map((e) => ({
        edgeId: e.edgeId,
        edgeType: e.edgeType,
        sourceNodeId: e.sourceNodeId,
        targetNodeId: e.targetNodeId,
        resolutionMethod: e.resolutionMethod,
        confidence: e.confidence,
        ambiguityState: e.ambiguityState,
        matchingEvidence: e.matchingEvidence,
        money: serializeMoney(e.money),
      })),
      economicTransactions: [...this.economicTransactions.values()],
      ambiguousMatches: this.ambiguousMatches,
      rejectedRecords: this.rejectedRecords,
    };
  }
}
