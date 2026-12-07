// Some tests read files that live ABOVE the sfa/ project directory: docs/product/forbidden-claims.json, docs/RUNBOOK-HOSTING.md,
// public/local/engine.js. On the authoring repo those resolve; a verifier who applies a patch to an sfa-only export gets ENOENT
// and reads it as a product red, when it is packaging (parent report, 03:04). One resolver, four candidates: the git top level,
// the same path under sfa/ inside it, the project root, and the directory above the project root.
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
export const repoRoot = (() => {
  try { return execFileSync('git', ['-C', projectRoot, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(); } catch { return projectRoot; }
})();

/** Absolute path to a repo-relative file, or null when this tree does not contain it. Never throws. */
export function resolveRepoFile(rel) {
  for (const p of [repoRoot + '/' + rel, repoRoot + '/sfa/' + rel, projectRoot + rel, projectRoot + '../' + rel]) if (existsSync(p)) return p;
  return null;
}

/** The reason a test gives when the file is not in this tree: a skip with words, never a pass and never a bare ENOENT. */
export const missingFileReason = (rel) => `${rel} is not in this tree: it lives above the sfa/ export. Export the repo root as well as sfa/, or the verifier cannot resolve it.`;
