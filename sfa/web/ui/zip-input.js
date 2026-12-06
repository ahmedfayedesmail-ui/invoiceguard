// Zip files chosen in the settlement box. Kept out of app.js so it runs in Node tests. The page unpacks here, so everything after it (checks, run, evidence) sees plain report files.
import { looksLikeZip, zipClaimedSize, expandArchives } from '../../src/ingest/archive.js';
import { clean } from '../../src/report/text.js';
import { BUDGET } from '../../src/runtime/budget.js';
import { fmtBytes } from './dom.js';

const HELD_SENTENCE = 'Nothing was checked, and nothing was cut off silently.';
/** The ONE size refusal for a file box. Used for a plain file and for a zip (at its unpacked size), so the words cannot differ. */
export function tooBigError(name, size, cap = BUDGET.maxFileBytes) {
  const e = new Error(`${clean(name, 60)} is ${fmtBytes(size)}. The limit for this file is ${fmtBytes(cap)}. ${HELD_SENTENCE} Download a shorter date range, or split the report, and add it again.`);
  e.tooBig = true; return e;
}
/** files: File[]. Returns { files, skipped }: files has each zip replaced by the report files inside it; skipped lists what the zip held that was NOT read as a report, each with a plain reason, so the page can say so. Throws tooBigError BEFORE inflating anything when a zip would unpack over the limit. */
export async function unpackChosen(files, makeFile = (bytes, name) => new File([bytes], name)) {
  const out = []; const skipped = []; let claimedTotal = 0;
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    if (!looksLikeZip(head)) { out.push(f); continue; }
    if (f.size > BUDGET.maxFileBytes) throw tooBigError(f.name, f.size);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const claimed = zipClaimedSize(bytes);
    if (claimed != null) claimedTotal += claimed;
    if (claimedTotal > BUDGET.maxTotalBytes) throw tooBigError(f.name, claimedTotal, BUDGET.maxTotalBytes); // the file limit and the total limit are the same number today, so one check says it
    const r = await expandArchives([{ name: f.name, bytes }]);
    if (!r.ok) throw new Error(r.message);
    for (const x of r.files) out.push(makeFile(x.bytes, x.name));
    skipped.push(...r.skipped);
  }
  return { files: out, skipped };
}

/** What the person sees next to the file box for something in a zip that was not read: its name, and why. Never silent. */
export const skippedChip = (x) => ({ name: x.name, v: { title: 'Not read as a report', why: `This was in your zip file and was left out: ${x.why}.`, next: 'If it is a report, add it on its own. Nothing from it is in the check.' } });
