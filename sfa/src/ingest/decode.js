import { count } from '../contracts/plural.js';
// Bytes -> text. Amazon does not put the charset in the report document; it comes from the HTTP Content-Type, which a downloaded file no longer has.
// Source: docs/research/amazon-report-formats.md section 5 (Amazon sample guide: most reports UTF-8, some Windows-1252, JP Shift-JIS/Windows-31J, some UTF-8 with BOM;
// "decode defensively: UTF-8, fall back to Windows-1252, strip a BOM"). Nothing here is silent: a fallback sets guessed=true and an issue code.

const td = (label, fatal) => { try { return new TextDecoder(label, { fatal }); } catch { return null; } };

/** Looks like UTF-16 without a BOM: a lot of NUL bytes at every second position. */
function utf16Guess(u) {
  const n = Math.min(u.length, 4000); if (n < 8) return null;
  let even = 0, odd = 0; for (let i = 0; i < n; i++) if (u[i] === 0) { if (i % 2) odd++; else even++; }
  const half = n / 2;
  if (odd > half * 0.3 && even < half * 0.02) return 'utf-16le';
  if (even > half * 0.3 && odd < half * 0.02) return 'utf-16be';
  return null;
}

/** Counts STRONG Shift_JIS lead+trail pairs: hiragana (82), katakana (83) and kanji (88-9F) leads. E0-EA leads are left out on purpose, because
 * they are also a-umlaut/e-grave style letters in Windows-1252, so Western European files would be misread as Japanese. */
function sjisPairs(u) {
  let p = 0; const n = Math.min(u.length, 20000);
  for (let i = 0; i < n - 1; i++) { const a = u[i]; if (a === 0x82 || a === 0x83 || (a >= 0x88 && a <= 0x9f)) { const b = u[i + 1]; if ((b >= 0x40 && b <= 0x7e) || (b >= 0x80 && b <= 0xfc)) { p++; i++; } } }
  return p;
}

/**
 * decodeBytes(buf, { encoding? }) -> { text, encoding, guessed, issues:[{code,message}], replacementChars, bom }
 * opts.encoding: a label the seller confirmed ('utf-8', 'windows-1252', 'shift_jis', 'utf-16le', ...). It is used as is and never marked guessed.
 * Issue codes: BOM_STRIPPED, UTF16_NO_BOM, ENCODING_FALLBACK_1252, ENCODING_MAYBE_SHIFT_JIS, MOJIBAKE_SUSPECT, REPLACEMENT_CHARS, ENCODING_LABEL_UNSUPPORTED.
 */
export function decodeBytes(buf, opts = {}) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const issues = []; let bom = null; let start = 0; let encoding = 'utf-8'; let guessed = false; let text;
  if (opts.encoding) {
    const d = td(opts.encoding, false);
    if (d) { text = d.decode(u); encoding = String(opts.encoding).toLowerCase(); if (text.charCodeAt(0) === 0xfeff) { text = text.slice(1); bom = 'bom'; } }
    else issues.push({ code: 'ENCODING_LABEL_UNSUPPORTED', message: 'The encoding "' + (/^[A-Za-z0-9][A-Za-z0-9._:-]{0,39}$/.test(String(opts.encoding)) ? String(opts.encoding) : 'the one chosen') + '" is not supported by this browser. The file was decoded automatically instead.' });
  }
  if (text === undefined) {
    if (u.length >= 3 && u[0] === 0xef && u[1] === 0xbb && u[2] === 0xbf) { bom = 'utf-8'; start = 3; }
    else if (u.length >= 2 && u[0] === 0xff && u[1] === 0xfe) { bom = 'utf-16le'; start = 2; encoding = 'utf-16le'; }
    else if (u.length >= 2 && u[0] === 0xfe && u[1] === 0xff) { bom = 'utf-16be'; start = 2; encoding = 'utf-16be'; }
    else { const g = utf16Guess(u); if (g) { encoding = g; guessed = true; issues.push({ code: 'UTF16_NO_BOM', message: 'The file has no byte order mark but looks like UTF-16 (' + g + '). It was decoded as UTF-16. Open the original download without re-saving it if the text looks wrong.' }); } }
    const body = u.subarray(start);
    if (encoding.startsWith('utf-16')) text = td(encoding, false).decode(body);
    else {
      try { text = td('utf-8', true).decode(body); }
      catch {
        const d = td('windows-1252', false); text = d.decode(body); encoding = 'windows-1252'; guessed = true;
        issues.push({ code: 'ENCODING_FALLBACK_1252', message: 'The file is not valid UTF-8. It was decoded as Windows-1252, which is a guess. Accented letters in SKUs and names may be wrong. Matching on SKUs with non-ASCII characters is not trusted unless the encoding is confirmed.' });
        if (sjisPairs(body) >= 10) issues.push({ code: 'ENCODING_MAYBE_SHIFT_JIS', message: 'The bytes also look like Shift_JIS (Japanese marketplaces). Windows-1252 may be the wrong guess. Choose the encoding explicitly.' });
      }
    }
    if (bom) issues.push({ code: 'BOM_STRIPPED', message: 'A ' + bom + ' byte order mark was removed.' });
  }
  if (/Ã[\u0080-\u00bf]|â€[\u0080-\u00bf™œ“]/.test(text.slice(0, 200000))) issues.push({ code: 'MOJIBAKE_SUSPECT', message: 'The text contains sequences such as "Ã©", which usually mean a UTF-8 file was read as Windows-1252 and saved again. SKUs with accents may not match other files.' });
  const replacementChars = (text.match(/\uFFFD/g) || []).length;
  if (replacementChars) issues.push({ code: 'REPLACEMENT_CHARS', message: count(replacementChars, 'character') + ' could not be decoded.' });
  return { text, encoding, guessed, issues, replacementChars, bom };
}
