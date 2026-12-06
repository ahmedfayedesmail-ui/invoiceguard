// Mutation manifest for the zip reader (Track B, item B3). Ids 4101+ so they cannot collide with other manifests.
// Run only these: mkdir -p /tmp/pa && cp tools/mutations/archive.mjs /tmp/pa/ && SFA_MUTATIONS_DIR=/tmp/pa SFA_TEST_DIRS=test/b-ingest node tools/mutate.mjs
const A = 'src/ingest/archive.js';
export default [
  { id: 4101, m: ['claimed size no longer checked before inflating', A, 'if (x.usize > L.maxEntryBytes) return refuse(', 'if (false) return refuse('] },
  { id: 4102, m: ['inflating no longer stopped at the claimed size', A, 'if (n > cap || n > expected) {', 'if (n > cap) {'] },
  { id: 4103, m: ['inflating no longer stopped at the cap or the claimed size', A, 'if (n > cap || n > expected) {', 'if (false) {'] },
  { id: 4104, m: ['total unpacked size no longer capped', A, 'if (total + x.usize > L.maxTotalBytes)', 'if (false)'] },
  { id: 4105, m: ['total cap not carried across several zips', A, 'maxTotalBytes: L.maxTotalBytes - total', 'maxTotalBytes: L.maxTotalBytes'] },
  { id: 4106, m: ['entry count no longer capped', A, 'if (n > L.maxEntries)', 'if (false)'] },
  { id: 4107, m: ['report file count no longer capped', A, 'if (entries.length >= L.maxFiles)', 'if (false)'] },
  { id: 4108, m: ['archive size no longer capped', A, 'if (b.length > L.maxArchiveBytes)', 'if (false)'] },
  { id: 4109, m: ['unsafe path no longer refused', A, 'if (unsafePath(x.name)) return refuse(', 'if (false) return refuse('] },
  { id: 4110, m: ['parent folder segment no longer unsafe', A, "return name.split('/').some((s) => s === '..');", 'return false;'] },
  { id: 4111, m: ['absolute path no longer unsafe', A, "if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;", ''] },
  { id: 4112, m: ['backslash or null no longer unsafe', A, "if (name.includes('\\u0000') || name.includes('\\\\')) return true;", ''] },
  { id: 4113, m: ['local name no longer compared with the directory name', A, '|| dec.decode(b.subarray(x.off + 30, x.off + 30 + lnl)) !== x.name', ''] },
  { id: 4114, m: ['checksum no longer verified', A, '|| crc32(out) !== x.crc', ''] },
  { id: 4115, m: ['unpacked length no longer verified', A, 'if (out.length !== x.usize', 'if (false'] },
  { id: 4116, m: ['encrypted entries no longer refused', A, 'if (x.flags & 1)', 'if (false)'] },
  { id: 4117, m: ['comment length no longer checked on the end record', A, '&& i + 22 + dv.getUint16(i + 20, true) === b.length)', '&& true)'] },
  { id: 4118, m: ['duplicate names no longer refused', A, 'if (seen.has(x.name))', 'if (false)'] },
  { id: 4119, m: ['extra-large format no longer refused', A, 'if (n === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF)', 'if (false)'] },
  { id: 4120, m: ['unknown compression method accepted', A, 'if (x.method !== 0 && x.method !== 8)', 'if (false)'] },
  { id: 4121, m: ['refusals stop saying nothing was opened', A, "const NOTHING = ' Nothing was opened.';", "const NOTHING = '';"] },
  { id: 4122, m: ['split archives no longer refused', A, 'if (disk !== 0 || cdDisk !== 0 || nThis !== n)', 'if (false)'] },
  { id: 4124, m: ['an archive with no report is accepted', A, 'if (!r.entries.length) return', 'if (false) return'] },
  { id: 4125, m: ['a refused zip no longer refuses the whole set', A, 'if (!r.ok) return { ...r,', 'if (!r.ok) continue; if (false) return { ...r,'] },
];
