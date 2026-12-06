// Cost of unpacking a zip of SYNTHETIC settlement text (from gen/generate.js). Usage: node tools/measure-archive.mjs   Prints one line per size.
import zlib from 'node:zlib';
import { readZip } from '../src/ingest/archive.js';
import { generate } from '../gen/generate.js';
const text = generate({ seed: 11, days: 56 }).files.join('\n');
function zipOne(name, data) { const n = Buffer.from(name), comp = zlib.deflateRawSync(data), crc = zlib.crc32(data);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034B50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
  const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014B50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28);
  const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054B50, 0); eo.writeUInt16LE(1, 8); eo.writeUInt16LE(1, 10); eo.writeUInt32LE(46 + n.length, 12); eo.writeUInt32LE(30 + n.length + comp.length, 16);
  return new Uint8Array(Buffer.concat([lh, n, comp, ch, n, eo])); }
for (const mb of [1, 10, 30, 59]) {
  const data = Buffer.from(text.repeat(Math.ceil(mb * 1e6 / text.length))).subarray(0, mb * 1e6); const z = zipOne('s.txt', data);
  const times = []; let rss = 0;
  for (let i = 0; i < 5; i++) { global.gc?.(); const t = performance.now(); const r = await readZip(z); times.push(performance.now() - t); rss = Math.max(rss, process.memoryUsage().rss); if (!r.ok || r.entries[0].bytes.length !== data.length) throw new Error('unpack failed at ' + mb); }
  times.sort((a, b) => a - b);
  console.log(`unpacked ${mb} MB (zip ${(z.length / 1e6).toFixed(2)} MB): median ${times[2].toFixed(0)} ms, best ${times[0].toFixed(0)} ms, peak process memory ${(rss / 1e6).toFixed(0)} MB, node ${process.version}`);
}
