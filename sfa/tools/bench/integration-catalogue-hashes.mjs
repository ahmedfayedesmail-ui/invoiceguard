// Synthetic W2 equivalence fingerprint. Does not rewrite golden or catalogue.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { runAudit } from '../../src/engine.js';
import { decodeBytes } from '../../src/ingest/decode.js';
import { cases } from '../../test/integration/golden-cases.js';
const sha = s => createHash('sha256').update(s).digest('hex');
const hashes = {};
for (const c of cases()) hashes[c.name] = sha(JSON.stringify(runAudit(c.input)));
const catalog = JSON.parse(fs.readFileSync(new URL('../../sim/hard/catalogue.json', import.meta.url), 'utf8'));
for (const c of catalog.cases) {
  const input = c.input;
  const decode = f => f.b64 !== undefined ? decodeBytes(new Uint8Array(Buffer.from(f.b64, 'base64'))) : null;
  const settlements = input.files.map(f => { const d = decode(f); return d ? { text: d.text, decode: d } : f.text; });
  const p = input.preview; const d = p ? decode(p) : null;
  hashes[c.id] = sha(JSON.stringify(runAudit({ settlements, ...(p ? { feePreview: d ? d.text : p.text } : {}) })));
}
const text = JSON.stringify(hashes, null, 2) + '\n';
if (process.argv[2]) fs.writeFileSync(process.argv[2], text);
console.log(JSON.stringify({ cases: Object.keys(hashes).length, sha256: sha(text) }));
