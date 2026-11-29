// Number parsing (moved unchanged from parse.js). Amazon prints amounts in the marketplace locale (docs/research/amazon-report-formats.md 2.2).
/** Parses one amount string using the file's number convention. Returns a finite number or null. */
export function parseAmount(raw, conv) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/[\s\u00a0]/g, ''); if (s === '') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace(/'/g, '');
  const dec = conv === 'comma' ? ',' : '.', grp = dec === ',' ? '.' : ',';
  const di = s.lastIndexOf(dec);
  let intPart = di >= 0 ? s.slice(0, di) : s, frac = di >= 0 ? s.slice(di + 1) : '';
  if (frac !== '' && !/^\d+$/.test(frac)) return null;
  if (intPart.includes(dec)) return null;
  const gre = grp === '.' ? '\\.' : ',';
  if (!(/^\d+$/.test(intPart) || new RegExp('^\\d{1,3}(?:' + gre + '\\d{3})+$').test(intPart) || (intPart === '' && frac !== ''))) return null;
  intPart = intPart.split(grp).join('');
  const n = Number((intPart || '0') + (frac ? '.' + frac : ''));
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

/** Dimensions and weights never have thousands separators: a single . or , is the decimal mark, whichever the file uses. */
export function parseLoose(raw) { const s = String(raw ?? '').trim(); if (!/^\d+(?:[.,]\d{1,6})?$/.test(s)) return null; const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : null; }

/** Picks the number convention of a whole file from its amount column. */
export function detectConvention(values) {
  let comma = 0, dot = 0;
  for (const v of values) { const s = String(v ?? '').trim(); if (/^[-(]?\d[\d.]*,\d{1,2}\)?-?$/.test(s)) comma++; else if (/^[-(]?\d[\d,]*\.\d{1,2}\)?-?$/.test(s)) dot++; }
  return comma > dot ? 'comma' : 'dot';
}
