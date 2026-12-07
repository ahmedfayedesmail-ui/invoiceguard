// Runs the financial layer over the peer fixture package, one scenario at a time. Only entities.json is read, so every
// conclusion here comes from the objects and not from the package's own description of itself.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { datasetFromPeerEntities, reconcile } from '../src/process/finance/index.js';
import { formatMinor } from '../src/report/money.js';

const ROOT = new URL('../fixtures/third-party/peer-fixtures/', import.meta.url);
const scenarios = readdirSync(ROOT).filter((d) => statSync(new URL(d + '/', ROOT)).isDirectory()).sort();

const money = (m, c) => (m === null || m === undefined ? '-' : formatMinor(m, c));
let clean = 0;
let withFindings = 0;
let inexpressible = 0;
for (const name of scenarios) {
  const entities = JSON.parse(readFileSync(new URL(name + '/entities.json', ROOT), 'utf8'));
  const built = datasetFromPeerEntities(entities);
  if (!built.ok) {
    inexpressible++;
    console.log(name.padEnd(32) + 'not expressed: ' + built.notes[0]);
    continue;
  }
  const r = reconcile(built.dataset);
  const c = r.totals.currency;
  const shape = built.counts.invoices + ' inv, ' + built.counts.payments + ' pay, ' + built.counts.settlements + ' stl (' + built.counts.settlementLines + ' lines), ' + built.counts.payouts + ' po, ' + built.counts.bankTransactions + ' btx, ' + built.counts.claims + ' claims';
  if (r.ok) {
    clean++;
    console.log(name.padEnd(32) + 'closes      ' + shape + '; invoiced ' + money(r.totals.invoicedMinor, c) + ', open ' + money(r.totals.openMinor, c) + ', settled ' + money(r.totals.settledMinor, c) + ', paid out ' + money(r.totals.paidOutMinor, c));
  } else {
    withFindings++;
    const codes = [...new Set(r.findings.map((f) => f.code))];
    const worst = r.findings.filter((f) => f.differenceMinor !== undefined).slice(0, 2).map((f) => f.code + ' ' + money(f.differenceMinor, c));
    console.log(name.padEnd(32) + 'findings    ' + shape + '; ' + codes.join(', ') + (worst.length ? ' [' + worst.join('; ') + ']' : ''));
  }
}
console.log('scenarios ' + scenarios.length + ': ' + clean + ' close, ' + withFindings + ' with findings, ' + inexpressible + ' not expressed');
