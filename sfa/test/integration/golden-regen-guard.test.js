// The regenerating tool writes a provenance file that a later reader trusts to decide whether money moved. A provenance
// written without git is a provenance with null fields, and null is indistinguishable from a real one to anyone reading the
// file months later. So the tool must refuse: exit non-zero, write nothing. This test copies the tree without .git and runs
// the real tool there. It fails on a tool that writes anyway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, mkdirSync, readFileSync, symlinkSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('GF-R the regenerating tool refuses a tree without git, and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gf-nogit-'));
  try {
    for (const p of ['src', 'gen', 'corpus']) cpSync(join(root, p), join(dir, p), { recursive: true });
    mkdirSync(join(dir, 'tools'), { recursive: true });
    mkdirSync(join(dir, 'test', 'integration'), { recursive: true });
    for (const p of ['tools/regen-golden-figures.mjs', 'test/integration/golden-cases.js', 'test/integration/golden-figures.json', 'test/integration/golden-figures.provenance.json', 'package.json']) cpSync(join(root, p), join(dir, p));
    if (existsSync(join(root, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    assert.equal(existsSync(join(dir, '.git')), false, 'the copy must have no .git for this test to mean anything');

    const fixture = join(dir, 'test', 'integration', 'golden-figures.json');
    const prov = join(dir, 'test', 'integration', 'golden-figures.provenance.json');
    const fixtureBefore = readFileSync(fixture);
    const provBefore = readFileSync(prov);

    const r = spawnSync(process.execPath, ['tools/regen-golden-figures.mjs'], { cwd: dir, encoding: 'utf8' });

    assert.notEqual(r.status, 0, `the tool exited 0 without git, so it wrote a provenance nobody can check. stdout: ${r.stdout} stderr: ${r.stderr}`);
    assert.ok(String(r.stderr + r.stdout).trim().length > 0, 'the tool refused without saying why');
    assert.deepEqual(readFileSync(fixture), fixtureBefore, 'the fixture changed even though the tool refused');
    assert.deepEqual(readFileSync(prov), provBefore, 'the provenance file changed even though the tool refused');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The other direction: with git present the tool must still work, and the provenance must carry the real values. A guard that
// refuses everything is as useless as one that refuses nothing.
test('GF-R2 the regenerating tool runs and records real values inside a git checkout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gf-git-'));
  try {
    for (const p of ['src', 'gen', 'corpus']) cpSync(join(root, p), join(dir, p), { recursive: true });
    mkdirSync(join(dir, 'tools'), { recursive: true });
    mkdirSync(join(dir, 'test', 'integration'), { recursive: true });
    for (const p of ['tools/regen-golden-figures.mjs', 'test/integration/golden-cases.js', 'test/integration/golden-figures.json', 'test/integration/golden-figures.provenance.json', 'package.json']) cpSync(join(root, p), join(dir, p));
    if (existsSync(join(root, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    const g = (...a) => spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...a], { cwd: dir, encoding: 'utf8' });
    assert.equal(g('init', '-q').status, 0, 'git init failed');
    assert.equal(g('add', '-A').status, 0, 'git add failed');
    assert.equal(g('commit', '-qm', 'copy').status, 0, 'git commit failed');
    const head = g('rev-parse', 'HEAD').stdout.trim();

    const r = spawnSync(process.execPath, ['tools/regen-golden-figures.mjs'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, `the tool refused a real git checkout. stderr: ${r.stderr}`);
    const prov = JSON.parse(readFileSync(join(dir, 'test', 'integration', 'golden-figures.provenance.json'), 'utf8'));
    assert.equal(prov.generatedOnTopOf, head, 'the provenance does not name the commit it was generated on');
    assert.ok(prov.branch && prov.branch !== 'null', 'the provenance carries no branch');
    assert.equal(prov.moneyHashBefore, prov.moneyHashAfter, 'money moved while regenerating an unchanged tree');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
