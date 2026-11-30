// A deliberately over-aggressive model of a markdown viewer that fuzzy-links bare text (linkify-it, GitHub,
// most preview panes). It is a model, not a library, because S6.1 forbids a devDependency beyond puppeteer-core.
// It is stricter than real linkify on purpose: any final label of two or more letters counts as a TLD (no TLD
// list), case does not matter, and the unicode dots a crafted file can use are read as dots. A dot escaped with a
// backslash is not a link, which is exactly the property the report relies on.
const UNICODE_DOTS = /[\u2024\u3002\uff0e\uff61\ufe52]/g;
const EDGE = /^[.,;:!?'"()<>\[\]]+|[.,;:!?'"()<>\[\]]+$/g;
const HOST = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\s@/]+@)?((?:[a-z0-9_-]+\.)+[a-z]{2,})(?::\d{1,5})?(?:[/?#]\S*)?$/i;
// The extensions our own exports carry that are NOT top-level domains (.txt, .csv, .json, .html and friends).
// A viewer does not link those, so the model does not either. .md, .ht and .zip are deliberately absent: they are
// real TLDs, which is why mdText escapes every host-shaped run and no longer exempts our own file names.
const NON_TLD_EXTS = ['txt', 'csv', 'tsv', 'json', 'html', 'htm', 'xlsx', 'xls', 'pdf'];
const notAHost = (host) => { const l = host.slice(host.lastIndexOf('.') + 1).toLowerCase(); return l.length > 0 && NON_TLD_EXTS.includes(l); };

/** Every run in the text that this viewer would turn into a link. Empty means nothing would be linked. */
export function fuzzyLinks(text) {
  const out = [];
  // Split on anything that cannot appear inside a host, so punctuation next to a host ("x,evil.com", "*evil.com*",
  // "evil.com:8080", "[x](http://evil.com)") cannot hide it. The host alphabet is letters, digits, dot, underscore,
  // colon, slash and at-sign; everything else is a boundary.
  for (const raw of String(text ?? '').replace(UNICODE_DOTS, '.').split(/[^A-Za-z0-9._:/@-]+/)) {
    const t = raw.replace(EDGE, '');
    const m = HOST.exec(t);
    if (!m) continue;
    // An escaped dot breaks the link: markdown treats "\." as a literal dot, not as part of a URL.
    const host = m[1];
    let escaped = false;
    for (let i = 0; i < host.length; i++) if (host[i] === '.' && host[i - 1] === '\\') { escaped = true; break; }
    if (!escaped && !notAHost(host)) out.push(t);
  }
  return out;
}
