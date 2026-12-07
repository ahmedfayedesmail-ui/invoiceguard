import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createEvidenceStore, verifyEvidenceBundle } from '../../sfa/process/ocel/evidence.js';
import { loadEvidencePublisherSigner, loadEvidencePublisherPublicKeys } from '../../sfa/process/ocel/evidence-signing.js';
import { verifyAudit } from '../db.js';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

/** Portable evidence export of InvoiceGuard's current seller-scoped hash chain. */
export async function exportSellerAuditEvidence(db, sellerId, {
  requireSignature = false, env = process.env, signer = null, publicKeys = null
} = {}) {
  const sourceAuditVerification = verifyAudit(db, sellerId);
  if (!sourceAuditVerification.ok) {
    throw Object.assign(new Error('InvoiceGuard source audit chain is broken; a signed evidence export is refused.'), {
      status: 409, details: sourceAuditVerification
    });
  }
  const records = db.prepare('SELECT seq,type,ref,ts,doc_hash,prev_hash,hash FROM audit WHERE seller_id=? ORDER BY seq').all(sellerId);
  const resolvedSigner = signer ?? await loadEvidencePublisherSigner({ env });
  const resolvedKeys = publicKeys ?? (resolvedSigner ? await loadEvidencePublisherPublicKeys({ env, kid: resolvedSigner.kid }) : null);
  const directory = await mkdtemp(path.join(tmpdir(), 'invoiceguard-evidence-'));
  try {
    const store = await createEvidenceStore(directory, {
      source: 'InvoiceGuard', sourceSchema: 'invoiceguard.audit-export.v1',
      sellerFingerprint: sha256(String(sellerId)),
      sourceAuditRecords: records.length, sourceAuditChainValid: true
    }, { publisherSigner: resolvedSigner, requirePublisherSignature: requireSignature });
    for (const record of records) {
      await store.append('INVOICEGUARD_ISSUED_DOCUMENT_AUDIT', {
        sequence: record.seq, documentType: record.type, documentReference: record.ref,
        occurredAt: record.ts, documentSha256: record.doc_hash,
        previousAuditHash: record.prev_hash, auditEntryHash: record.hash
      });
    }
    const manifest = await store.finalize({
      sourceAuditChain: { valid: true, recordCount: records.length },
      exportContract: 'invoiceguard.audit-export.v1'
    });
    const verification = await verifyEvidenceBundle(directory, {
      requireSignature, ...(resolvedKeys ? { publicKeys: resolvedKeys } : {})
    });
    return {
      manifest,
      evidenceJsonl: await readFile(path.join(directory, 'evidence.jsonl'), 'utf8').catch(() => ''),
      verification,
      sourceAuditVerification,
      note: 'A valid hash chain proves internal consistency. Publisher authentication is true only when the Ed25519 signature is present and verified.'
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
