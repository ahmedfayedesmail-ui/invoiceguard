// A store-only ZIP writer and reader in plain JS: no dependency, no compression, no clock.
// Store-only is deliberate: the bytes of every export file are exactly the bytes that were
// hashed for the MANIFEST, so a reader can check them without unpacking anything.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const enc = new TextEncoder();
const dec = new TextDecoder();
const utf8 = (s) => enc.encode(String(s));

/** DOS date/time from a Date (UTC), clamped to the range ZIP can store. Fixed 1980-01-01 if none. */
function dosStamp(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(Date.UTC(1980, 0, 1));
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  const time = ((d.getUTCHours() & 31) << 11) | ((d.getUTCMinutes() & 63) << 5) | ((d.getUTCSeconds() >> 1) & 31);
  const day = (((year - 1980) & 127) << 9) | (((d.getUTCMonth() + 1) & 15) << 5) | (d.getUTCDate() & 31);
  return { time, day };
}

/**
 * entries: [{ name, bytes: Uint8Array }] in the order they should appear.
 * opts.date: the Date to stamp (pass the export's generatedAt); never read from the clock here.
 */
export function zipStore(entries, opts = {}) {
  const { time, day } = dosStamp(opts.date);
  const locals = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = utf8(e.name);
    const data = e.bytes instanceof Uint8Array ? e.bytes : utf8(String(e.bytes ?? ''));
    const crc = crc32(data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); lv.setUint16(10, time, true); lv.setUint16(12, day, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
    lh.set(name, 30);
    locals.push(lh, data);

    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, time, true); cv.setUint16(14, day, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
  ev.setUint16(8, central.length, true); ev.setUint16(10, central.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of [...locals, ...central, eocd]) { out.set(part, p); p += part.length; }
  return out;
}

export class ZipFormatError extends Error {
  constructor(code, message) { super(message); this.name = 'ZipFormatError'; this.code = code; }
}
const refuse = (code, message) => { throw new ZipFormatError(code, message); };
/** Most entries a store-only zip may hold here. Sized from the .sfaws design: 200 clients x (client.json + 3 retained periods x 2 + 2 logs) is about 1,800, with room for 6 retained periods (3,000). */
export const ZIP_MAX_ENTRIES = 4096;
export const ZIP_MAX_NAME_BYTES = 240;
const strictDec = new TextDecoder('utf-8', { fatal: true });

/** Entry names are plain relative paths: no '..' or '.', no leading slash, no backslash or drive letter, no control characters, no empty parts. */
export function safeEntryName(name) {
  if (typeof name !== 'string' || name.length === 0 || name[0] === '/' || name.includes('\\')) return false;
  if (name.length > 1 && name[1] === ':') return false; // drive letter
  for (let i = 0; i < name.length; i++) { const c = name.charCodeAt(i); if (c < 32 || c === 127) return false; }
  return !name.split('/').some((p) => p === '..' || p === '.' || p === '');
}
const collideKey = (name) => name.normalize('NFC').toLowerCase();

/**
 * Index of a store-only zip without reading any entry data: Map name -> { name, offset (of the data), size, crc }.
 * Strict by design: the file must be exactly local records, then the central directory, then the end record, with nothing before, between or after;
 * every directory entry must describe its own local record. Anything else is refused with a plain sentence, never repaired.
 */
export function indexZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const NOT = 'This is not a zip file.';
  if (b.length < 22) refuse('NOT_ZIP', NOT);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // The end record is the last 22+comment bytes. A fake end record inside a comment is ignored because a real one must also agree
  // with the directory it points to and end exactly at the end of the file.
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) !== 0x06054b50) continue;
    if (i + 22 + dv.getUint16(i + 20, true) !== b.length) continue;
    const off = dv.getUint32(i + 16, true), size = dv.getUint32(i + 12, true);
    if (off + size !== i) continue;
    eocd = i; break;
  }
  if (eocd < 0) refuse('NOT_ZIP', 'This is not a zip file, or it is damaged: the end record is missing, damaged, or followed by extra bytes.');
  if (dv.getUint16(eocd + 4, true) !== 0 || dv.getUint16(eocd + 6, true) !== 0 || dv.getUint16(eocd + 8, true) !== dv.getUint16(eocd + 10, true)) refuse('UNSUPPORTED', 'This zip spans several disks, which is not supported.');
  const count = dv.getUint16(eocd + 10, true);
  const cdOff = dv.getUint32(eocd + 16, true);
  if (count > ZIP_MAX_ENTRIES) refuse('TOO_MANY_ENTRIES', `This zip lists ${count} entries; the limit is ${ZIP_MAX_ENTRIES}.`);
  const out = new Map(); const seen = new Set(); const spans = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || dv.getUint32(p, true) !== 0x02014b50) refuse('DAMAGED', 'This zip is damaged: a directory entry is unreadable or the directory lists fewer entries than it holds.');
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    if (nameLen > ZIP_MAX_NAME_BYTES || p + 46 + nameLen + extraLen + commentLen > eocd) refuse('DAMAGED', 'This zip is damaged: a directory entry runs past the directory.');
    let name; try { name = strictDec.decode(b.subarray(p + 46, p + 46 + nameLen)); } catch { refuse('BAD_NAME', 'This zip has an entry name that is not valid text, so it cannot be trusted.'); }
    if (!safeEntryName(name)) refuse('BAD_NAME', 'This zip has an entry name that is not allowed (a path that leaves the folder, an absolute path, or hidden characters).');
    const key = collideKey(name);
    if (seen.has(key)) refuse('DUPLICATE', 'This zip lists two entries with the same name (or names that differ only by letter case), so a later one could replace an earlier one.');
    seen.add(key);
    if (flags & 1) refuse('PROTECTED', `${name} is marked as password-protected; this reader does not read protected entries.`);
    if (method !== 0) refuse('COMPRESSED', `${name} is compressed; this reader only reads stored entries`);
    if (csize !== usize || csize === 0xffffffff || localOff === 0xffffffff) refuse('DAMAGED', `This zip is damaged: the sizes of ${name} disagree.`);
    if (localOff + 30 > cdOff || dv.getUint32(localOff, true) !== 0x04034b50) refuse('DAMAGED', `This zip is damaged: the record for ${name} is missing.`);
    const lNameLen = dv.getUint16(localOff + 26, true), lExtraLen = dv.getUint16(localOff + 28, true);
    const lName = b.subarray(localOff + 30, localOff + 30 + lNameLen);
    if (lNameLen !== nameLen || localOff + 30 + lNameLen > cdOff || lName.some((v, k) => v !== b[p + 46 + k])) refuse('MISMATCH', `This zip is inconsistent: the directory and the record disagree about the name of ${name}.`);
    if (!(dv.getUint16(localOff + 6, true) & 8) && (dv.getUint32(localOff + 14, true) !== crc || dv.getUint32(localOff + 18, true) !== csize)) refuse('MISMATCH', `This zip is inconsistent: the directory and the record disagree about ${name}.`);
    const start = localOff + 30 + lNameLen + lExtraLen;
    if (start + csize > cdOff) refuse('DAMAGED', `This zip is damaged: ${name} runs past the end of the data.`);
    spans.push([localOff, start + csize]);
    out.set(name, { name, offset: start, size: csize, crc });
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (p !== eocd) refuse('DAMAGED', 'This zip is damaged: the directory lists fewer entries than it holds.');
  spans.sort((a, c) => a[0] - c[0]);
  let at = 0;
  for (const [s0, s1] of spans) { if (s0 !== at) refuse('OVERLAP', 'This zip is inconsistent: two entries share data, or there are bytes the directory does not account for.'); at = s1; }
  if (at !== cdOff) refuse('DAMAGED', 'This zip is inconsistent: there are bytes the directory does not account for.');
  return out;
}

/** The bytes of one indexed entry, checked against its stored checksum. A view into the archive, not a copy. */
export function readEntry(bytes, desc) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const data = b.subarray(desc.offset, desc.offset + desc.size);
  if (crc32(data) !== desc.crc) refuse('CHECKSUM', `${desc.name} does not match its stored checksum`);
  return data;
}

/** Reads a store-only ZIP back: [{ name, bytes, crc, method }]. Throws ZipFormatError (a plain Error) on anything it cannot read. */
export function readZip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return [...indexZip(b).values()].map((d) => ({ name: d.name, bytes: readEntry(b, d), crc: d.crc, method: 0 }));
}
