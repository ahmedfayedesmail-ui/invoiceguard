// The files a run checked, kept so a confirmation can put them in front of the engine again - and the check that makes a kept copy
// trustworthy: every file is compared with the hash the report recorded for that run before the engine sees it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { keepRunFiles, readRunFiles, runFilesDir } from '../../src/server/run-files.js';

const sha = (s) => createHash('sha256').update(Buffer.from(s)).digest('hex');
const A = 'a,1,10.00\n'; const B = 'b,1,20.00\n';
const inputs = [{ source: 'settlement', fileName: 'settlement-1.txt', sha256: sha(A) }, { source: 'settlement', fileName: 'settlement-2.txt', sha256: sha(B) }];

const kept = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-runfiles-'));
  const r = keepRunFiles(dir, 'org1', 'c1', 'run-0123456789abcdef', inputs, [Buffer.from(A), Buffer.from(B)]);
  return { dir, r };
};

test('RUNFILES-1 the files a run checked come back in order, and every one matches the hash the record holds', () => {
  const { dir, r } = kept();
  assert.equal(r.files.length, 2);
  assert.equal(r.dir, runFilesDir(dir, 'org1', 'c1', 'run-0123456789abcdef'));
  const back = readRunFiles(dir, 'org1', 'c1', 'run-0123456789abcdef', inputs);
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.files.map((f) => f.bytes.toString()), [A, B]);
  assert.deepEqual(back.files.map((f) => f.sha256), [sha(A), sha(B)]);
});

test('RUNFILES-2 one byte changed and the re-run does not happen: the mismatch is named and no bytes come back', () => {
  const { dir, r } = kept();
  // One byte changed in the kept copy, and the report still holds the hash of what was checked.
  writeFileSync(join(r.dir, r.files[1].name), Buffer.from('b,1,20.01\n'));
  const back = readRunFiles(dir, 'org1', 'c1', 'run-0123456789abcdef', inputs);
  assert.equal(back.ok, false);
  assert.equal(back.code, 'RUN_FILE_CHANGED');
  assert.match(back.message, /settlement-2\.txt/, 'the refusal does not name the file that changed');
  assert.match(back.message, /stays held/, 'the refusal does not say the figure stays held');
  assert.equal(back.files, undefined, 'a refused re-run handed back bytes');
});

test('RUNFILES-3 a deleted file refuses the re-run instead of running over what is left', () => {
  const { dir, r } = kept();
  rmSync(join(r.dir, r.files[0].name));
  const back = readRunFiles(dir, 'org1', 'c1', 'run-0123456789abcdef', inputs);
  assert.equal(back.ok, false);
  assert.equal(back.code, 'RUN_FILE_MISSING');
  assert.match(back.message, /settlement-1\.txt/);
  assert.equal(back.files, undefined);
});

test('RUNFILES-4 a run id or client that reshapes to the same directory cannot reach another run\'s files', () => {
  const { dir } = kept();
  // The path is built from re-shaped names, so a run id carrying a path separator cannot walk out of the run's own directory.
  const evil = readRunFiles(dir, 'org1', 'c1', '../../../../etc', inputs);
  assert.equal(evil.ok, false);
  assert.equal(evil.code, 'RUN_FILE_MISSING');
  assert.ok(runFilesDir(dir, 'org1', 'c1', '../../..').startsWith(join(dir, 'runs')), 'the run directory escaped the data directory');
});
