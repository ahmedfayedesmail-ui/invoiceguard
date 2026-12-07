// No personal identifiers in the tree. The operator's name, surname, city and country never appear in a file that ships, is
// committed, or is handed to a reviewer: the repo is shared, and a doc that names the person behind the product is a
// disclosure, not a note. Every tracked file is read, whatever its extension (tsv, csv, svg, toml, ts, .env, Dockerfile);
// only a file with a NUL byte (binary) is skipped.
// Allowed by name: the Amazon store list in the schema data and the bundled engine build (the country, as data). The repository
// handle is allowed nowhere: the two repo-URL lines that used to carry it (a README badge and a research-corpus source string) were
// scrubbed at round 7, and the allowlist below is empty on purpose. A new line carrying it fails like any other.
//
// WHAT THIS TEST DOES NOT BUY. The patterns are assembled from fragments so the file does not fail on itself, and that means
// anyone holding this tree can reassemble the handle in a minute. The tree is therefore source-only: nothing in it is published,
// and this scanner proves the tree is clean, not that the product is. The control that matters is the same scanner run over the
// built artifact (tools/scan-artifact.mjs, wired into tools/gate.mjs with --artifact), because the artifact is what a reader or a
// customer actually receives. If a public source tree is ever needed, the patterns move to an untracked local file and this test
// fails closed without it. That is not built now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DATA_ONLY, HANDLE, HANDLE_LINES, NAME_RES, CITY_RE, COUNTRY_RE, BRAND_EMAILS, scan } from '../../tools/lib/personal-names.mjs';
import { resolveRepoFile, missingFileReason } from '../support/repo-file.mjs';

const REPO = execFileSync('git', ['-C', fileURLToPath(new URL('../../', import.meta.url)), 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const tracked = () => execFileSync('git', ['-C', REPO, 'ls-files'], { encoding: 'utf8' }).split('\n').filter((f) => f && !f.includes('node_modules/'));

test('no tracked file, of any type, names the operator, his surname, his city, or his country', () => {
  const files = tracked();
  const { bad, checked } = scan(REPO, files);
  assert.ok(checked > 500, 'expected the scan to cover the whole tree, covered ' + checked);
  assert.deepEqual(bad, [], 'these tracked files carry a personal identifier:\n' + bad.join('\n'));
});

test('the scanner catches planted identifiers in csv, svg, tsv, toml, env and extensionless files, and skips binary', () => {
  const dir = mkdtempSync(tmpdir() + '/nopn-');
  mkdirSync(dir + '/sub');
  const N = 'Ah' + 'med', S = 'Fa' + 'yed';
  const planted = {
    'a.csv': `x,y\n1,${N}\n`, 'b.svg': `<svg><text>${S}</text></svg>`, 'sub/Dockerfile': `FROM node\n# maintainer ${N}_F\n`,
    'c.tsv': 'k\t' + 'Ah' + 'mad\n', 'd.toml': `owner = "${N}${S}"\n`, '.env': `USER=${S.toLowerCase()}\n`, 'e.ts': 'const c = "Cai' + 'ro";\n',
    'f.txt': '\u0623\u062d\u0645\u062f\n',
  };
  for (const [k, v] of Object.entries(planted)) writeFileSync(dir + '/' + k, v);
  writeFileSync(dir + '/bin.dat', Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(N)]));
  writeFileSync(dir + '/clean.csv', 'a,b\n1,2\n');
  const { bad } = scan(dir, [...Object.keys(planted), 'bin.dat', 'clean.csv']);
  for (const k of Object.keys(planted)) assert.ok(bad.some((b) => b.startsWith(k + ':')), k + ' was not caught');
  assert.ok(!bad.some((b) => b.startsWith('bin.dat')), 'a binary file should be skipped');
  assert.ok(!bad.some((b) => b.startsWith('clean.csv')), 'a clean file should pass');
});

test('the city is caught in any casing, and the graphics library is not: slash and letter exclusions only', () => {
  const dir = mkdtempSync(tmpdir() + '/nopn-');
  // Fragmented so this file, which is scanned by itself, does not carry the token it plants.
  const lib = 'Needs a Python runtime and Pango/' + 'cai' + 'ro (pango absent on this box).\npy' + 'cai' + 'ro is also absent.\n';
  writeFileSync(dir + '/lib.md', lib);
  writeFileSync(dir + '/place.md', 'the office in Cai' + 'ro closed early\n');
  writeFileSync(dir + '/lower.md', '// a note: he lives in cai' + 'ro now\n');
  writeFileSync(dir + '/hyphen.md', 'a cai' + 'ro-based office\n');
  const { bad } = scan(dir, ['lib.md', 'place.md', 'lower.md', 'hyphen.md']);
  assert.deepEqual(bad, ['place.md: a city', 'lower.md: a city', 'hyphen.md: a city'], 'the library name was flagged, or a real mention was missed');
});

test('a phone number in any form people type is caught, and so is any address at a personal domain', () => {
  const dir = mkdtempSync(tmpdir() + '/nopn-');
  const core = ['1018', '4573', '34'].join('');
  // Every value below is written in pieces so this file, which is scanned by itself, does not carry what it plants.
  writeFileSync(dir + '/e164.md', '+20' + core + '\n');
  writeFileSync(dir + '/local.md', '0' + core + '\n');
  writeFileSync(dir + '/spaced.md', 'call 0101 84' + '5 7334\n');
  writeFileSync(dir + '/dashed.csv', 'x,0101-84' + '5-7334\n');
  writeFileSync(dir + '/dotted.md', '0101.84' + '5.7334\n');
  writeFileSync(dir + '/mail.md', 'write to someone@' + 'gm' + 'ail.com\n');
  writeFileSync(dir + '/brand.md', BRAND_EMAILS[0].address + '\n');
  writeFileSync(dir + '/clean2.md', 'nothing here but 12345 and a date 2026-12-06\n');
  const files = ['e164.md', 'local.md', 'spaced.md', 'dashed.csv', 'dotted.md', 'mail.md', 'brand.md', 'clean2.md'];
  const { bad } = scan(dir, files);
  assert.deepEqual(bad, [
    'e164.md: a phone number', 'local.md: a phone number', 'spaced.md: a phone number',
    'dashed.csv: a phone number', 'dotted.md: a phone number', 'mail.md: a personal email address',
  ], 'a number form was missed, or the brand address or a clean file was flagged');
});

test('every brand address on the allowlist is still needed: it is still in the file it names', (t) => {
  for (const e of BRAND_EMAILS) {
    const p = resolveRepoFile(e.file); if (!p) return t.skip(missingFileReason(e.file));
    const text = readFileSync(p, 'utf8');
    assert.ok(text.includes(e.address), `${e.address} is no longer in ${e.file}; drop the allowlist entry`);
  }
});

test('the handle allowlist covers exactly the listed lines: the same handle on another line or in another file still fails', (t) => {
  const dir = mkdtempSync(tmpdir() + '/nopn-');
  writeFileSync(dir + '/README.md', `ok\nok\nsee github.com/${HANDLE}/x\nsee github.com/${HANDLE}/x\n`);
  writeFileSync(dir + '/other.md', `ok\nok\nsee github.com/${HANDLE}/x\n`);
  const { bad } = scan(dir, ['README.md', 'other.md']);
  assert.deepEqual(bad, ['README.md: a personal name', 'other.md: a personal name']);
  const lines = readFileSync(dir + '/README.md', 'utf8').split('\n');
  assert.ok(lines[2].includes(HANDLE));
  const only3 = scan(dir, ['README.md'], { handleLines: new Set(['README.md:3', 'README.md:4']) });
  assert.deepEqual(only3.bad, []);
  for (const e of HANDLE_LINES) {
    const [f, n] = e.split(':');
    const p = resolveRepoFile(f); if (!p) return t.skip(missingFileReason(f));
    assert.ok(readFileSync(p, 'utf8').split('\n')[Number(n) - 1].includes(HANDLE), `${e} no longer holds the handle; drop the entry`);
  }
});

test('the data allowlist is only for the country as data, and each entry still has to be there for that reason', (t) => {
  for (const rel of DATA_ONLY) {
    const p = resolveRepoFile(rel); if (!p) return t.skip(missingFileReason(rel));
    const text = readFileSync(p, 'utf8');
    assert.match(text, new RegExp('Eg' + 'ypt', 'i'), `${rel} is allowlisted for a marketplace or script name; if that is gone, drop the entry`);
    assert.ok(!NAME_RES.some((re) => re.test(text)) && !CITY_RE.test(text), `${rel} may carry the country as data, never a name or the city`);
  }
});
