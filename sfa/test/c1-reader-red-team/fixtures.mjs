// C1 fixtures: synthetic settlement files built to put a hard thing on every possible chunk boundary. No real data.
import { SETTLEMENT_COLUMNS } from '../../src/ingest/settlement.js';
const enc = new TextEncoder();
const H = SETTLEMENT_COLUMNS;
function row(o) { return H.map((c) => (o[c] ?? '')).join('\t'); }
const base = (i, extra = {}) => ({ 'settlement-id': '9000001', 'currency': 'EUR', 'transaction-type': 'Order', 'order-id': '404-' + String(1000000 + i), 'marketplace-name': 'Amazon.es', 'amount-type': 'ItemFees', 'amount-description': 'FBAPerUnitFulfillmentFee', 'amount': '-3,10', 'posted-date': '2026-01-' + String(1 + (i % 28)).padStart(2, '0'), 'sku': 'SKU-' + (i % 7), 'quantity-purchased': '1', ...extra });
const sum = { 'settlement-id': '9000001', 'settlement-start-date': '2026-01-01 00:00:00 UTC', 'settlement-end-date': '2026-02-01 00:00:00 UTC', 'deposit-date': '2026-02-03 00:00:00 UTC', 'total-amount': '0,00', 'currency': 'EUR' };
/** build(lines, { eol, bom, trailingEol }) -> Uint8Array */
export function build(rows, { eol = '\n', bom = false, trailing = true } = {}) {
  const lines = [H.join('\t'), row(sum), ...rows];
  const s = (bom ? '\uFEFF' : '') + lines.join(eol) + (trailing ? eol : '');
  return enc.encode(s);
}
const plain = (n) => Array.from({ length: n }, (_, i) => row(base(i)));
export const CASES = {
  plain_20: () => build(plain(20)),
  crlf: () => build(plain(20), { eol: '\r\n' }),
  cr_only: () => build(plain(12), { eol: '\r' }),
  crcrlf: () => build(plain(12), { eol: '\r\r\n' }),
  mixed_eol: () => { const r = plain(10); const s = [H.join('\t'), row(sum)]; let out = s[0] + '\r\n' + s[1] + '\n'; r.forEach((x, i) => { out += x + ['\n', '\r\n', '\r', '\r\r\n'][i % 4]; }); return enc.encode(out); },
  no_trailing_eol: () => build(plain(8), { trailing: false }),
  bom_utf8: () => build(plain(8), { bom: true }),
  quoted_multiline: () => build([row(base(1, { 'amount-description': '"line one\nline two"' })), row(base(2, { 'amount-description': '"a\r\nb\r\nc"' })), ...plain(5)]),
  quoted_with_tab_and_dq: () => build([row(base(1, { 'amount-description': '"has\ttab and ""quote"" inside"' })), ...plain(4)]),
  quote_closes_at_boundary_ish: () => build([row(base(1, { 'amount-description': '"x"' })), row(base(2, { 'amount-description': '""' })), row(base(3, { 'amount-description': '"""' })), ...plain(3)]),
  stray_quote_inch: () => build([row(base(1, { sku: '5" screw' })), row(base(2, { 'amount-description': 'say "hi" now' })), ...plain(4)]),
  unterminated_quote: () => build([row(base(1, { 'amount-description': '"never closed' })), ...plain(6)]),
  quoted_then_cr_boundary: () => build([row(base(1, { 'amount-description': '"multi\r\r\nline"' })), ...plain(4)], { eol: '\r\r\n' }),
  multibyte_utf8: () => build([row(base(1, { sku: 'ÄÖÜ-ß-€-日本語-😀-é' })), row(base(2, { 'amount-description': '"€€\n😀😀"' })), ...plain(4)]),
  blank_lines: () => build([...plain(2), '', '', ...plain(2), '\t\t', ...plain(1)]),
  long_field: () => build([row(base(1, { 'amount-description': 'x'.repeat(4000) })), ...plain(3)]),
  quoted_over_maxQuoted: () => build([row(base(1, { 'amount-description': '"' + 'y'.repeat(5200) + '"' })), ...plain(3)]),
  duplicate_rows: () => { const r = row(base(1)); return build([r, r, r, ...plain(3)]); },
  header_only: () => build([]),
  single_row_no_eol: () => build([row(base(1))], { trailing: false }),
};
export const BYTES_1252 = () => { // not valid UTF-8: exercises the fallback decode path across chunks
  const b = build(plain(6)); const o = Array.from(b); o.splice(o.length - 20, 0, 0xE9, 0xE8); return Uint8Array.from(o);
};
export function bigPlain(n) { return build(plain(n)); }
