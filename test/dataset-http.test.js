import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { generateSyntheticDataset, analyzeDataset } from '../src/platform/dataset-analysis.js';

const validate = async (v) => ({ status: 'valid', vat: v });
async function boot() {
  const { server, db } = createApp({ validate, secret: 'test' }); await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`; let sid = '';
  const call = async (path, body) => {
    const r = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', cookie: sid }, body: body === undefined ? undefined : JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) sid = c.split(';')[0];
    return { status: r.status, body: await r.json() };
  };
  return { server, call, db, anon: async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status };
}
const stop = (server) => { server.closeAllConnections(); server.close(); };

test('HTTP: analyze-synthetic returns the contract envelope labelled synthetic; anonymous is rejected', async () => {
  const { server, call, anon } = await boot();
  assert.ok([401, 403].includes(await anon('/api/platform/dataset/analyze-synthetic', { seed: 1 })));
  await call('/api/signup', { email: 'a@b.es', password: 'Long-Enough-Pw-42!' });
  await call('/api/seller', { name: 'Demo SL', nif: 'b11111111', address: 'Calle Falsa 1', marketplaces: ['ES'], country: 'ES' });
  const r = await call('/api/platform/dataset/analyze-synthetic', { seed: 3 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.schema, 'invoiceguard.analysis-result.v1');
  assert.equal(r.body.dataset.synthetic, true);
  assert.match(r.body.dataset.label, /SYNTHETIC/);
  assert.equal(r.body.refused, null);
  for (const k of ['integrity', 'settlementAudit', 'netRevenue', 'process', 'findings', 'totals', 'allocation', 'reconciliation', 'netRevenueDetail']) assert.ok(k in r.body, k);
  assert.equal(r.body.netRevenue.ran, true);
  assert.equal(typeof r.body.netRevenue.total.amount, 'string');
  stop(server);
});

test('HTTP: a refused dataset is legible: 200 with refused.code, integrity code and a plain message, nothing analysed', async () => {
  const { server, call } = await boot();
  await call('/api/signup', { email: 'a@b.es', password: 'Long-Enough-Pw-42!' });
  await call('/api/seller', { name: 'Demo SL', nif: 'b11111111', address: 'Calle Falsa 1', marketplaces: ['ES'], country: 'ES' });
  const d = generateSyntheticDataset({ seed: 1, source: 'audit' });
  const lines = d.files[0].text.split('\n');
  const broken = d.files[0].text.replace(/3839\.71/g, '3000.00') + '\n' + lines[3];
  const r = await call('/api/platform/dataset/analyze', { files: [{ name: 'a.tsv', text: broken }], synthetic: false });
  assert.equal(r.status, 200);
  assert.equal(r.body.refused.code, 'DUPLICATE_EVENT_ID');
  assert.equal(r.body.dataset.label, 'SELLER SUPPLIED');
  assert.equal(r.body.integrity[0].severity, 'blocking');
  assert.ok(r.body.integrity[0].message.length > 40);
  assert.equal(r.body.findings.length, 0);
  assert.equal(r.body.settlementAudit.ran, false);
  assert.equal(r.body.netRevenue.ran, false);
  const bad = await call('/api/platform/dataset/analyze', { files: [] });
  assert.equal(bad.status, 400);
  stop(server);
});

test('a real (not flagged synthetic) dataset is analysed, labelled not yet validated, and nothing is claimable', async () => {
  const d = generateSyntheticDataset({ seed: 1 });
  const r = await analyzeDataset({ ...d, synthetic: false });
  assert.equal(r.refused, null, JSON.stringify(r.integrity));
  assert.equal(r.dataset.label, 'SELLER SUPPLIED');
  assert.equal(r.dataset.validated, 'not yet validated on real-world files');
  assert.ok(r.findings.length > 0, 'the checks still run on real data');
  assert.ok(r.findings.every((f) => f.status !== 'claimable'), 'a real-data finding is never claimable');
});

test('envelope: dataset.files lists each upload with its row count, and settlement totals are present', async () => {
  const d = generateSyntheticDataset({ seed: 1 });
  const r = await analyzeDataset(d);
  assert.equal(r.dataset.files.length, d.files.length);
  for (const f of r.dataset.files) { assert.equal(typeof f.name, 'string'); assert.ok(Number.isInteger(f.rowCount) && f.rowCount > 0); }
  assert.ok(r.settlementAudit.settlements.length >= 1);
  const t = r.settlementAudit.settlements[0];
  for (const k of ['settlementId', 'currency', 'gross', 'fees', 'refunds', 'net']) assert.ok(k in t, k);
  assert.match(t.net, /^-?\d+\.\d\d$/);
  assert.match(t.fees, /^-/);
});

test('envelope: the action is the finding kind own next step, not one sentence for everything', async () => {
  const a = await analyzeDataset(generateSyntheticDataset({ seed: 1, source: 'audit' }));
  const b = await analyzeDataset(generateSyntheticDataset({ seed: 1 }));
  const byKind = new Map([...a.findings, ...b.findings].map((f) => [f.kind, f.action]));
  assert.ok(byKind.size >= 2, 'different kinds must not share one hardcoded action');
  assert.equal(new Set(byKind.values()).size, byKind.size, 'distinct kinds get distinct advice');
  assert.ok([...byKind.values()].every((x) => /[.!]$/.test(x) && x.length < 200));
});

test('envelope: a finding events start at the settlement object', async () => {
  const r = await analyzeDataset(generateSyntheticDataset({ seed: 1, source: 'audit' }));
  const withEvents = r.findings.find((f) => f.events.length);
  assert.ok(withEvents, 'a finding with events');
  assert.ok(withEvents.events.every((e) => e.objectIds.some((id) => id.startsWith('settlement:'))));
});

test('two currencies: no single total is printed, null is not read as zero', async () => {
  const d = generateSyntheticDataset({ seed: 1, source: 'audit' });
  const lines = d.files[0].text.split('\n');
  const hdr = lines[0].split('\t'); const ci = hdr.indexOf('currency');
  const other = lines.slice(1).filter((l) => l.split('\t')[hdr.indexOf('transaction-type')] === 'Order').slice(0, 3).map((l) => { const c = l.split('\t'); c[ci] = 'USD'; c[hdr.indexOf('settlement-id')] = 'SYN-SET-USD'; c[hdr.indexOf('order-id')] = 'SYN-USD-' + c[hdr.indexOf('amount-description')]; return c.join('\t'); });
  const r = await analyzeDataset({ files: [{ name: 'a.tsv', text: d.files[0].text }, { name: 'b.tsv', text: [lines[0], ...other].join('\n') }], synthetic: true });
  if (r.refused) return assert.fail('refused: ' + JSON.stringify(r.integrity));
  assert.equal(r.netRevenue.multiCurrency, true);
  assert.equal(r.netRevenue.total.amount, null);
  assert.ok(r.netRevenue.note);
});

test('contract: every notRun entry is { rules[], reason, whatWouldUnlockIt }, also on a refusal', async () => {
  const ok = await analyzeDataset(generateSyntheticDataset({ seed: 1, source: 'audit' }));
  const refused = await analyzeDataset({ files: [{ name: 'x', text: 'not a settlement' }], synthetic: false });
  for (const r of [ok, refused]) {
    assert.ok(r.settlementAudit.notRun.length > 0);
    for (const n of r.settlementAudit.notRun) { assert.ok(Array.isArray(n.rules) && n.rules.length); assert.equal(typeof n.reason, 'string'); assert.equal(typeof n.whatWouldUnlockIt, 'string'); }
  }
  assert.ok(refused.refused);
  assert.doesNotMatch(refused.netRevenue.reason, /engine|installed/i);
});

test('HTTP: /platform serves only plain asset names from public/platform, never a path outside it', async () => {
  const { server, base } = await (async () => { const { server } = createApp({ validate, secret: 'test' }); await new Promise((r) => server.listen(0, r)); return { server, base: `http://127.0.0.1:${server.address().port}` }; })();
  for (const path of ['/platform/..%2fapp.js', '/platform/../package.json', '/platform/nope.js', '/platform/a.json']) {
    const r = await fetch(base + path); assert.notEqual(r.status, 200, path); await r.arrayBuffer();
  }
  stop(server);
});


test('a dataset with reconciliation differences returns the finance findings AND the fee-audit findings, ids distinct', async () => {
  const r = await analyzeDataset(generateSyntheticDataset({ seed: 1 }));
  const finance = new Set(['invoice_not_in_settlement', 'settlement_line_without_invoice', 'invoice_underpaid', 'payment_not_fully_applied', 'fee_differs', 'dangling_reference', 'duplicate_movement', 'duplicate_event_id']);
  const fromFinance = r.findings.filter((f) => finance.has(f.kind));
  assert.ok(fromFinance.length > 0, 'the reconciliation findings must survive to the response');
  assert.ok(r.findings.some((f) => f.kind === 'unclassified_lines'), 'the fee-audit findings must survive too');
  assert.equal(new Set(r.findings.map((f) => f.id)).size, r.findings.length, 'finding ids are distinct');
});

test('HTTP: a seller upload is matched against the invoices their account already holds', async () => {
  const { server, call, db } = await boot();
  await call('/api/signup', { email: 'a@b.es', password: 'Long-Enough-Pw-42!' });
  await call('/api/seller', { name: 'Demo SL', nif: 'b11111111', address: 'Calle Falsa 1', marketplaces: ['ES'], country: 'ES' });
  const seller = db.prepare('SELECT * FROM sellers').get();
  db.prepare('INSERT INTO shipments (seller_id,key,order_id) VALUES (?,?,?)').run(seller.id, 'SHIP-1', 'ORD-9999');
  db.prepare('INSERT INTO invoices (seller_id,number,shipment_key,kind,issued_at,total,vat,json) VALUES (?,?,?,?,?,?,?,?)').run(seller.id, 'INV-2026-0001', 'SHIP-1', 'invoice', '2026-11-05T00:00:00Z', 121, 21, '{}');
  const d = generateSyntheticDataset({ seed: 1 });
  try {
  const r = await call('/api/platform/dataset/analyze', { files: d.files, synthetic: false });
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.match(r.body.sources.invoices, /your account: 1 stored invoice/);
  assert.match(r.body.sources.payments, /no payment records/);
  assert.ok(r.body.reconciliation, 'reconciliation ran against the account invoices');
  assert.ok(r.body.settlementAudit.notRun.some((n) => n.rules.includes('FIN-ALLOC')), 'the missing payments are said plainly');
  assert.ok(r.body.findings.every((f) => f.status !== 'claimable'));
  } finally { stop(server); }
});
