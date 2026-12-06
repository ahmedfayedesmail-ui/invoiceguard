import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { referral, dimensions } from './oracle-ext.mjs';
const dir = process.argv[2]; const res = {};
for (const c of readdirSync(dir).filter((x) => x.startsWith('case-')).sort()) {
  const p = `${dir}/${c}`;
  const fs = readdirSync(p).filter((f) => /^settlement-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11)));
  const rd = (f) => ({ name: f, text: readFileSync(`${p}/${f}`).toString('utf8') });
  const inp = JSON.parse(readFileSync(`${p}/inputs.json`, 'utf8'));
  const R = referral(fs.map(rd)); const D = dimensions(existsSync(`${p}/fee-preview.txt`) ? rd('fee-preview.txt') : undefined, inp.declared || []);
  res[c] = { findings: [...R.findings, ...D.findings], referralExcluded: R.excluded, dimSkipped: D.skipped, dimNoPreview: D.noPreview };
}
process.stdout.write(JSON.stringify(res));
