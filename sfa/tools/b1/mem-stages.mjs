// Heap after GC at each engine stage (rules). SYNTHETIC. Usage: node --expose-gc --max-old-space-size=1700 tools/b1/mem-stages.mjs <file>
import { openSync, readSync, fstatSync } from 'node:fs';
import { ingestStreams } from '../../src/ingest/stream-audit.js';
import { runAudit } from '../../src/index.js';
const file = process.argv[2]; const chunk = 1 << 20;
const size = fstatSync(openSync(file, 'r')).size;
const src = { kind: 'bytes', byteLength: size, chunks: function* () { const fd = openSync(file, 'r'); const b = Buffer.allocUnsafe(chunk); let n; while ((n = readSync(fd, b, 0, chunk, null)) > 0) yield new Uint8Array(b.subarray(0, n)); } };
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 1048576); };
const got = await ingestStreams([{ source: src }]); console.log('after parse', mb());
let last = ''; const log = [];
const rep = runAudit({ settlements: got.inputs }, {}, { onProgress: (o) => { const k = o.stage + ':' + (o.rule ?? '') + ':' + o.rulesDone; if (k !== last) { last = k; log.push(k + ' ' + mb()); } } });
console.log(log.join('\n')); console.log('after audit (report kept)', mb(), 'findings', rep.findings.length);
