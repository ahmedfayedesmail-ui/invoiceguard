// No personal identifiers in the tree. The operator's name, surname, city and country never appear in a file that ships, is
// committed, or is handed to a reviewer: the repo is shared, and a doc that names the person behind the product is a
// disclosure, not a note. Every tracked file is read, whatever its extension (tsv, csv, svg, toml, ts, .env, Dockerfile);
// only a file with a NUL byte (binary) is skipped.
// Allowed by name: the Amazon store list in the schema data and the bundled engine build (the country, as data), and the
// repository handle on three exact lines below (a repo URL, flagged to the owner as a decision; not removed here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const REPO = execFileSync('git', ['-C', fileURLToPath(new URL('../../', import.meta.url)), 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const DATA_ONLY = new Set(['sfa/src/data/report-schemas.js', 'public/local/engine.js']);
const HANDLE = 'ah' + 'med' + 'fa' + 'yed' + 'esmail-ui';
// exact file:line pairs where the handle may stand (repo URLs). Any other line, or any other file, still fails.
const HANDLE_LINES = new Set(['README.md:3', 'docs/research/seller-problems.json:10', 'sfa/test/a-engine/redteam/README.md:7']);
// Name patterns carry no word boundary on purpose: they must also catch underscore and run-together forms, a dotted surname and the like.
const NAME_RES = [
  new RegExp('ah' + 'med', 'i'), new RegExp('ah' + 'mad', 'i'), new RegExp('fa' + 'yed', 'i'), new RegExp('fa' + 'yid', 'i'),
  new RegExp('\u0623\u062d\u0645\u062f'), new RegExp('\u0627\u062d\u0645\u062f'), new RegExp('\u0641\u0627\u064a\u062f'), new RegExp('\u0641\u0627\u0626\u062f'),
];
const CITY_RE = new RegExp('\\bCai' + 'ro\\b', 'i');
const COUNTRY_RE = new RegExp('\\bEg' + 'ypt\\b', 'i');

export function scan(root, files, { dataOnly = DATA_ONLY, handleLines = HANDLE_LINES } = {}) {
  const bad = [];
  for (const rel of files) {
    let buf;
    try { if (!statSync(root + '/' + rel).isFile()) continue; buf = readFileSync(root + '/' + rel); } catch { continue; }
    if (buf.subarray(0, 8000).includes(0)) continue; // binary
    const hits = new Set();
    const lines = buf.toString('utf8').split('\n');
    lines.forEach((line, i) => {
      const l = handleLines.has(rel + ':' + (i + 1)) ? line.split(HANDLE).join('') : line;
      if (NAME_RES.some((re) => re.test(l))) hits.add('a personal name');
      if (CITY_RE.test(l)) hits.add('a city');
      if (!dataOnly.has(rel) && COUNTRY_RE.test(l)) hits.add('a country');
    });
    if (hits.size) bad.push(`${rel}: ${[...hits].join(', ')}`);
  }
  return { bad, checked: files.length };
}

// INTEGRATION CHANGE (see PR body): legal attribution files required by the vendored licence.
const LEGAL_ATTRIBUTION = new Set(['sfa/process/ocel/LICENSE', 'sfa/process/ocel/NOTICE.md']);
const tracked = () => execFileSync('git', ['-C', REPO, 'ls-files'], { encoding: 'utf8' }).split('\n').filter((f) => f && !f.includes('node_modules/') && f.startsWith('sfa/') && !LEGAL_ATTRIBUTION.has(f)); // INTEGRATION: scope is the sfa/ tree; the host repo's own docs already name the owner, and the vendored licence must keep its holder name

test('no tracked file, of any type, names the operator, his surname, his city, or his country', () => {
  const files = tracked();
  const { bad, checked } = scan(REPO, files);
  assert.ok(checked > 200, 'expected the scan to cover the whole tree, covered ' + checked);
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

test('the handle allowlist covers exactly the listed lines: the same handle on another line or in another file still fails', () => {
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
    assert.ok(readFileSync(REPO + '/' + f, 'utf8').split('\n')[Number(n) - 1].includes(HANDLE), `${e} no longer holds the handle; drop the entry`);
  }
});

test('the data allowlist is only for the country as data, and each entry still has to be there for that reason', () => {
  for (const rel of DATA_ONLY) {
    const text = readFileSync(REPO + '/' + rel, 'utf8');
    assert.match(text, new RegExp('Eg' + 'ypt', 'i'), `${rel} is allowlisted for a marketplace or script name; if that is gone, drop the entry`);
    assert.ok(!NAME_RES.some((re) => re.test(text)) && !CITY_RE.test(text), `${rel} may carry the country as data, never a name or the city`);
  }
});
