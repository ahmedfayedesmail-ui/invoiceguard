// Mutation manifest for the integration lead's PIPE tests (test/integration/pipeline.test.js). Ids 900+.
export default [
  { id: 900, m: ['PIPE a finding present in report.json is dropped from findings.csv', 'src/report/findings-csv.js', '  findings.forEach((f, i) => {', '  findings.slice(0, -1).forEach((f, i) => {'] },
  { id: 901, m: ['PIPE report.json totals no longer name the findings left out of every bucket', 'src/report/totals.js', 'excluded: resolved.excluded, source: resolved.source', 'excluded: [], source: resolved.source'] },
  { id: 902, m: ['PIPE findings.csv carries a row that no finding in report.json maps to', 'src/report/findings-csv.js', '  for (const x of resolved.excluded) {', "  { const ghost = Object.fromEntries(FINDINGS_HEADER.map((h) => [h, ''])); ghost.finding_id = 'finding-9-deadbeef'; ghost.rule = 'D1'; out.push(csvRow(FINDINGS_HEADER.map((h) => ghost[h]))); }\n  for (const x of resolved.excluded) {"] },
  { id: 730, m: ['S-29 marketList prints raw marketplace values from the file', 'src/engine/derive/windows.js', "plainList(markets, 'marketplace').join(', ')", "markets.join(', ')"] },
];
