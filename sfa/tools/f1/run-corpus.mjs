// F1: product vs oracle on the bench shared set. Usage: node tools/f1/run-corpus.mjs <setdir> [out.json]
import fs from 'node:fs';
import { runAudit } from '../../src/index.js';
import { parseSettlement, feeRows, excess4, gross4, toCents, cents } from './oracle.mjs';
const dir = process.argv[2]; const outFile = process.argv[3];
const truth = JSON.parse(fs.readFileSync(dir + '/truth/truth.json', 'utf8'));
const man = JSON.parse(fs.readFileSync(dir + '/inputs/manifest.json', 'utf8'));
const disc = []; const stats = { units: 0, findings: 0, byRule: {}, moneyChecked: 0, truthMatched: 0 };
const D = (o) => disc.push(o);
const c2 = (x) => Math.round(x * 100); // float -> cents for comparing the product's r2 figure
for (const cl of man.clients) for (const mk of cl.markets) {
  stats.units++;
  const texts = mk.files.map((f) => fs.readFileSync(dir + '/inputs/' + f, 'utf8'));
  const prev = fs.readFileSync(dir + '/inputs/' + mk.feePreview, 'utf8');
  const rep = runAudit({ settlements: texts, feePreview: prev });
  const files = texts.map(parseSettlement); const fee = feeRows(files);
  const feeAt = new Map(fee.map((x) => [x.file + ':' + x.line, x]));
  const rowAt = (f, l) => files[f]?.find((r) => r.line === l);
  const id = `${cl.id}/${mk.market}`;
  for (const f of rep.findings) {
    stats.findings++; stats.byRule[f.rule] = (stats.byRule[f.rule] ?? 0) + 1;
    if (typeof f.money !== 'number' && typeof f.extraMoney !== 'number') continue;
    const shown = typeof f.money === 'number' ? f.money : f.extraMoney;
    const refs = f.refs ?? [];
    if (f.rule === 'D1' || f.rule === 'D4') {
      const rows = refs.map((r) => feeAt.get(r.file + ':' + r.line)); if (rows.some((x) => !x)) { D({ id, rule: f.rule, finding: f.id, kind: 'ref_not_fee_row', refs: refs.filter((r) => !feeAt.get(r.file + ':' + r.line)).slice(0, 3) }); continue; }
      const b4 = Math.round(f.baselinePerUnit * 10000);
      const m4 = excess4(rows, b4); const oc = toCents(m4);
      const b2 = Math.round(f.baselinePerUnit * 100) * 100; const oc2 = toCents(excess4(rows, b2));
      stats.moneyChecked++;
      if (oc !== c2(shown)) D({ id, rule: f.rule, finding: f.id, kind: 'money_vs_oracle(base4)', product: shown, oracle: oc / 100, oracle_base2dp: oc2 / 100 });
      else if (oc2 !== oc) D({ id, rule: f.rule, finding: f.id, kind: 'formula_text_not_reproducible(base displayed 2dp)', product: shown, oracle_base_as_printed: oc2 / 100, baseline4: f.baselinePerUnit });
      if (f.grossMoney != null) { const g = toCents(gross4(rows, b4)); if (g !== c2(f.grossMoney)) D({ id, rule: f.rule, finding: f.id, kind: 'grossMoney', product: f.grossMoney, oracle: g / 100 }); const rv = rows.reduce((a, x) => a + x.rev, 0); if (rv !== c2(f.reversalAmount)) D({ id, rule: f.rule, finding: f.id, kind: 'reversalAmount', product: f.reversalAmount, oracle: rv / 100 }); }
      if (f.units != null && f.units !== rows.reduce((a, x) => a + x.q, 0)) D({ id, rule: f.rule, finding: f.id, kind: 'units', product: f.units, oracle: rows.reduce((a, x) => a + x.q, 0) });
      // oracle independent baseline: median per-unit of earlier rows of the same series
      const ser = fee.filter((x) => x.sku === f.sku && x.desc === f.feeLine && x.cur === f.currency && x.mkt === f.marketplace && x.day < f.firstDay);
      if (ser.length >= 3) { const med = ser.map((x) => x.fee / x.q).sort((a, b) => a - b); const m = med.length % 2 ? med[(med.length - 1) / 2] : (med[med.length / 2 - 1] + med[med.length / 2]) / 2; if (Math.abs(m / 100 - f.baselinePerUnit) > 0.0051) D({ id, rule: f.rule, finding: f.id, kind: 'baseline_vs_median_of_all_earlier_rows', product: f.baselinePerUnit, oracle: m / 100, note: 'detection/segmentation, informational' }); }
      // truth
      const T = truth.clients[cl.id].issues.find((i) => i.market === mk.market && i.class === 'unit_fee_step' && i.sku === f.sku && i.firstDay === f.firstDay);
      if (T) { stats.truthMatched++; if (c2(T.money) !== c2(shown)) D({ id, rule: f.rule, finding: f.id, kind: 'money_vs_truth', product: shown, truth: T.money }); }
    } else if (f.rule === 'D5') {
      const g = new Map(); for (const r of refs) { const x = rowAt(r.file, r.line); if (!x) { D({ id, rule: 'D5', finding: f.id, kind: 'ref_missing' }); continue; } const k = x['order-id'] + '|' + x['order-item-code']; const e = g.get(k) ?? { price: 0, comm: 0 }; if (x['amount-description'] === 'Principal' && x.cents > 0) e.price += x.cents; if (x['amount-description'] === 'Commission' && x.cents < 0) e.comm += -x.cents; g.set(k, e); }
      const lines = [...g.values()]; const r100 = Math.round(f.baselineRatePct * 100);
      let m = 0; for (const l of lines) m += l.comm * 10000 - l.price * r100; const oc = Math.floor((Math.abs(m) + 5000) / 10000) * Math.sign(m);
      stats.moneyChecked++;
      if (oc !== c2(shown)) D({ id, rule: 'D5', finding: f.id, kind: 'money_vs_oracle', product: shown, oracle: oc / 100 });
      const T = truth.clients[cl.id].issues.find((i) => i.market === mk.market && i.class === 'referral_rate' && i.sku === f.sku && i.firstDay === f.firstDay);
      if (T) { stats.truthMatched++; if (c2(T.money) !== c2(shown)) D({ id, rule: 'D5', finding: f.id, kind: 'money_vs_truth', product: shown, truth: T.money }); }
    } else if (f.rule === 'D8') {
      // independent duplicate recount over the same 13-field key
      const k = (r) => [r['transaction-type'], r['order-id'], r['order-item-code'], r['shipment-id'], r['merchant-adjustment-item-id'], r.sku, r['amount-type'], r['amount-description'], r.cents, r.day, r.q, r.currency].join('|');
      const cited = refs.map((r) => rowAt(r.file, r.line)).filter(Boolean); const n = cited.length;
      const sum = cited[0] ? cited[0].cents : 0; const exp = sum < 0 ? -sum * (n - 1) : null;
      stats.moneyChecked++;
      if ((exp == null ? null : exp) !== (shown == null ? null : c2(shown))) D({ id, rule: "D8", finding: f.id, kind: "money_vs_oracle", product: shown, oracle: exp == null ? null : exp / 100 });
      if (new Set(cited.map(k)).size !== 1) D({ id, rule: 'D8', finding: f.id, kind: 'cited_rows_not_identical' });
      const T = truth.clients[cl.id].issues.find((i) => i.market === mk.market && i.class === 'duplicate' && i.sku === f.sku && i.firstDay === f.firstDay);
      if (T) { stats.truthMatched++; if (c2(T.money) !== c2(shown ?? 0)) D({ id, rule: 'D8', finding: f.id, kind: 'money_vs_truth', product: shown, truth: T.money }); }
    } else if (f.rule === 'D7') {
      const cited = refs.map((r) => rowAt(r.file, r.line)).filter(Boolean); const s = cited.reduce((a, r) => a + (r.cents ?? 0), 0);
      stats.moneyChecked++;
      if (!f.refsTruncated && s !== c2(f.netAmount)) D({ id, rule: 'D7', finding: f.id, kind: 'netAmount_vs_oracle', product: f.netAmount, oracle: s / 100 });
      if (!f.refsTruncated && (s < 0 ? -s : null) !== (shown == null ? null : c2(shown))) D({ id, rule: "D7", finding: f.id, kind: "money_vs_oracle", product: shown, oracle: s / 100 });
      const T = truth.clients[cl.id].issues.find((i) => i.market === mk.market && i.class === 'unexplained_charge' && i.firstDay === f.firstDay);
      if (T) { stats.truthMatched++; if (c2(T.money) !== c2(shown ?? 0)) D({ id, rule: 'D7', finding: f.id, kind: 'money_vs_truth', product: shown, truth: T.money }); }
    }
  }
  // totals: recompute per currency/state in cents from findings alone
  const tot = {}; for (const f of rep.findings) { const cur = f.currency; if (!cur) continue; const st = f.claimState; const v = st === 'claimable' ? f.money : st === 'needs_review' ? (f.money ?? f.extraMoney) : st === 'estimate_only' ? f.extraMoney : null; if (v == null) continue; (tot[cur] ??= { claimable: 0, needsReview: 0, estimate: 0 })[st === 'claimable' ? 'claimable' : st === 'needs_review' ? 'needsReview' : 'estimate'] += c2(v); }
  for (const [cur, b] of Object.entries(rep.totals?.byCurrency ?? {})) for (const k of ['claimable', 'needsReview', 'estimate']) { const want = tot[cur]?.[k] ?? 0; if ((b[k]?.minor ?? 0) !== want) D({ id, rule: 'TOTAL', kind: 'total_vs_oracle', currency: cur, bucket: k, product: b[k]?.minor, oracle: want }); }
  for (const cur of Object.keys(tot)) if (!rep.totals?.byCurrency?.[cur]) D({ id, rule: 'TOTAL', kind: 'currency_missing_in_totals', currency: cur });
  // truth issues the product did not report at all (detection, informational)
  for (const i of truth.clients[cl.id].issues.filter((i) => i.market === mk.market)) { const hit = rep.findings.some((f) => f.sku === i.sku || (!f.sku && !i.sku)); if (!hit) D({ id, rule: 'TRUTH', kind: 'seeded_issue_without_finding(informational)', issue: i.id, money: i.money }); }
}
const byKind = {}; for (const d of disc) { const k = d.rule + ':' + d.kind; byKind[k] = (byKind[k] ?? 0) + 1; }
console.log(JSON.stringify({ stats, discrepancyCounts: byKind }, null, 1));
if (outFile) fs.writeFileSync(outFile, JSON.stringify(disc, null, 1));
for (const d of disc.filter((d) => !/informational/.test(d.kind)).slice(0, 12)) console.log(JSON.stringify(d));
