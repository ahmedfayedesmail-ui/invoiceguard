// Mutation manifest for the zip seam in the page (Track B). Ids 4501+.
// Run: mkdir -p /tmp/pw && cp tools/mutations/zip-page.mjs /tmp/pw/ && SFA_TEST_EXCLUDE=<other e-web tests> SFA_MUTATIONS_DIR=/tmp/pw SFA_TEST_DIRS=test/e-web node tools/mutate.mjs   (needs Chrome and puppeteer-core)
const Z = 'web/ui/zip-input.js'; const A = 'web/app.js'; const H = 'web/index.html';
export default [
  { id: 4501, m: ['box no longer accepts a zip', H, 'accept=".txt,.tsv,.csv,.zip,', 'accept=".txt,.tsv,.csv,'] },
  { id: 4502, m: ['page no longer unpacks what was chosen', A, 'const unpacked = await unpackChosen(files); files = unpacked.files;', 'const unpacked = { files, skipped: [] };'] },
  { id: 4503, m: ['zip counted at compressed size, not unpacked size', Z, 'if (claimed != null) claimedTotal += claimed;', 'if (claimed != null) claimedTotal += f.size;'] },
  { id: 4504, m: ['unpacked size check removed (reader refuses later, in other words)', Z, 'if (claimedTotal > BUDGET.maxTotalBytes)', 'if (false)'] },
  { id: 4505, m: ['size refusal no longer marked as a size refusal', Z, 'e.tooBig = true; return e;', 'return e;'] },
  { id: 4506, m: ['copy no longer says a zip works', H, ' A zip file of report files works too.', ''] },
  { id: 4507, m: ['page no longer shows what the zip held that was not read', A, 'for (const x of unpacked.skipped) rejections.settle.push(skippedChip(x));', ''] },
  { id: 4508, m: ['unpack no longer reports left-out files', Z, 'skipped.push(...r.skipped);', ''] },
  { id: 4509, m: ['left-out file shown without its reason', Z, 'was left out: ${x.why}.', 'was left out.'] },
];
