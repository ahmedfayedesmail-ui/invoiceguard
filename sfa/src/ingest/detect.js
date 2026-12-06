// Report-type detection (ARCHITECTURE-V2 2.8). Reads only the header and the first 4 KB. Never uses a file name. Pure.
import { decodeBytes } from './decode.js';
import { matchSchemaByHeader, missingRequired, splitHeader, normalizeHeaderCell } from '../data/report-schemas.js';
import { shownList } from './plain.js';
import { count, agree } from '../contracts/plural.js';
const MSG = {
  settlement_v1_removed: 'This is the old flat-file settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.',
  settlement_xml_removed: 'This is the old XML settlement report. Amazon removed it on 2026-11-11. Download the Flat File V2 settlement report instead.',
  // What a person actually drops on the page. Naming the kind of file is observation; guessing why it is not a report is not.
  pdf: 'This is a PDF, not a report this tool reads. In Seller Central, download the report as a tab-delimited text file, not as a PDF, and add that file.',
  image: 'This is an image, not a report this tool reads. Download the report from Seller Central as a tab-delimited text file and add that file.',
  zip: 'This is a spreadsheet or a zip file, not a tab-delimited report. If you built this file yourself, save it as tab-delimited text from the program that made it and add that file. If it came from Seller Central, download the report again and add it unopened: re-saving an export in a spreadsheet can change its quoting and number formats.',
  html: 'This is a web page, not a report file. Use the report download in Seller Central rather than the page it opened in your browser.',
  binary: 'This file is not plain text: it contains characters a text file does not. It may be a PDF, a spreadsheet, or text saved in another encoding. Download the report again and add it without opening it in another program.',
};
const MAP = { settlement_v2: 'settlement_v2', fba_fee_preview: 'fee_preview', fba_reimbursements: 'reimbursements', ledger_detail: 'inventory_ledger', fba_customer_returns: 'customer_returns', settlement_v1_flat: 'settlement_v1_removed', settlement_xml: 'settlement_xml_removed' };
/** What kind of file this is, from its own bytes. Only what can be seen, never a guess about why it is not a report. */
function sniffKindOfBytes(bytesOrText, text) {
  const b = typeof bytesOrText === 'string' ? null : (bytesOrText instanceof Uint8Array ? bytesOrText : new Uint8Array(bytesOrText ?? []));
  if (b && b.length >= 4) {
    const [a, c, d, e] = b;
    if (a === 0x25 && c === 0x50 && d === 0x44 && e === 0x46) return 'pdf';
    if (a === 0x50 && c === 0x4b) return 'zip';
    if ((a === 0x89 && c === 0x50) || (a === 0xff && c === 0xd8) || (a === 0x47 && c === 0x49 && d === 0x46)) return 'image';
  }
  if (/\u0000/.test(text.slice(0, 400))) return 'binary';
  if (/^\s*<(!doctype|html)/i.test(text)) return 'html';
  return null;
}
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
  // VAT Invoice Data Report: not in the schema table (SFA does not audit it); the Amazon-invoicer watch reads it.
  if (header.includes('invoice-status') && header.includes('is-amazon-invoiced')) return out('vidr', 'certain', encoding, delimiter, header, []);
  const m = matchSchemaByHeader(header);
  if (m.status === 'refuse') { const t = MAP[m.ids[0]]; return out(t, 'certain', encoding, delimiter, header, [], MSG[t]); }
  if (m.status === 'match') {
    const t = MAP[m.ids[0]];
    if (!t) return out('unknown', 'none', encoding, delimiter, header, [], `This looks like another Amazon report (${m.ids[0]}) that SFA does not audit. Choose a slot or remove it.`);
    const miss = missingRequired(m.ids[0], header) || [];
    const dupes = m.duplicateColumns.length;
    return out(t, miss.length || dupes ? 'probable' : 'certain', encoding, delimiter, header, miss, dupes ? `The header repeats ${count(m.duplicateColumns.length, 'column')}: ${shownList(m.duplicateColumns, 'column')}. Confirm the report type.` : '');
  }
  if (m.status === 'ambiguous') return out('unknown', 'probable', encoding, delimiter, header, [], 'More than one report type fits this header. Choose which slot the file belongs to.');
  // partial: some of the settlement or fee-preview signature present
  const part = (ids) => ids.filter((c) => header.includes(c));
  if (part(['amount-type', 'amount-description', 'amount', 'settlement-id']).length >= 2) return out('settlement_v2', 'probable', encoding, delimiter, header, ['settlement-id', 'amount-type', 'amount-description', 'amount'].filter((c) => !header.includes(c)), 'Some settlement columns are missing. Confirm this is the Flat File V2 settlement report.');
  if (part(['sku', 'fnsku', 'asin', 'estimated-fee-total']).length >= 3) return out('fee_preview', 'probable', encoding, delimiter, header, ['sku', 'fnsku', 'asin', 'estimated-fee-total'].filter((c) => !header.includes(c)), 'Some Fee Preview columns are missing. Confirm the report type.');
  // Nothing matched. Say what the first line actually has, so the person can tell which case they are in; never guess the cause.
  const kind = sniffKindOfBytes(bytesOrText, text);
  if (kind) return out('unknown', 'none', encoding, delimiter, header, [], MSG[kind]);
  const n = header.length;
  if (n <= 1) return out('unknown', 'none', encoding, delimiter, header, [], 'The first line is a single column, so no column separator was found in it. If the file was saved by a spreadsheet, save it as tab-delimited text; if it came from Seller Central, download it again and add it without opening it.');
  return out('unknown', 'none', encoding, delimiter, header, [], `The first line has ${n} columns, and they do not match any report this tool reads. If this is a settlement, Fee Preview, reimbursement, ledger or returns report, download it again from Seller Central and add it without opening it in a spreadsheet.`);
}
