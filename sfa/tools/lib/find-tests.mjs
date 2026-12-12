// Recursive test discovery. A test file that imports puppeteer counts as a browser test whatever its name (an isolated copy has no node_modules). Browser tests are named ui.test.js or *.ui.test.js and are excluded when browser:false.
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
export function findTests(root, { browser = true } = {}) {
  const out = [];
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.test.js')) { if (!browser && (n === 'ui.test.js' || n.endsWith('.ui.test.js') || /puppeteer/.test(readFileSync(p, 'utf8')))) continue; out.push(relative(root, p)); } } };
  walk(join(root, 'test'));
  // The finance lane keeps its tests with its modules (sfa/process/finance/test). They are part of the
  // suite, not a side directory: a green run that skipped them would claim coverage it does not have.
  walk(join(root, 'process/finance/test'));
  // SFA_TEST_DIRS=v1,test/a-engine,test/contracts restricts the set (v1 = the frozen top-level test/*.test.js). Used for a restricted, fully green mutation run; never set in a normal run.
  const only = (process.env.SFA_TEST_DIRS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const ex = (process.env.SFA_TEST_EXCLUDE || '').split(',').filter(Boolean); // exact files, for tests that import outside sfa/ and cannot run in the isolated mutation copy
  if (ex.length) { for (let i = out.length - 1; i >= 0; i--) if (ex.includes(out[i])) out.splice(i, 1); }
  if (only.length) return out.filter((f) => only.some((o) => (o === 'v1' ? !f.slice(5).includes('/') : f.startsWith(o.replace(/\/$/, '') + '/'))));
  return out;
}
