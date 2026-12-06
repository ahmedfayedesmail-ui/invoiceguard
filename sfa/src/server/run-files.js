// The files a check ran on, kept beside its report so a later confirmation can put the same bytes in front of the engine again.
//
// WHY THIS EXISTS: a confirmation says "these files are the whole settlement", and only the engine may compute the figure that unlocks.
// The engine needs the files, and a run's report keeps their names and hashes but not their bytes. So the bytes are kept here, in the
// run's own directory, and they are never served: nothing under the data directory is, and the paths are built from a run id this
// module re-shapes rather than from anything a request sent.
//
// THE CHECK IS THE POINT: a kept copy can drift, and nothing would notice. Before the engine sees these files again, every one is
// checked against the sha256 the report recorded for that run. A missing file, or one byte changed, and the re-run does not happen:
// the caller refuses with the sentence this module returns and the figure stays held. There is no fallback and no reading of whatever
// happens to be on disk.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const safe = (s) => String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '_');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The directory a run's files are kept in. Built from the org, the client and the run id, each re-shaped to a safe name. */
export const runFilesDir = (dir, orgId, clientId, runId) => join(dir, 'runs', safe(orgId), safe(clientId), safe(runId));

/** The name a kept file is written under: the run's own neutral name, never a seller's file name. */
const nameFor = (input, i) => `${safe(input?.fileName ?? 'file-' + (i + 1))}.txt`;

/**
 * Keep the bytes a run was given. `inputs` is the run's own list ({ fileName, sha256, source }), and only the entries that carry a hash
 * are kept: a file the run could not hash is not a file anything may be re-run over.
 */
export function keepRunFiles(dir, orgId, clientId, runId, inputs, bytesByIndex) {
  const out = runFilesDir(dir, orgId, clientId, runId);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const kept = [];
  for (const [i, input] of (Array.isArray(inputs) ? inputs : []).entries()) {
    const bytes = bytesByIndex?.[i];
    if (!input?.sha256 || !bytes?.length) continue;
    const name = nameFor(input, i);
    writeFileSync(join(out, name), bytes, { mode: 0o600 });
    kept.push({ name, fileName: String(input.fileName ?? ''), sha256: String(input.sha256), source: String(input.source ?? 'settlement') });
  }
  return { dir: out, files: kept };
}

/**
 * Read a run's kept files back, checking every one against the hash the report recorded. Returns `{ ok: true, files }` in the order the
 * run had them, or `{ ok: false, code, message }` with a sentence a person can act on. Never returns partial bytes.
 */
export function readRunFiles(dir, orgId, clientId, runId, inputs) {
  const out = runFilesDir(dir, orgId, clientId, runId);
  const files = [];
  for (const [i, input] of (Array.isArray(inputs) ? inputs : []).entries()) {
    const name = nameFor(input, i);
    const label = String(input?.fileName ?? name);
    let bytes;
    try { bytes = readFileSync(join(out, name)); } catch { return { ok: false, code: 'RUN_FILE_MISSING', message: `The file this run checked (${label}) is no longer kept, so the check cannot be run again and nothing was unlocked. The figure stays held.` }; }
    const got = sha256(bytes);
    const want = String(input?.sha256 ?? '').toLowerCase();
    if (!want || got !== want) return { ok: false, code: 'RUN_FILE_CHANGED', message: `The file this run checked (${label}) is not the file it was: its contents no longer match the hash the record holds for this run (recorded ${want.slice(0, 12)}..., found ${got.slice(0, 12)}...), so the check was not run again and nothing was unlocked. The figure stays held.` };
    files.push({ name, fileName: label, source: String(input?.source ?? 'settlement'), sha256: got, bytes });
  }
  if (!files.length) return { ok: false, code: 'RUN_FILES_EMPTY', message: 'This run kept no files it can be re-run over, so nothing was unlocked and the figure stays held.' };
  return { ok: true, files };
}
