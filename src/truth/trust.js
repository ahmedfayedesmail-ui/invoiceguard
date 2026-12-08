// src/truth/trust.js
// Data freshness, completeness, provenance and consistency scoring.
// Every score is a number 0–1 with an explicit derivation. No score is presented as a grade.
 
export function computeTrustScore(canonical, reconciliation, processResult) {
  const issues = canonical.issues ?? [];
  const docs = canonical.documents ?? [];
 
  const completeness = docs.length > 0 ? Math.min(1, 1 - (issues.filter((i) => i.code === 'CURRENCY_MISSING' || i.code === 'AMOUNT_UNREADABLE').length / (docs.length + 1))) : 0;
  const consistency = docs.length > 0 ? Math.min(1, 1 - (issues.filter((i) => i.severity === 'blocking').length + (reconciliation?.findings?.filter((f) => f.severity === 'high').length ?? 0)) / (docs.length + 1)) : 0;
  const timeliness = docs.filter((d) => d.issuedAt).length / (docs.length || 1);
  const processQuality = processResult?.comparable ? 1.0 : processResult?.status === 'INCOMPLETE' ? 0.5 : 0.0;
 
  const overall = (completeness * 0.35 + consistency * 0.35 + timeliness * 0.2 + processQuality * 0.1);
 
  return {
    schema: 'invoiceguard.trust-score.v1',
    overall: Math.round(overall * 100) / 100,
    components: {
      completeness: { value: Math.round(completeness * 100) / 100, derivation: 'Fraction of documents with readable currency and amount.' },
      consistency: { value: Math.round(consistency * 100) / 100, derivation: 'Reduced by blocking issues and high-severity reconciliation findings.' },
      timeliness: { value: Math.round(timeliness * 100) / 100, derivation: 'Fraction of documents with a readable date.' },
      processQuality: { value: processQuality, derivation: 'Full for a comparable event log, half for an incomplete one, zero for no events.' }
    },
    statement: 'These scores describe the data in this run, not the product\'s accuracy. A score of 1.0 does not mean the underlying data is correct.'
  };
}
