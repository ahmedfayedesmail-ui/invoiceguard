// Zip reader for uploaded settlement downloads. No dependency: the container is parsed here and inflating uses the browser's built-in DecompressionStream (also in Node 18+).
// Security surface. Every limit is checked BEFORE the work it guards, and sizes the archive claims are never trusted: inflating is counted byte by byte and stopped at the cap.
// Anything that looks hostile refuses the WHOLE archive with a plain sentence; nothing is half-opened.
import { LIMITS } from './settlement.js';

export const ARCHIVE_LIMITS = { maxArchiveBytes: LIMITS.maxBytes, maxEntries: 200, maxFiles: 20, maxEntryBytes: LIMITS.maxBytes, maxTotalBytes: 120e6 };
const ACCEPT = /\.(txt|tsv|csv|tab)$/i;
const MB = (n) => (n / 1e6).toFixed(0);
const refuse = (error, message) => ({ ok: false, error, message });
const NOTHING = ' Nothing was opened.';

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

/** True when the bytes start like a zip file (local header, or an empty archive). */
export const looksLikeZip = (b) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4B && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));

/** A path inside the archive that could leave the folder it is unpacked into. */
export function unsafePath(name) {
  if (name.includes('\u0000') || name.includes('\\')) return true;
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;
  return name.split('/').some((s) => s === '..');
}

async function inflateCapped(data, expected, cap) {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter(); const rd = ds.readable.getReader();
  const out = []; let n = 0; let over = false; let bad = false;
  const feed = (async () => { try { await w.write(data); await w.close(); } catch { bad = true; } })();
  try {
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      n += value.length;
      if (n > cap || n > expected) { over = true; await rd.cancel().catch(() => {}); break; }
      out.push(value);
    }
  } catch { bad = true; }
  await feed.catch(() => {});
  if (over) return { over: true };
  if (bad) return { bad: true };
  const u = new Uint8Array(n); let o = 0; for (const c of out) { u.set(c, o); o += c.length; }
  return { bytes: u };
}

/**
 * readZip(bytes, opts) -> { ok:true, entries:[{ name, bytes }], skipped:[{ name, why }] } | { ok:false, error, message }.
 * Accepted: .txt .tsv .csv .tab files, stored or deflated. Everything else is listed in skipped with a plain reason and never opened.
 */
export async function readZip(input, opts = {}) {
  const L = { ...ARCHIVE_LIMITS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) };
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (b.length > L.maxArchiveBytes) return refuse('ARCHIVE_TOO_LARGE', `This zip file is ${MB(b.length)} MB. The limit is ${MB(L.maxArchiveBytes)} MB.${NOTHING} Add the report files inside it in smaller groups, or unzip it yourself and add the report you need.`);
  const dv = new DataView(b.buffer, b.byteOffset, b.length);
  const damaged = refuse('ARCHIVE_DAMAGED', `This zip file is damaged or is not a normal zip file.${NOTHING} Download the report again, or unzip it yourself and add the report file.`);
  // end-of-archive record: the last one whose comment length lands exactly on the end of the file
  let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054B50 && i + 22 + dv.getUint16(i + 20, true) === b.length) { e = i; break; }
  if (e < 0) return damaged;
  const disk = dv.getUint16(e + 4, true), cdDisk = dv.getUint16(e + 6, true), nThis = dv.getUint16(e + 8, true), n = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
  if (n === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF) return refuse('ARCHIVE_UNSUPPORTED', `This zip file uses the extra-large zip format, which we do not read.${NOTHING} Unzip it yourself and add the report file.`);
  if (disk !== 0 || cdDisk !== 0 || nThis !== n) return refuse('ARCHIVE_UNSUPPORTED', `This zip file is split over several parts, which we do not read.${NOTHING} Put the parts together and unzip it yourself, then add the report file.`);
  if (n > L.maxEntries) return refuse('ARCHIVE_TOO_MANY', `This zip file holds ${n} items. The limit is ${L.maxEntries}.${NOTHING} Add the report files on their own.`);
  if (cdOff + cdSize > e) return damaged;
  const dec = new TextDecoder('utf-8');
  const ents = []; let p = cdOff;
  for (let i = 0; i < n; i++) {
    if (p + 46 > e || dv.getUint32(p, true) !== 0x02014B50) return damaged;
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    if (p + 46 + nl + xl + cl > e) return damaged;
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    ents.push({ name, flags, method, crc, csize, usize, off }); p += 46 + nl + xl + cl;
  }
  const seen = new Set();
  for (const x of ents) {
    if (unsafePath(x.name)) return refuse('ARCHIVE_UNSAFE_PATH', `This zip file contains an item whose name tries to reach outside its own folder.${NOTHING} Do not open it. Ask the sender for a new copy, or download the report again.`);
    if (seen.has(x.name)) return refuse('ARCHIVE_DUPLICATE_NAME', `This zip file contains two items with the same name, so it is not clear which one is the real report.${NOTHING} Ask the sender for a new copy.`);
    seen.add(x.name);
  }
  const entries = [], skipped = []; let total = 0;
  for (const x of ents) {
    if (x.name.endsWith('/')) continue;
    const base = x.name.split('/').pop();
    if (x.name.startsWith('__MACOSX/') || base === '.DS_Store' || base.startsWith('._')) { skipped.push({ name: x.name, why: 'a hidden file added by the computer that made the zip, not a report' }); continue; }
    if (/\.zip$/i.test(base)) { skipped.push({ name: x.name, why: 'a zip file inside the zip file is not opened' }); continue; }
    if (!ACCEPT.test(base)) { skipped.push({ name: x.name, why: 'not a report file we read (we read .txt, .tsv and .csv files)' }); continue; }
    if (x.flags & 1) return refuse('ARCHIVE_ENCRYPTED', `This zip file is password protected, so it cannot be read.${NOTHING} Unzip it yourself with the password and add the report file.`);
    if (x.method !== 0 && x.method !== 8) return refuse('ARCHIVE_UNSUPPORTED', `This zip file uses a way of compressing that we do not read.${NOTHING} Unzip it yourself and add the report file.`);
    if (x.csize === 0xFFFFFFFF || x.usize === 0xFFFFFFFF) return refuse('ARCHIVE_UNSUPPORTED', `This zip file uses the extra-large zip format, which we do not read.${NOTHING} Unzip it yourself and add the report file.`);
    if (entries.length >= L.maxFiles) return refuse('ARCHIVE_TOO_MANY_FILES', `This zip file holds more than ${L.maxFiles} report files.${NOTHING} Add them in smaller groups.`);
    // size checks use what the archive CLAIMS, before any inflating, and again on the real bytes afterwards
    if (x.usize > L.maxEntryBytes) return refuse('ARCHIVE_ENTRY_TOO_LARGE', `A file inside this zip would unpack to ${MB(x.usize)} MB. The limit is ${MB(L.maxEntryBytes)} MB per file.${NOTHING} A single report over that limit cannot be read here, and a one-month report has no smaller date range to split into: split it by marketplace, or add the other report files on their own.`);
    if (total + x.usize > L.maxTotalBytes) return refuse('ARCHIVE_TOO_LARGE_UNPACKED', `This zip file would unpack to more than ${MB(L.maxTotalBytes)} MB in total, which is more than we read.${NOTHING} Add the report files in smaller groups.`);
    // local header must agree with the directory entry
    if (x.off + 30 > e || dv.getUint32(x.off, true) !== 0x04034B50) return damaged;
    const lnl = dv.getUint16(x.off + 26, true), lxl = dv.getUint16(x.off + 28, true); const ds = x.off + 30 + lnl + lxl;
    if (ds + x.csize > cdOff || dec.decode(b.subarray(x.off + 30, x.off + 30 + lnl)) !== x.name) return damaged;
    const raw = b.subarray(ds, ds + x.csize);
    let out;
    if (x.method === 0) { if (x.csize !== x.usize) return damaged; out = raw.slice(); }
    else {
      const r = await inflateCapped(raw, x.usize, L.maxEntryBytes);
      if (r.over) return refuse('ARCHIVE_ENTRY_SIZE_LIE', `A file inside this zip unpacks to more than the size the zip says it has. That can be a damaged file or an attempt to fill the computer's memory.${NOTHING} Do not open it. Ask the sender for a new copy.`);
      if (r.bad) return damaged;
      out = r.bytes;
    }
    if (out.length !== x.usize || crc32(out) !== x.crc) return refuse('ARCHIVE_DAMAGED', `A file inside this zip does not match its own checksum, so it was damaged or changed.${NOTHING} Download the report again.`);
    total += out.length; entries.push({ name: x.name, bytes: out });
  }
  return { ok: true, entries, skipped };
}

/**
 * zipClaimedSize(bytes) -> number | null. What the zip's own directory says its report files add up to once unpacked.
 * Nothing is inflated. null means the directory cannot be read; the reader then gives its own plain refusal.
 */
export function zipClaimedSize(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!looksLikeZip(b) || b.length < 22) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.length);
  let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054B50 && b.length === i + 22 + dv.getUint16(i + 20, true)) { e = i; break; }
  if (e < 0) return null;
  const n = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
  if (n === 0xFFFF || cdOff + cdSize > e) return null;
  const dec = new TextDecoder('utf-8'); let p = cdOff, total = 0;
  for (let i = 0; i < n; i++) {
    if (p + 46 > e || dv.getUint32(p, true) !== 0x02014B50) return null;
    const usize = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    if (p + 46 + nl + xl + cl > e) return null;
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl)); const base = name.split('/').pop();
    if (!name.endsWith('/') && !name.startsWith('__MACOSX/') && !base.startsWith('._') && base !== '.DS_Store' && !/\.zip$/i.test(base) && ACCEPT.test(base)) total += usize;
    p += 46 + nl + xl + cl;
  }
  return total;
}

/**
 * expandArchives(files) -> { ok, files, notes } | { ok:false, error, message, name }.
 * files: [{ name, bytes }]. A zip is replaced by the report files inside it (named "zip name / inner name"); every other file passes through unchanged and unopened.
 * One refused zip refuses the whole set: a partial set of reports would give a total that looks complete and is not. The total unpacked size is also capped across all zips.
 */
export async function expandArchives(files, opts = {}) {
  const out = []; const notes = []; const skipped = []; let total = 0; const L = { ...ARCHIVE_LIMITS, ...opts };
  for (const f of files) {
    const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
    if (!looksLikeZip(bytes)) { out.push(f); continue; }
    const r = await readZip(bytes, { ...opts, maxTotalBytes: L.maxTotalBytes - total });
    if (!r.ok) return { ...r, name: String(f.name ?? '').slice(0, 200) };
    if (!r.entries.length) return { ok: false, error: 'ARCHIVE_NO_REPORT', name: String(f.name ?? '').slice(0, 200), message: `This zip file has no report file we can read in it. We read .txt, .tsv and .csv files.${NOTHING}` };
    for (const en of r.entries) { total += en.bytes.length; out.push({ ...f, name: `${f.name} / ${en.name}`, bytes: en.bytes }); }
    for (const s of r.skipped) skipped.push({ name: `${f.name} / ${s.name}`, why: s.why });
    for (const s of r.skipped) notes.push(`${f.name} / ${s.name}: left out, ${s.why}.`);
    notes.push(`${f.name}: ${r.entries.length} report ${r.entries.length === 1 ? 'file was' : 'files were'} taken out of the zip.`);
  }
  return { ok: true, files: out, notes, skipped };
}
