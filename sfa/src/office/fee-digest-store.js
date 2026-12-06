// N1: the stored form of a period's fee-level digest. Uses feeLevelDigest() from fee-history.js unchanged: no new detector,
// no new threshold. Each settlement file is parsed on its own (row.file is the settlement index, as in line-fingerprint.js).
import { parseSettlement } from '../parse.js';
import { feeLevelDigest } from './fee-history.js';

export const FEE_DIGEST_VERSION = 1;
/** settlements: [{ text, sha256 }] in period-file order. Returns { v, files: [sha256], groups, unusableRows }. Throws when a file does not parse. */
export function feeDigestFromSources(settlements) {
  const rows = []; const files = [];
  for (const [i, s] of settlements.entries()) {
    files.push(s.sha256);
    const p = parseSettlement(s.text);
    if (!p.ok) throw new Error('settlement source did not parse: ' + (p.error ?? 'unknown'));
    for (const r of p.rows) rows.push({ ...r, file: i });
  }
  const d = feeLevelDigest(rows, { fileSha256: files });
  return { v: FEE_DIGEST_VERSION, files, groups: d.groups, unusableRows: d.unusableRows };
}
