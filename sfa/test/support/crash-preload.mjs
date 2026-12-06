// Fault injection preload (test-only, loaded with node --import). Env:
//   CRASH="before:invites.json:1"  SIGKILL this process just BEFORE the 1st rename onto invites.json (tmp file written, target untouched)
//   CRASH="after:credentials.json:1" SIGKILL just AFTER the 1st rename onto credentials.json
//   FAILFILE=/path : while that path exists, every rename onto a name listed in FAILNAMES (comma list) throws EIO
import fs, { existsSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
const real = fs.renameSync; const counts = {};
const [when, name, nth] = (process.env.CRASH || '').split(':');
const failNames = (process.env.FAILNAMES || '').split(',').filter(Boolean);
fs.renameSync = (a, b) => {
  const base = basename(String(b));
  if (process.env.FAILFILE && existsSync(process.env.FAILFILE) && failNames.includes(base)) { const e = new Error('EIO: injected write failure'); e.code = 'EIO'; throw e; }
  const arm = name === base && (counts[base] = (counts[base] ?? 0) + 1) === Number(nth || 1);
  if (arm && when === 'before') process.kill(process.pid, 'SIGKILL');
  const out = real(a, b);
  if (arm && when === 'after') process.kill(process.pid, 'SIGKILL');
  return out;
};
syncBuiltinESMExports();
