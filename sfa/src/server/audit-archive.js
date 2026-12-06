// The archive that receives audit entries when the live log reaches its cap (round 8 security L2). One JSON object per line, appended
// and never rewritten, so the file can be read back entry by entry and nothing that left the live log is lost. It sits beside the state
// file in the data directory and is written 0600, like the rest of it.
import { appendFileSync } from 'node:fs';

export const archiveTo = (path) => (dropped) => {
  if (!Array.isArray(dropped) || dropped.length === 0) return;
  appendFileSync(path, dropped.map((e) => JSON.stringify(e)).join('\n') + '\n', { mode: 0o600 });
};
