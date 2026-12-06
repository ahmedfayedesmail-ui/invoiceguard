// Deterministic SYNTHETIC clients for the Queue demo and its tests. Nothing here is a real seller, file or fee.
import { sumText } from '../../src/report/money.js';
const RULES = ['D1', 'D2', 'D4', 'D5', 'D7', 'D8'];
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
export function demoClients({ clients = 6, perClient = 9, seed = 7 } = {}) {
  const r = rng(seed); const out = [];
  for (let c = 0; c < clients; c++) {
    const findings = [];
    for (let i = 0; i < perClient; i++) {
      const roll = r(); const state = roll < 0.4 ? 'claimable' : roll < 0.6 ? 'needs_review' : roll < 0.72 ? 'estimate_only' : roll < 0.82 ? 'listing_only' : roll < 0.88 ? 'unreliable_file' : 'claimable';
      const currency = c % 5 === 4 ? 'GBP' : 'EUR'; const amount = Math.round(r() * 1200000) / 100; const rule = RULES[Math.floor(r() * RULES.length)];
      const rows = 2 + Math.floor(r() * 5); const refs = Array.from({ length: rows }, (_, k) => ({ file: 0, line: 20 + i * 10 + k }));
      const f = { id: `${rule}:SYN-SKU-${c}-${i}:${currency}`, rule, kind: 'synthetic', sku: `SYN-SKU-${c}-${i}`, currency, units: rows * 3, title: `SYN-SKU-${c}-${i}: synthetic fee pattern ${i + 1}`, formula: `sum over ${rows} synthetic fee lines of units x (charged - earlier) = ${sumText(amount, currency)} ${currency}`, refs, refsTotal: rows, claimState: state, claimable: state === 'claimable', reasons: state === 'needs_review' ? [{ code: 'NEEDS_REVIEW', text: 'One condition needs a person to decide before the figure is used.' }] : [], doesNotProve: 'That the amount is owed, or that the change was an error. Synthetic demo data.', evidenceClass: null };
      if (state === 'estimate_only') f.extraMoney = amount; else if (state === 'listing_only') { f.money = null; f.currency = null; } else f.money = amount;
      findings.push(f);
    }
    out.push({ clientId: 'C-' + String(c + 1).padStart(3, '0'), label: ['Acme', 'Bolt', 'Cato', 'Dune', 'Elm', 'Fox', 'Gale', 'Hive'][c % 8] + ' (synthetic)', periodId: '2026-10', runId: 'run-1', ruleVersion: 'demo-rv1', report: { ok: true, reliable: true, findings, explained: [], unchecked: [], health: {} } });
  }
  return out;
}
/** A synthetic "re-run": same client, new run id, and one finding's amount changed. Used to show a decision going stale. */
export function demoRerun(client, findingId, delta = 1) {
  return { ...client, runId: 'run-' + (Number(String(client.runId).replace(/\D/g, '')) + 1), report: { ...client.report, findings: client.report.findings.map((f) => (f.id === findingId ? { ...f, money: f.money != null ? Math.round((f.money + delta) * 100) / 100 : f.money, extraMoney: f.extraMoney != null ? Math.round((f.extraMoney + delta) * 100) / 100 : f.extraMoney } : f)) } };
}
/** SYNTHETIC second period for the compare demo: one finding gone from the list, one amount changed, one state changed, one new, the rest the same. */
export function demoLaterPeriod(client, { ruleVersion } = {}) {
  const fs = client.report.findings; const out = [];
  fs.forEach((f, i) => {
    if (i === 0) return; // not in the later period (the compare says "cause unknown")
    if (i === 1 && f.money != null) { out.push({ ...f, money: Math.round((f.money + 12.34) * 100) / 100 }); return; }
    if (i === 2 && f.claimState === 'claimable') { out.push({ ...f, claimState: 'needs_review', claimable: false }); return; }
    out.push({ ...f });
  });
  out.push({ ...fs[0], id: `D1:SYN-NEW-${client.clientId}:EUR`, rule: 'D1', sku: `SYN-NEW-${client.clientId}`, title: 'synthetic new finding', claimState: 'claimable', claimable: true, money: 33.3, currency: 'EUR', feeLine: 'FBAPerUnitFulfillmentFee', newPerUnit: 2.5, refs: [{ file: 0, line: 900 }], refsTotal: 1 });
  return { periodId: '2026-11', ruleVersion: ruleVersion ?? client.ruleVersion, findings: out };
}
export const demoEarlierPeriod = (client) => ({ periodId: client.periodId, ruleVersion: client.ruleVersion, findings: client.report.findings });
