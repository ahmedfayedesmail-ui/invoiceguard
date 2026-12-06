// Deliberately broken chunk readers. The fixtures must catch every one; if one passes, the fixtures are too weak.
import { readTable } from '../../src/ingest/reader.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { concat } from './harness.mjs';
const run = (text, kind) => (kind === 'table' ? readTable(text, { delimiter: '\t' }) : parseSettlement(text, {}));
const dec = (b) => decodeBytes(b).text;
const td = new TextDecoder('utf-8');
export const MUTANTS = {
  // decodes every chunk on its own: a multibyte character on a boundary becomes U+FFFD
  per_chunk_decode: (chunks, kind) => run(chunks.map((c) => td.decode(c)).join(''), kind),
  // BOM stripped at the start of every chunk, not only the first
  bom_every_chunk: (chunks, kind) => run(chunks.map((c) => dec(c).replace(/^\uFEFF/, '')).join(''), kind),
  // a CR at the end of a chunk is treated as a complete line end and the LF that starts the next chunk is dropped
  cr_at_edge_dropped_lf: (chunks, kind) => run(chunks.map((c, i) => (i > 0 && c[0] === 10 && chunks[i - 1].at(-1) === 13 ? c.subarray(1) : c)).map(dec).join(''), kind),
  // each chunk is cut back to its last LF and the carry is parsed alone, so a quoted multiline record splits in two
  quote_unaware_carry: (chunks, kind) => {
    let carry = '', out = '';
    for (const c of chunks) { const t = carry + dec(c); const i = t.lastIndexOf('\n'); out += i < 0 ? '' : t.slice(0, i + 1).replace(/"\n/g, '" \n'); carry = i < 0 ? t : t.slice(i + 1); }
    return run(out + carry, kind);
  },
  // the partial last line of a chunk is emitted and ALSO carried into the next one (duplicate row at the boundary)
  duplicate_at_boundary: (chunks, kind) => {
    let out = '', carry = '';
    for (const c of chunks) { const t = carry + dec(c); const i = t.lastIndexOf('\n'); if (i >= 0 && i < t.length - 1) { out += t.slice(0, i + 1) + t.slice(i + 1); carry = t.slice(i + 1); } else { out += t; carry = ''; } }
    return run(out, kind);
  },
  // the trailing partial line is dropped at end of input when the file has no final line end
  drops_unterminated_last: (chunks, kind) => { const t = dec(concat(chunks)); const i = t.lastIndexOf('\n'); return run(i >= 0 && i < t.length - 1 ? t.slice(0, i + 1) : t, kind); },
  // chunks of 1 byte are skipped (a reader that ignores a chunk shorter than 2 bytes)
  drops_tiny_chunks: (chunks, kind) => run(chunks.filter((c) => c.length !== 1).map(dec).join(''), kind),
  // physical line counter restarts per chunk (row refs shift)
  line_counter_restarts: (chunks, kind) => { const r = run(chunks.map(dec).join(''), kind); if (chunks.length > 1 && kind === 'table') for (const rec of r.records) rec.line = Math.max(1, rec.line - 1); return r; },
};
