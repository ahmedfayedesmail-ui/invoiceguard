// The one scanner for personal identifiers. It is shared by the tree test (test/f-safety/no-personal-names.test.js) and by
// the artifact scan that runs over anything built (tools/scan-artifact.mjs), so the tree and the artifact cannot be judged by
// two different lists.
//
// WHY THE PATTERNS ARE BUILT FROM FRAGMENTS. The test reads every tracked file, including this one, so a pattern written out in
// full would fail on itself. The fragments keep the test honest and they are not a secrecy measure: anyone holding this file
// can reassemble the handle in a minute. The tree is therefore source-only and is never published as it stands. The control
// that matters is the scan over the built artifact, which runs on the thing a reader or a customer would actually receive.
// If a public source tree is ever needed, the patterns move to an untracked local file and the test fails closed without it.
export const DATA_ONLY = new Set(['sfa/src/data/report-schemas.js', 'public/local/engine.js']);
export const HANDLE = 'ah' + 'med' + 'fa' + 'yed' + 'esmail-ui';
export const HANDLE_LINES = new Set([]); // the handle belongs in no tracked file; an entry added back must name one exact line
export const NAME_RES = [
  new RegExp('ah' + 'med', 'i'), new RegExp('ah' + 'mad', 'i'), new RegExp('fa' + 'yed', 'i'), new RegExp('fa' + 'yid', 'i'),
  new RegExp('\u0623\u062d\u0645\u062f'), new RegExp('\u0627\u062d\u0645\u062f'), new RegExp('\u0641\u0627\u064a\u062f'), new RegExp('\u0641\u0627\u0626\u062f'),
];
export const CITY_RE = new RegExp('\\bCai' + 'ro\\b', 'i');
export const COUNTRY_RE = new RegExp('\\bEg' + 'ypt\\b', 'i');

/** Scan named files under root. Returns { bad: [file: what], checked }. Binary files (a NUL in the first 8 KB) are skipped. */
export function scan(root, files, { dataOnly = DATA_ONLY, handleLines = HANDLE_LINES } = {}) {
  const bad = [];
  let checked = 0;
  for (const rel of files) {
    let buf;
    try { buf = readFileSync(root + '/' + rel); } catch { continue; }
    checked += 1;
    if (buf.subarray(0, 8000).includes(0)) continue;
    const hits = new Set();
    buf.toString('utf8').split('\n').forEach((line, i) => {
      const l = handleLines.has(rel + ':' + (i + 1)) ? line.split(HANDLE).join('') : line;
      if (NAME_RES.some((re) => re.test(l))) hits.add('a personal name');
      if (CITY_RE.test(l)) hits.add('a city');
      if (!dataOnly.has(rel) && COUNTRY_RE.test(l)) hits.add('a country');
    });
    if (hits.size) bad.push(`${rel}: ${[...hits].join(', ')}`);
  }
  return { bad, checked };
}

/** Every regular file under a directory, relative to it, skipping .git. */
export function walkAll(root, { skip = ['.git', 'node_modules'] } = {}) {
  const out = [];
  const go = (dir) => {
    for (const n of readdirSync(dir)) {
      if (skip.includes(n)) continue;
      const p = dir + '/' + n;
      const st = statSync(p);
      if (st.isDirectory()) go(p); else if (st.isFile()) out.push(p.slice(root.length + 1));
    }
  };
  go(root);
  return out;
}
import { readFileSync, readdirSync, statSync } from 'node:fs';
