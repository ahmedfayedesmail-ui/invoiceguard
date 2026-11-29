// Report-type detection (ARCHITECTURE-V2 2.8). Reads only the header and the first 4 KB. Never uses a file name. Pure.
import { decodeBytes } from './decode.js';
import { matchSchemaByHeader, missingRequired, splitHeader, normalizeHeaderCell } from '../data/report-schemas.js';
import { shownList } from './plain.js';
const MSG = {
  settlement_v1_removed: 'This is the old flat-file settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.',
  settlement_xml_removed: 'This is the old XML settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.',
  unknown: 'This file was not recognised. Choose which report it is, or use the original unedited download.',
};
const MAP = { settlement_v2: 'settlement_v2', fba_fee_preview: 'fee_preview', fba_reimbursements: 'reimbursements', ledger_detail: 'inventory_ledger', fba_customer_returns: 'customer_returns', settlement_v1_flat: 'settlement_v1_removed', settlement_xml: 'settlement_xml_removed' };
const out = (type, confidence, encoding, delimiter, header, missing, message = '') => ({ type, confidence, encoding, delimiter, header, missing, message });
export function detectReportType(bytesOrText) {
  let text, encoding = 'utf-8';
  if (typeof bytesOrText === 'string') text = bytesOrText.slice(0, 4096);
  else { const d = decodeBytes((bytesOrText instanceof Uint8Array ? bytesOrText : new Uint8Array(bytesOrText ?? [])).subarray(0, 4096)); text = d.text; encoding = d.encoding; }
  text = text.replace(/^\uFEFF/, '');
  const trimmed = text.trimStart();
  if (!trimmed) return out('unknown', 'none', encoding, null, [], [], 'The file is empty.');
  if (trimmed.startsWith('<?xml') || /^<(AmazonEnvelope|SettlementReport)\b/.test(trimmed)) return out('settlement_xml_removed', 'certain', encoding, null, [], [], MSG.settlement_xml_removed);
  if (trimmed[0] === '{') {
    // rule pack: a JSON object. Certain only when it declares the architecture's top-level keys in the first 4 KB.
    const hasKeys = /"(packId|id)"\s*:/.test(trimmed) && /"(tiers|rates|bands|source)"\s*:/.test(trimmed);
    return out('rulepack_json', hasKeys ? 'probable' : 'probable', encoding, null, [], [], hasKeys ? '' : 'A JSON file. It will be validated as a rule pack before use.');
  }
  const line = text.split(/\r\n|\n|\r/, 1)[0];
  const { cells, delimiter } = splitHeader(line);
  const header = cells.map(normalizeHeaderCell);
  // SFA declared-dimensions file
  const dk = header.map((h) => h.replace(/-/g, ''));
  if (dk.includes('sku') && ['longest', 'median', 'shortest'].every((c) => dk.includes(c)) && !header.includes('settlement-id') && !header.includes('fnsku')) {
    const miss = ['dimunit', 'weight', 'weightunit'].filter((c) => !dk.includes(c));
    return out('declared_dimensions', miss.length ? 'probable' : 'certain', encoding, delimiter, header, miss);
  }
  const m = matchSchemaByHeader(header);
  if (m.status === 'refuse') { const t = MAP[m.ids[0]]; return out(t, 'certain', encoding, delimiter, header, [], MSG[t]); }
  if (m.status === 'match') {
    const t = MAP[m.ids[0]];
    if (!t) return out('unknown', 'none', encoding, delimiter, header, [], `This looks like another Amazon report (${m.ids[0]}) that SFA does not audit. Choose a slot or remove it.`);
    const miss = missingRequired(m.ids[0], header) || [];
    const dupes = m.duplicateColumns.length;
    return out(t, miss.length || dupes ? 'probable' : 'certain', encoding, delimiter, header, miss, dupes ? `The header repeats ${m.duplicateColumns.length} column(s): ${shownList(m.duplicateColumns, 'column')}. Confirm the report type.` : '');
  }
  if (m.status === 'ambiguous') return out('unknown', 'probable', encoding, delimiter, header, [], 'More than one report type fits this header. Choose which slot the file belongs to.');
  // partial: some of the settlement or fee-preview signature present
  const part = (ids) => ids.filter((c) => header.includes(c));
  if (part(['amount-type', 'amount-description', 'amount', 'settlement-id']).length >= 2) return out('settlement_v2', 'probable', encoding, delimiter, header, ['settlement-id', 'amount-type', 'amount-description', 'amount'].filter((c) => !header.includes(c)), 'Some settlement columns are missing. Confirm this is the Flat File V2 settlement report.');
  if (part(['sku', 'fnsku', 'asin', 'estimated-fee-total']).length >= 3) return out('fee_preview', 'probable', encoding, delimiter, header, ['sku', 'fnsku', 'asin', 'estimated-fee-total'].filter((c) => !header.includes(c)), 'Some Fee Preview columns are missing. Confirm the report type.');
  return out('unknown', 'none', encoding, delimiter, header, [], MSG.unknown);
}
