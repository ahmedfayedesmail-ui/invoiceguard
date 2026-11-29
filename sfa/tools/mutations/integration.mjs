// Mutation manifest for the integration lead's PIPE tests (test/integration/pipeline.test.js). Ids 900+.
export default [
  { id: 900, m: ['PIPE a finding present in report.json is dropped from findings.csv', 'src/report/findings-csv.js', '  findings.forEach((f, i) => {', '  findings.slice(0, -1).forEach((f, i) => {'] },
  { id: 901, m: ['PIPE report.json totals no longer name the findings left out of every bucket', 'src/report/totals.js', 'excluded: resolved.excluded, source: resolved.source', 'excluded: [], source: resolved.source'] },
];
