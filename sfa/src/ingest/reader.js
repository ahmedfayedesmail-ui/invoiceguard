// Quote-aware delimited reader. Pure. Goal: a record is never silently mis-shifted.
// Rules (documented in docs/ws/b/INGEST-RULES.md):
//  - Amazon flat files are tab-delimited and are NOT documented to quote fields. A literal " inside a field (5" screw) must not swallow later lines.
//  - A field is treated as quoted only if it BEGINS with " . It ends at a " that is followed by the delimiter, a line end, or the end of text ("" is an escaped quote).
//    Anything else (text after the closing quote, no closing quote within maxQuoted characters) makes the field literal and is COUNTED (strayQuote, unterminatedQuote).
//  - A quoted field may contain the delimiter and line breaks. Records with a line break inside a quoted field are counted (quotedMultiline) and keep the physical start line.
//  - Physical line numbers (1-based) are kept for every record, including blank ones. Nothing is renumbered.
const EOL = /\r\n|\n|\r/y;

/**
 * readTable(text, { delimiter = '\t', maxQuoted = 5000 })
 * -> { records:[{ line, endLine, cells:string[], raw:string, quoted:bool, multiline:bool, stray:bool, unterminated:bool }], counts:{ records, quotedFields, quotedMultiline, strayQuote, unterminatedQuote } }
 */
export function readTable(text, opts = {}) {
  const D = opts.delimiter ?? '\t'; const maxQ = opts.maxQuoted ?? 5000;
  const n = text.length; const records = []; const counts = { records: 0, quotedFields: 0, quotedMultiline: 0, strayQuote: 0, unterminatedQuote: 0 };
  let pos = 0, line = 1;
  while (pos < n) {
    // find the end of the physical line
    let e = pos; while (e < n) { const c = text.charCodeAt(e); if (c === 10 || c === 13) break; e++; }
    const physical = text.slice(pos, e);
    let eolLen = 0; if (e < n) { eolLen = (text.charCodeAt(e) === 13 && text.charCodeAt(e + 1) === 10) ? 2 : 1; }
    if (physical.indexOf('"') < 0) {
      records.push({ line, endLine: line, cells: physical.split(D), raw: physical, quoted: false, multiline: false, stray: false, unterminated: false });
      pos = e + eolLen; line += 1; counts.records++; continue;
    }
    // slow path: scan this record character by character
    const cells = []; let i = pos; let cur = ''; let quoted = false, multiline = false, stray = false, unterminated = false; let lines = 0;
    for (;;) {
      // at the start of a field
      if (text[i] === '"') {
        // look for a valid closing quote
        let j = i + 1, buf = '', closed = false, nl = 0;
        const limit = Math.min(n, i + 1 + maxQ);
        while (j < limit) {
          const ch = text[j];
          if (ch === '"') { if (text[j + 1] === '"') { buf += '"'; j += 2; continue; } closed = true; break; }
          if (ch === '\r' || ch === '\n') { if (ch === '\r' && text[j + 1] === '\n') { buf += '\r\n'; j += 2; } else { buf += ch; j += 1; } nl++; continue; }
          buf += ch; j++;
        }
        const after = text[j + 1];
        if (closed && (j + 1 >= n || after === D || after === '\n' || after === '\r')) {
          cells.push(buf); quoted = true; counts.quotedFields++; if (nl) { multiline = true; lines += nl; }
          i = j + 1;
        } else {
          // literal field up to the next delimiter or line end on this physical line
          if (closed) { stray = true; counts.strayQuote++; } else { unterminated = true; counts.unterminatedQuote++; }
          let k = i; while (k < n && text[k] !== D && text[k] !== '\n' && text[k] !== '\r') k++;
          cells.push(text.slice(i, k)); i = k;
        }
      } else {
        let k = i; while (k < n && text[k] !== D && text[k] !== '\n' && text[k] !== '\r') k++;
        cells.push(text.slice(i, k)); i = k;
        if (text.indexOf('"', 0) < 0) { /* never */ }
      }
      if (i < n && text[i] === D) { i++; continue; }
      break; // line end or end of text
    }
    let eLen = 0; if (i < n) eLen = (text[i] === '\r' && text[i + 1] === '\n') ? 2 : 1;
    records.push({ line, endLine: line + lines, cells, raw: text.slice(pos, i), quoted, multiline, stray, unterminated });
    if (multiline) counts.quotedMultiline++;
    line += 1 + lines; pos = i + eLen; counts.records++;
  }
  return { records, counts };
}
