// Quote-aware delimited reader. Pure. Goal: a record is never silently mis-shifted.
// Rules (documented in docs/ws/b/INGEST-RULES.md):
//  - Amazon flat files are tab-delimited and are NOT documented to quote fields. A literal " inside a field (5" screw) must not swallow later lines.
//  - A field is treated as quoted only if it BEGINS with " . It ends at a " that is followed by the delimiter, a line end, or the end of text ("" is an escaped quote).
//    Anything else (text after the closing quote, no closing quote within maxQuoted characters) makes the field literal and is COUNTED (strayQuote, unterminatedQuote).
//  - A quoted field may contain the delimiter and line breaks. Records with a line break inside a quoted field are counted (quotedMultiline) and keep the physical start line.
//  - Physical line numbers (1-based) are kept for every record, including blank ones. Nothing is renumbered.
// Line ends: one or more CR followed by LF is ONE line end (so a file already using CRLF that was converted again, giving CR CR LF, still has one
// physical line per LF, which is what a spreadsheet shows). A lone CR (not followed by LF) is a line end too. UNVERIFIED: how Excel itself treats CR CR LF is not known to us; we chose the reading that gives one physical line per LF. Runs with more than one CR are counted.
function eolLen(text, i, n) { const c = text.charCodeAt(i); if (c === 10) return 1; if (c !== 13) return 0; let j = i; while (j < n && text.charCodeAt(j) === 13) j++; return j < n && text.charCodeAt(j) === 10 ? j - i + 1 : 1; }

/**
 * readTable(text, { delimiter = '\t', maxQuoted = 5000 })
 * -> { records:[{ line, endLine, cells:string[], raw:string, quoted:bool, multiline:bool, stray:bool, unterminated:bool }], counts:{ records, quotedFields, quotedMultiline, strayQuote, unterminatedQuote } }
 */
export function readTable(text, opts = {}) {
  const D = opts.delimiter ?? '\t'; const maxQ = opts.maxQuoted ?? 5000;
  const n = text.length; const records = []; const counts = { oddLineEnd: 0, records: 0, quotedFields: 0, quotedMultiline: 0, strayQuote: 0, unterminatedQuote: 0 };
  const maxRec = Number.isFinite(opts.maxRecords) ? opts.maxRecords : Infinity;
  let pos = 0, line = 1;
  while (pos < n) {
    if (records.length >= maxRec) { counts.capped = true; break; } // a caller that refuses past a row cap never has to hold every record first
    // find the end of the physical line
    let e = pos; while (e < n) { const c = text.charCodeAt(e); if (c === 10 || c === 13) break; e++; }
    const physical = text.slice(pos, e);
    let eoll = 0; if (e < n) { eoll = eolLen(text, e, n); if (eoll > 2) counts.oddLineEnd++; }
    if (physical.indexOf('"') < 0) {
      records.push({ line, endLine: line, cells: physical.split(D), raw: physical, quoted: false, multiline: false, stray: false, unterminated: false });
      pos = e + eoll; line += 1; counts.records++; continue;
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
          if (ch === '\r' || ch === '\n') { const L = eolLen(text, j, n); buf += text.slice(j, j + L); j += L; nl++; continue; }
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
    let eLen = 0; if (i < n) { eLen = eolLen(text, i, n); if (eLen > 2) counts.oddLineEnd++; }
    records.push({ line, endLine: line + lines, cells, raw: text.slice(pos, i), quoted, multiline, stray, unterminated });
    if (multiline) counts.quotedMultiline++;
    line += 1 + lines; pos = i + eLen; counts.records++;
  }
  return { records, counts };
}
