// Builds public/local/engine.js: the server app's parsing, checks and PDF code, bundled for the browser.
// Dev tool (esbuild and buffer are devDependencies). The output is committed, so deploys need no build.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), w = (p) => join(root, 'web', p);
const redirect = { name: 'redirect', setup(b) {
  b.onResolve({ filter: /^node:fs$/ }, () => ({ path: w('shim-fs.js') }));
  b.onResolve({ filter: /^node:crypto$/ }, () => ({ path: w('shim-crypto.js') }));
  b.onResolve({ filter: /^pdfkit$/ }, () => ({ path: join(root, 'node_modules/pdfkit/js/pdfkit.standalone.js') }));
  b.onResolve({ filter: /\/db\.js$/ }, (a) => a.importer.startsWith(join(root, 'src')) ? { path: w('stub-db.js') } : undefined);
} };
const r = await build({ entryPoints: [w('engine-entry.js')], bundle: true, format: 'esm', platform: 'browser', preserveSymlinks: true, outfile: join(root, 'public/local/engine.js'),
  inject: [w('buffer-shim.js')], plugins: [redirect], loader: { '.json': 'json' }, define: { 'process.env.PDF_CACHE_MB': '"64"', 'process.env.RULES_ASOF': 'undefined', 'global': 'globalThis' }, legalComments: 'none', metafile: true, logLevel: 'info' });
const ins = Object.keys(r.metafile.inputs).filter(f => f.startsWith('src/') || f.startsWith('web/'));
console.log('inputs from our code:', ins.join(', '));

// Problem loop bundle (separate file: the loop never shares a module with the issuing code).
const r2 = await build({ entryPoints: [w('loop-entry.js')], bundle: true, format: 'esm', platform: 'browser', preserveSymlinks: true, outfile: join(root, 'public/local/loop-engine.js'),
  inject: [w('buffer-shim.js')], plugins: [redirect], loader: { '.json': 'json' }, define: { 'global': 'globalThis' }, legalComments: 'none', metafile: true, logLevel: 'info' });
console.log('loop inputs from our code:', Object.keys(r2.metafile.inputs).filter(f => f.startsWith('src/') || f.startsWith('web/')).join(', '));

// Entitlement Registry Phase 1 bundle (separate file: isolated from issuing, repair, db, vies, and server modules).
const r3 = await build({ entryPoints: [w('entitlement-entry.js')], bundle: true, format: 'esm', platform: 'browser', preserveSymlinks: true, outfile: join(root, 'public/local/entitlement-engine.js'),
  inject: [w('buffer-shim.js')], plugins: [redirect], loader: { '.json': 'json' }, define: { 'global': 'globalThis' }, legalComments: 'none', metafile: true, logLevel: 'info' });
console.log('entitlement inputs from our code:', Object.keys(r3.metafile.inputs).filter(f => f.startsWith('src/') || f.startsWith('web/') || f.startsWith('rules/')).join(', '));
