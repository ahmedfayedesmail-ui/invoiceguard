// The scanner behind test/final-review/no-vacuous-assertions.test.js, kept apart so a script can import it without running tests.
// Exempt by shape, each with its reason. These read a value that is supposed to be undefined, not a key that is supposed to be missing.
const SHAPE_EXEMPT = [
  [/^\(?\{\}\)?$/, 'a fresh object literal: the test is that nothing polluted Object.prototype'],
  [/^await\s+page\./, 'a value read inside the browser page: the test is that no script ran'],
  [/^window\./, 'a browser global set only by an injected script'],
];

/** Every flaw in one source text: [{ rule, line, text }]. Exported shape for the self-test below. */
export function scan(src) {
  const out = []; const lines = src.split('\n');
  const lineOf = (idx) => src.slice(0, idx).split('\n').length;
  for (const m of src.matchAll(/\|\|\s*true\s*\)/g)) out.push({ rule: 'or-true', line: lineOf(m.index), text: lines[lineOf(m.index) - 1].trim().slice(0, 140) });
  for (const m of src.matchAll(/\.replace\(\s*(['"`])([^'"`\\]+)\1\s*,\s*(['"`])([^'"`\\]*)\3\s*\)/g)) if (m[2] === m[4]) out.push({ rule: 'noop-replace', line: lineOf(m.index), text: m[0].slice(0, 100) });
  for (const m of src.matchAll(/\.replace\(\s*\/([A-Za-z0-9 _-]+)\/[a-z]*\s*,\s*(['"`])\1\2\s*\)/g)) out.push({ rule: 'noop-replace', line: lineOf(m.index), text: m[0].slice(0, 100) });
  const OBJ = String.raw`((?:await\s+)?[A-Za-z_$][\w$]*(?:\s*\?\.\s*[A-Za-z_$][\w$]*|\s*\.\s*[A-Za-z_$][\w$]*|\[[^\]\n]*\]|\([^()\n]*\))*|\(?\{\}\)?)`;
  const re = new RegExp(String.raw`assert\.(?:equal|strictEqual)\(\s*${OBJ}\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)\s*,\s*undefined\b`, 'g');
  for (const m of src.matchAll(re)) {
    const obj = m[1].trim(); const at = m.index;
    if (SHAPE_EXEMPT.some(([r]) => r.test(obj))) continue;
    // `obj?.key`: the author already says the object itself may be missing, so the value is meant to be undefined.
    if (/\?\.\s*[A-Za-z_$][\w$]*\s*,\s*undefined/.test(m[0])) continue;
    // The test body: from the nearest test( / it( opening above, to this assertion.
    const head = src.slice(0, at); const open = Math.max(head.lastIndexOf('\ntest('), head.lastIndexOf('\ntest.'), head.lastIndexOf('\nit('), head.lastIndexOf('\n  test('), head.lastIndexOf('\n  it('), 0);
    const body = src.slice(open, at);
    const esc = obj.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const positive = new RegExp(String.raw`assert\.(?!equal\([^;]*,\s*undefined)\w+\([^;\n]*${esc}`).test(body);
    if (!positive) out.push({ rule: 'undefined-without-shape', line: lineOf(at), text: `${obj}.${m[2]}` });
  }
  return out;
}

