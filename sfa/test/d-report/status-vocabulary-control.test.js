// A status code is a value the engine passes between modules. It is not a word for a person: "split_unverified" in a sentence, or a
// reconcile state interpolated into one, tells the office nothing and makes the product look like a log file. This control reads the
// vocabulary out of the engine itself (never a hand-typed list) and fails when one of those codes appears inside a sentence a person reads.
//
// What it covers: every module under src/report, src/office, src/server and web (the report, the office screens and the server pages).
// What it cannot cover: single-word codes (claimable, held, mismatch, ready, advisory, ok) are ordinary English words and cannot be told
// apart from prose, so the scan is limited to codes that carry a separator or a compound shape. A code that is built at run time by
// string concatenation is not seen either; the vocabulary list itself is read from the engine's own sources, so a new status is covered
// the moment the engine emits it in the same shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CLAIM_STATES } from '../../src/contracts/errors.js';
import { FILING_STATES } from '../../src/report/state.js';

const ROOT = new URL('../../', import.meta.url).pathname;
// Hits that are not a code in a sentence: a machine-readable field line, a comparison key, a reference to a column value the reader can find.
// Each one is a decision with a reason, and every entry must still be present in the code (a stale entry fails the test).
const ALLOW = [
  ['src/office/audit-trail.js', '${chain.status}', 'a key: value field in the exported audit trail file, machine-readable, not a sentence'],
  ['src/office/review-packet.js', '${st}', 'part of a comparison key (currency|state|amount|items), never shown as text'],
];
const ENGINE_SOURCES = ['src/ingest/settlement.js', 'src/ingest/stream-settlement.js', 'src/engine/derive/load.js', 'src/report/settlement-check.js'];
const SURFACES = ['src/report', 'src/office', 'src/server', 'web'];

/** The vocabulary, read from the engine: the declared state lists plus every `status: 'x'` literal the engine writes. */
function vocabulary() {
  const codes = new Set([...CLAIM_STATES, ...FILING_STATES]);
  for (const f of ENGINE_SOURCES) {
    const text = readFileSync(join(ROOT, f), 'utf8');
    for (const m of text.matchAll(/status:\s*'([a-z][a-z0-9_]{2,})'/g)) codes.add(m[1]);
    for (const m of text.matchAll(/status\s*===\s*'([a-z][a-z0-9_]{2,})'/g)) codes.add(m[1]);
  }
  // Only codes a reader cannot mistake for a word: they carry a separator. Single-word codes are prose in their own right.
  return [...codes].filter((c) => c.includes('_')).sort();
}

function files(dir) {
  const out = []; let names = [];
  try { names = readdirSync(join(ROOT, dir)); } catch { return out; }
  for (const n of names) {
    const p = join(dir, n); let st = null;
    try { st = statSync(join(ROOT, p)); } catch { continue; }
    if (st.isDirectory()) { if (!['node_modules', 'dist', 'vendor'].includes(n)) out.push(...files(p)); }
    else if (n.endsWith('.js')) out.push(p);
  }
  return out;
}

/** String literals with a space in them: the shape of a sentence rather than an identifier. */
function sentences(src) {
  const out = [];
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g)) {
      const text = m[1] ?? m[2] ?? '';
      if (text.includes(' ')) out.push({ line: i + 1, text });
    }
  });
  return out;
}

test('no status code appears inside a sentence a person reads', () => {
  const codes = vocabulary();
  assert.ok(codes.length >= 8, `the vocabulary came back nearly empty (${codes.join(', ')}), so this control would prove nothing`);
  assert.ok(codes.includes('split_unverified'), 'the engine status this control was written for is not in the vocabulary: ' + codes.join(', '));
  const bad = [];
  for (const dir of SURFACES) for (const f of files(dir)) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    for (const s of sentences(src)) {
      for (const c of codes) {
        if (new RegExp(`(^|[^A-Za-z0-9_])${c}([^A-Za-z0-9_]|$)`).test(s.text)) bad.push(`${f}:${s.line} ${c}`);
      }
    }
  }
  const allowed = new Set(ALLOW.map(([f, what]) => `${f}|${what}`));
  const unlisted = bad.filter((x) => { const [f] = x.split(':'); const what = x.split(' ')[1]; return !allowed.has(`${f}|${what}`); });
  assert.deepEqual(unlisted, [], 'a status code is inside a sentence a person reads: say what the state means in words, and keep the code for the data');
  for (const [f, what] of ALLOW.filter(([, w]) => !w.startsWith('${'))) assert.ok(bad.some((x) => x.startsWith(`${f}:`) && x.endsWith(' ' + what)), `a stale ALLOW entry: ${f} ${what}`);
});

test('no reconcile or claim state is interpolated into a sentence a person reads', () => {
  // The other way a code leaks: a template that puts the state variable itself into the text ("... (${x.reconcile})"). The code never appears
  // as a literal, so the scan above cannot see it; this one looks for the interpolation.
  const bad = [];
  for (const dir of SURFACES) for (const f of files(dir)) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    src.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/`([^`]*)`/g)) {
        const text = m[1];
        if (!text.includes(' ')) continue;
        for (const v of text.matchAll(/\$\{\s*([A-Za-z_$][\w$.]*)\s*\}/g)) {
          if (/reconcile|claimState|\.status\b|^status$|^st$/.test(v[1])) bad.push(`${f}:${i + 1} \${${v[1]}}`);
        }
      }
    });
  }
  const allowed = new Set(ALLOW.map(([f, what]) => `${f}|${what}`));
  const unlisted = bad.filter((x) => { const [f] = x.split(':'); const what = x.split(' ')[1]; return !allowed.has(`${f}|${what}`); });
  assert.deepEqual(unlisted, [], 'a state variable is interpolated into a sentence a person reads: say what the state means in words instead');
  for (const [f, what] of ALLOW.filter(([, w]) => w.startsWith('${'))) assert.ok(bad.some((x) => x.startsWith(`${f}:`) && x.endsWith(' ' + what)), `a stale ALLOW entry: ${f} ${what}`);
});
