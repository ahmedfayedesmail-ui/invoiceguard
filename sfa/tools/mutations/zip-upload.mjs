// Mutation manifest for the zip upload path (Track B). Ids 4401+.
// Run: mkdir -p /tmp/pz && cp tools/mutations/zip-upload.mjs /tmp/pz/ && SFA_MUTATIONS_DIR=/tmp/pz SFA_TEST_DIRS=test/c-runtime node tools/mutate.mjs
const W = 'src/runtime/worker-core.js'; const B = 'src/runtime/budget.js';
export default [
  { id: 4401, m: ['zip budgeted at compressed size again', W, '{ name: f.name, unpackedBytes: c }', '{ name: f.name, unpackedBytes: u.length }'] },
  { id: 4402, m: ['zip budget check skipped before inflating', W, 'if (!pre.ok) {', 'if (false) {'] },
  { id: 4403, m: ['zip path not taken at all', W, 'if (files.some((f) => looksLikeZip(bytesOf(f)))) {', 'if (false) {'] },
  { id: 4404, m: ['budget ignores unpacked size', B, 'f.unpackedBytes ?? f.bytes?.byteLength', 'f.bytes?.byteLength'] },
  { id: 4405, m: ['refusal code changed from the existing one', W, "code: pre.code ?? 'OVER_BUDGET', message: pre.reason }); return; }\n      const ex", "code: 'ARCHIVE_TOO_LARGE_UNPACKED', message: pre.reason }); return; }\n      const ex"] },
  { id: 4406, m: ['unpacked reports no longer replace the zip', W, 'files = ex.files;', ''] },
];
