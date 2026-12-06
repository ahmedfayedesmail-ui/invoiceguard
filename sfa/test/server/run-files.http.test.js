// The directory a run's files are kept in is not reachable over HTTP: it is under the data directory, which is not the web root, and the
// router answers its own pages for anything else. A direct GET, and a GET that tries to walk out of the page path, are both refused and
// neither hands back a byte of a seller's file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../f-safety/helpers.js';

test('RUNFILES-5 the run directory is not reachable over HTTP, directly or by walking out of the page path', { timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-runhttp-'));
  const b = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  // A kept run file, with contents that must never come back over HTTP.
  const runDir = join(dir, 'runs', 'org1', 'c1', 'run-0123456789abcdef');
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'settlement-1.txt'), 'secret,seller,row\n');
  const proc = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const url = await new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('no URL: ' + out)), 30000); proc.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/\S+)/.exec(out); if (m) { clearTimeout(t); resolve(m[1]); } }); proc.on('exit', (c) => { clearTimeout(t); reject(new Error('serve exited ' + c + ': ' + out)); }); });
  try {
    for (const path of ['/runs/org1/c1/run-0123456789abcdef/settlement-1.txt', '/admin/../../runs/org1/c1/run-0123456789abcdef/settlement-1.txt', '/admin/%2e%2e/%2e%2e/runs/org1/c1/run-0123456789abcdef/settlement-1.txt']) {
      const r = await fetch(url + path, { redirect: 'manual' });
      assert.ok(r.status === 404 || r.status === 400 || r.status === 401 || r.status === 403, `${path} answered ${r.status}, not a refusal`);
      const body = await r.text();
      assert.doesNotMatch(body, /secret,seller,row/, `${path} handed back the contents of a kept run file`);
    }
  } finally { proc.kill('SIGTERM'); }
});
