// The sample the page loads IS the fixture, byte for byte. This writes the fixture's exact text into a module the browser
// can import, so there is one source of truth and no copy to drift. Run after changing a fixture; a test fails if the two
// differ, so a stale module cannot reach a person's screen or an evidence file.
// Usage: node tools/sync-fixture-module.mjs [fixture]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename } from 'node:path';
const FIXTURE = process.argv[2] ?? 'fixtures/generic/vendor-invoices-2026-11.csv';
const bytes = readFileSync(FIXTURE);
const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); // refuse a fixture that is not valid UTF-8 rather than mangle it
const name = basename(FIXTURE);
mkdirSync('web/app/fixtures', { recursive: true });
const out = `// GENERATED from ${FIXTURE} by tools/sync-fixture-module.mjs. Do not edit: it is the fixture, byte for byte.\n` +
  `// test/e-web/fixture-sample-identity.test.js fails if this module and the fixture disagree.\nexport const SAMPLE_NAME = ${JSON.stringify(name)};\nexport const SAMPLE_PATH = ${JSON.stringify(FIXTURE)};\nexport const SAMPLE_TEXT = ${JSON.stringify(text)};\n`;
writeFileSync('web/app/fixtures/vendor-invoices-2026-11.csv.js', out);
console.log(`wrote web/app/fixtures/vendor-invoices-2026-11.csv.js from ${FIXTURE}: ${bytes.length} bytes, name ${name}`);
