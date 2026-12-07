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
// The city, matched case-insensitively in any casing, because a careless mention in a comment is the case that matters most.
// The one exclusion is narrow: a token preceded by a slash or a letter is not the place. That is exactly what makes the dependency
// written Pango/cairo and pycairo (docs/reuse/AUDIT76-merged.md, a licence table) pass, while a standalone mention in prose, in
// any casing, fails. Do not write such a mention into this comment: this file is scanned by itself.
export const CITY_RE = new RegExp('(?<![\\w/])Cai' + 'ro\\b', 'i');
export const COUNTRY_RE = new RegExp('\\bEg' + 'ypt\\b', 'i');

// The values below are constants by design. The source of truth is the operator himself: if he ever changes his name, city or
// number, this file must be updated by hand. Nothing here derives them from a profile, because a check that reads a source it
// cannot verify is worse than an honest constant.
export const PHONE_CORE = ['1018', '4573', '34'].join(''); // his number without the country code and the leading zero
const PHONE_SEP = /[\s\-.()/]/g; // the separators people actually type in a number
// Any address at one of these is somebody's personal mailbox, whatever the local part says.
export const PERSONAL_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'aol.com', 'gmx.com', 'mail.ru', 'yandex.com']);
// The addresses at a personal domain that are the product's own, each with the file it belongs to. A test asserts every entry is
// still there, in that file, so this list cannot quietly grow into a way to keep a personal address in the tree.
// This one is the brand address: public by design, the one the product uses to reach sellers, and not the operator's mailbox.
export const BRAND_EMAILS = [
  { address: 'invoiceguardapp@proton.me', file: 'docs/RUNBOOK-HOSTING.md' },
];
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Scan named files under root. Returns { bad: [file: what], checked }. Binary files (a NUL in the first 8 KB) are skipped. */
// Paths in the allowlists are written repo-relative ('sfa/src/...'), while a verifier working from an sfa-only export sees
// project-relative paths ('src/...'). Normalise both sides so the same allowlist decides the same question in either tree
// (parent report, 03:04: three tests red for packaging, not for a personal identifier).
const projRel = (p) => String(p).replace(/^sfa\//, '');
export function scan(root, files, { dataOnly = DATA_ONLY, handleLines = HANDLE_LINES, brandEmails = BRAND_EMAILS } = {}) {
  const bad = [];
  const dataOnlyN = new Set([...dataOnly].map(projRel));
  const handleLinesN = new Set([...handleLines].map((e) => { const i = String(e).lastIndexOf(':'); return i < 0 ? String(e) : projRel(String(e).slice(0, i)) + String(e).slice(i); }));
  const brand = new Set(brandEmails.map((e) => String(e.address ?? e).toLowerCase()));
  let checked = 0;
  for (const rel of files) {
    let buf;
    try { buf = readFileSync(root + '/' + rel); } catch { continue; }
    checked += 1;
    if (buf.subarray(0, 8000).includes(0)) continue;
    const hits = new Set();
    buf.toString('utf8').split('\n').forEach((line, i) => {
      const l = handleLinesN.has(projRel(rel) + ':' + (i + 1)) ? line.split(HANDLE).join('') : line;
      if (NAME_RES.some((re) => re.test(l))) hits.add('a personal name');
      if (CITY_RE.test(l)) hits.add('a city');
      // A number is caught in any form people type it: the separators are removed before the digits are compared, so spaces,
      // dashes, dots, parentheses and a slash between groups all still match.
      if (l.replace(PHONE_SEP, '').includes(PHONE_CORE)) hits.add('a phone number');
      for (const m of l.match(EMAIL_RE) ?? []) {
        const dom = m.slice(m.lastIndexOf('@') + 1).toLowerCase();
        if (PERSONAL_DOMAINS.has(dom) && !brand.has(m.toLowerCase())) hits.add('a personal email address');
      }
      if (!dataOnlyN.has(projRel(rel)) && COUNTRY_RE.test(l)) hits.add('a country');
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
