// Minimal RFC4180 reader, used to read our own exports back (round-trip checks). No dependency.
export function parseCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
/** Rows of cells. Blank lines become a single empty cell (kept, so block separators stay visible). */
export function parseCsv(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').split('\n').map(parseCsvLine);
}
