// Chunked twin of readTable (src/ingest/reader.js). Same rules, same records, same counts; the text arrives in pieces.
// A record is emitted only when every character the reference reads to decide it is inside the buffer:
//   the line end search, the end of a CR run, the quote window (maxQuoted), the character after a closing quote.
// Otherwise the bytes stay in the carry and the record is tried again with the next piece. At the end the carry is parsed as final text.
// Pure. No I/O. Proof of equality with readTable: test/b1-chunked/stream-reader.test.js (seeded random hostile text, every split offset).
import { eolScanner } from './eol.js';

export const MAX_CARRY_CHARS = 8_000_000; // one record (or one line without a line end) larger than this is refused loudly, never read partly

/** createRecordStream({ delimiter, maxQuoted }) -> { push(str) -> records[], finish() -> records[], counts, line } */
export function createRecordStream(opts = {}) {
  const D = opts.delimiter ?? '\t'; const maxQ = opts.maxQuoted ?? 5000;
  const counts = { oddLineEnd: 0, records: 0, quotedFields: 0, quotedMultiline: 0, strayQuote: 0, unterminatedQuote: 0 };
  let carry = ''; let line = 1; let failed = null;

  function parseAll(text, final) {
    const out = []; const n = text.length; const eolLen = eolScanner((k) => text.charCodeAt(k)); let pos = 0;
    // A CR run must end inside the buffer (a CR at the very end could be the start of CR LF).
    const runOpen = (at) => { if (final) return false; let j = at; while (j < n && text.charCodeAt(j) === 13) j++; return j >= n; };
    while (pos < n) {
      let e = pos; while (e < n) { const c = text.charCodeAt(e); if (c === 10 || c === 13) break; e++; }
      if (e >= n && !final) break; // no line end yet
      if (e < n && text.charCodeAt(e) === 13 && runOpen(e)) break;
      const physical = text.slice(pos, e);
      let eoll = 0; let odd = 0; if (e < n) { eoll = eolLen(e, n); if (eoll > 2) odd++; }
      if (physical.indexOf('"') < 0) {
        out.push({ line, endLine: line, cells: physical.split(D), raw: physical, quoted: false, multiline: false, stray: false, unterminated: false });
        pos = e + eoll; line += 1; counts.records++; counts.oddLineEnd += odd; continue;
      }
      const cells = []; let i = pos; let quoted = false, multiline = false, stray = false, unterminated = false; let lines = 0, qf = 0, sq = 0, uq = 0; let more = false;
      for (;;) {
        if (i < n && text[i] === '"') {
          let j = i + 1, buf = '', closed = false, nl = 0;
          const limit = Math.min(n, i + 1 + maxQ);
          while (j < limit) {
            const ch = text[j];
            if (ch === '"') { if (j + 1 >= n && !final) { more = true; break; } if (text[j + 1] === '"') { buf += '"'; j += 2; continue; } closed = true; break; }
            if (ch === '\r' || ch === '\n') { if (ch === '\r' && runOpen(j)) { more = true; break; } const L = eolLen(j, n); buf += text.slice(j, j + L); j += L; nl++; continue; }
            buf += ch; j++;
          }
          if (more) break;
          if (!closed && limit === n && n < i + 1 + maxQ && !final) { more = true; break; }
          if (closed && j + 1 >= n && !final) { more = true; break; }
          const after = text[j + 1];
          if (closed && (j + 1 >= n || after === D || after === '\n' || after === '\r')) {
            cells.push(buf); quoted = true; qf++; if (nl) { multiline = true; lines += nl; }
            i = j + 1;
          } else {
            if (closed) { stray = true; sq++; } else { unterminated = true; uq++; }
            let k = i; while (k < n && text[k] !== D && text[k] !== '\n' && text[k] !== '\r') k++;
            if (k >= n && !final) { more = true; break; }
            cells.push(text.slice(i, k)); i = k;
          }
        } else {
          let k = i; while (k < n && text[k] !== D && text[k] !== '\n' && text[k] !== '\r') k++;
          if (k >= n && !final) { more = true; break; }
          cells.push(text.slice(i, k)); i = k;
        }
        if (i < n && text[i] === D) { i++; continue; }
        break;
      }
      if (more) break;
      let eLen = 0; if (i < n) { if (text.charCodeAt(i) === 13 && runOpen(i)) break; eLen = eolLen(i, n); if (eLen > 2) odd++; }
      else if (!final) break;
      out.push({ line, endLine: line + lines, cells, raw: text.slice(pos, i), quoted, multiline, stray, unterminated });
      counts.quotedFields += qf; counts.strayQuote += sq; counts.unterminatedQuote += uq; counts.oddLineEnd += odd;
      if (multiline) counts.quotedMultiline++;
      line += 1 + lines; pos = i + eLen; counts.records++;
    }
    carry = pos < n ? text.slice(pos) : '';
    return out;
  }
  return {
    counts,
    get line() { return line; },
    get carried() { return carry.length; },
    push(str) {
      if (failed) throw failed;
      const text = carry === '' ? str : carry + str;
      const out = parseAll(text, false);
      if (carry.length > MAX_CARRY_CHARS) { failed = Object.assign(new Error('A single record is larger than ' + MAX_CARRY_CHARS + ' characters.'), { code: 'RECORD_TOO_LARGE' }); throw failed; }
      return out;
    },
    finish() { if (failed) throw failed; const out = parseAll(carry, true); return out; },
  };
}
