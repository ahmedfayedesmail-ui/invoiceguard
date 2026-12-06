// W1 held-out set 1: the 5 seeded cross-period re-posts surface through the office path (buildPortfolioQueue).
// SYNTHETIC data only. The set is regenerated at test time from bench/heldout/make-heldout.mjs (pinned default
// seed 8675309); truth.json is NEVER read here. The expected cases are the five named in the round-6 task:
// C001 Amazon.fr, C006 Amazon.it, C026 Amazon.fr, C066 Amazon.co.uk, C080 Amazon.fr. The per-currency excess
// totals asserted below were measured from the product's own output on this pinned seed (a determinism pin),
// not from the truth file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseSettlement } from '../../src/parse.js';
import { buildPortfolioQueue } from '../../src/office/portfolio-queue.js';

const GEN = fileURLToPath(new URL('../../bench/heldout/make-heldout.mjs', import.meta.url));
const EXPECTED = [
  ['C001', 'Amazon.fr', 'EUR'],
  ['C006', 'Amazon.it', 'EUR'],
  ['C026', 'Amazon.fr', 'EUR'],
  ['C066', 'Amazon.co.uk', 'GBP'],
  ['C080', 'Amazon.fr', 'EUR'],
];

let world = null;
function buildWorld() {
  if (world) return world;
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'sfa-heldout1-'));
  const gen = spawnSync(process.execPath, [GEN, '--out', dir], { encoding: 'utf8' });
  assert.equal(gen.status, 0, 'held-out generator ran: ' + gen.stderr.slice(0, 400));
  const man = JSON.parse(fs.readFileSync(join(dir, 'inputs', 'manifest.json'), 'utf8'));
  const clients = [];
  for (const c of man.clients) for (const m of c.markets) {
    const periods = m.files.map((f, i) => {
      const r = parseSettlement(fs.readFileSync(join(dir, 'inputs', f), 'utf8'));
      return { periodId: `${c.id}-${m.market}-p${i + 1}`, order: i, market: m.market, runId: 'h1', ruleVersion: 'h1', snapshot: 'full', report: { ok: true, reliable: true, findings: [] }, rows: r.rows };
    });
    clients.push({ clientId: c.id, label: c.id, market: m.market, periods });
  }
  fs.rmSync(dir, { recursive: true, force: true });
  world = { clients, findings: 0 };
  return world;
}

test('W1-heldout-1: exactly the 5 named set-1 re-posts surface in the office path, estimate-only possible duplicates', () => {
  const { clients } = buildWorld();
  const eur = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  const gbp = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'GBP' });
  const all = [...eur.reposts, ...gbp.reposts];
  const seen = new Set(all.map((g) => `${g.clientId}|${g.market}|${g.currency}`));
  assert.equal(all.length, 5, 'no more and no fewer than the 5 seeded re-posts surface across both currency views');
  for (const [cid, market, cur] of EXPECTED) assert.ok(seen.has(`${cid}|${market}|${cur}`), `${cid} ${market} surfaces`);
  for (const g of all) {
    assert.equal(g.state, 'estimate_only');
    assert.equal(g.label, 'possible_duplicate');
    assert.ok(!('money' in g), 'no confirmed-money field');
    assert.equal(typeof g.excessMinor, 'bigint');
    assert.ok(g.excessMinor > 0n);
    assert.equal(g.periods.length, 2, 'seen in exactly two periods');
    assert.equal(g.occurrences.length, 2, 'the exact row in each period is carried');
    assert.ok(g.sameDay, 'the seeded copy keeps the original posting day');
  }
  assert.equal(eur.completeness.reposts, 5, 'completeness counts every repost, whichever currency is shown');
});

test('W1-heldout-2: repost money is exact, per currency, and in no claimable, needs-review or estimate total', () => {
  const { clients } = buildWorld();
  const q = buildPortfolioQueue({ clients, decisions: {} }, { currency: 'EUR' });
  assert.equal(q.repostTotalsByCurrency.EUR.possibleExcessMinor, 5710n, 'measured on this pinned seed from the product output');
  assert.equal(q.repostTotalsByCurrency.EUR.groups, 4);
  assert.equal(q.repostTotalsByCurrency.GBP.possibleExcessMinor, 248n);
  assert.equal(q.repostTotalsByCurrency.GBP.groups, 1);
  // the world carries empty reports: every money total is zero, so any repost leakage into a total would show
  assert.deepEqual(q.totalsByCurrency, {});
  assert.deepEqual(q.ranked, []);
  assert.deepEqual(q.estimates, []);
  // and dropping the rows changes nothing but the repost lane
  const bare = clients.map((c) => ({ ...c, periods: c.periods.map((p) => { const { rows, ...rest } = p; return rest; }) }));
  const q0 = buildPortfolioQueue({ clients: bare, decisions: {} }, { currency: 'EUR' });
  assert.deepEqual(q.totalsByCurrency, q0.totalsByCurrency);
  assert.deepEqual(q.ranked, q0.ranked);
  assert.equal(q0.reposts.length, 0);
  assert.equal(q0.repostScan.periodsWithoutRows, bare.reduce((n, c) => n + c.periods.length, 0));
});
