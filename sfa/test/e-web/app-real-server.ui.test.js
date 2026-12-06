// The page a customer loads, under the REAL server and its REAL Content-Security-Policy header. Every other browser test uses tools/serve-app.mjs,
// which sends no policy and serves the package root, so none of them could see that /app 404ed and that the page was blank under the header.
// tools/app-load-measure.mjs starts createApp with webRoot = web/ (as src/server/serve.mjs does), opens /app, follows the redirect, visits each
// shipped route, and prints every console error or warning, page error, failed request and HTTP error it saw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const skip = process.env.SFA_SKIP_UI === '1' && 'SFA_SKIP_UI=1';
let R;
test.before(() => {
  if (skip) return;
  const r = spawnSync(process.execPath, ['tools/app-load-measure.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 90000, maxBuffer: 8 * 1024 * 1024 });
  const line = String(r.stdout).split('\n').find((l) => l.startsWith('RESULT '));
  assert.ok(line, 'the measurement printed no RESULT: ' + String(r.stderr).slice(0, 400));
  R = JSON.parse(line.slice(7));
});

test('AR-1 /app lands on the page (HTTP 200 at /app/index.html), not on a 404', { skip }, () => {
  assert.equal(R.entry.status, 200); assert.equal(R.entry.finalUrl, '/app/index.html');
});
test('AR-2 the header it was served under is the strict one: script-src self only, no unsafe-inline or hash for scripts', { skip }, () => {
  const csp = R.entry.csp; assert.ok(csp, 'no CSP header');
  const script = /script-src ([^;]*)/.exec(csp)[1]; assert.equal(script.trim(), "'self'");
});
test('AR-3 loading the page raises no CSP violation, console error or warning, page error, failed request or HTTP error', { skip }, () => {
  assert.deepEqual(R.entry.log, []);
});
for (const route of ['/', '/process', '/data']) {
  test(`AR-4 route ${route} draws its screen and raises nothing`, { skip }, () => {
    const v = R.routes[route]; assert.ok(v.viewChars > 20, `#view has ${v.viewChars} characters`); assert.deepEqual(v.log, []);
  });
}

// Advanced mode and a 375 px phone, under the same real server and header (added Dec 6, the owner's mobile rule). Each of the 4 combinations must draw every route, raise nothing,
// have the mode actually switched, scroll no sideways, and offer a mode control that is on screen.
for (const key of ['simple@1280', 'advanced@1280', 'simple@375', 'advanced@375']) {
  test(`AR-5 ${key}: every route draws, raises nothing, the mode took effect and the page does not scroll sideways`, { skip }, () => {
    const c = R.combos[key]; assert.ok(c, 'no record for ' + key);
    for (const [route, v] of Object.entries(c)) {
      assert.ok(v.chars > 20, `${key} ${route}: #view has ${v.chars} characters`); assert.deepEqual(v.log, [], `${key} ${route}`);
      assert.equal(v.mode, v.modeAsked === 'advanced' ? 'advanced' : v.mode === 'advanced' ? 'x' : 'simple', `${key} ${route}: mode did not take effect`);
      assert.ok(v.docW <= v.winW, `${key} ${route}: the page is ${v.docW}px wide in a ${v.winW}px window`);
      assert.equal(v.clickError, null, `${key} ${route}: the mode control could not be clicked`); assert.ok(v.modeVisible, `${key} ${route}: the mode control is not on screen (on a phone it is in the More sheet)`);
    }
  });
}
