const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const { SETTLEMENT_COLUMNS: H } = await import(root + '/src/ingest/settlement.js');
const { parseSettlementStream } = await import(root + '/src/ingest/stream-settlement.js');
const enc = new TextEncoder(); const row = enc.encode(['9000001','','','','','EUR','Order','404-1','','','','Amazon.es','ItemFees','d','-1,00','','2026-01-01'].join('\t') + '\n');
const head = enc.encode(H.join('\t') + '\n' + ['9000001','','','','-300000,00','EUR'].join('\t') + '\n');
const src = { kind: 'bytes', byteLength: head.length + row.length * 300000, chunks: function* () { yield head; for (let i = 0; i < 3000; i++) { const b = new Uint8Array(row.length * 100); for (let j = 0; j < 100; j++) b.set(row, j * row.length); yield b; } } };
global.gc(); const base = process.memoryUsage().heapUsed; let peak = 0; const t = setInterval(() => { peak = Math.max(peak, process.memoryUsage().heapUsed); }, 5);
const r = await parseSettlementStream(src, {}); clearInterval(t); const pk = Math.max(peak, process.memoryUsage().heapUsed); global.gc(); const kept = process.memoryUsage().heapUsed - base;
console.log(JSON.stringify({ root, ok: r.ok, err: r.error, rows: r.rows?.length, peakGrowthMB: Math.round((pk - base) / 1e6), retainedAfterGcMB: Math.round(kept / 1e6) }));
