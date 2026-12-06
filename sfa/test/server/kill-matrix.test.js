// Round 4 H1/H4 acceptance: kill -9 at a rename the server performs, restart, and require the committed state to be internally
// consistent. The reviewer's 48-point matrix is the reference; this is the part of it that runs with the suite, on the new design.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const PRELOAD = join(ROOT, 'test/support/crash-preload.mjs');

const start = (dir, env = {}) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, ['--import', PRELOAD, join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('no url: ' + out)); }, 20000);
  p.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/[^\s]+)/.exec(out); if (m) { clearTimeout(timer); resolve({ p, url: m[1], out }); } });
  p.stderr.on('data', (d) => { out += d; });
  p.on('exit', (code) => { clearTimeout(timer); if (code && code !== 0 && !/running at/.test(out)) reject(new Error('serve exited ' + code + ': ' + out.slice(-300))); });
});

const call = async (url, method, path, { cookie, body } = {}) => {
  const r = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json', Origin: url, ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null, setCookie: r.headers.get('set-cookie') };
};

const consistency = (dir) => {
  const file = join(dir, 'state.json');
  // Round 6 M2: an anonymous refusal no longer commits the state, so a run killed before its first attributed change leaves no
  // state.json at all. Nothing was acknowledged in that case, so there is nothing to disagree with: that is only acceptable while the
  // installation has never committed (no layout marker) and no journal entry is waiting to be applied.
  if (!existsSync(file)) {
    const committed = existsSync(join(dir, 'layout.json'));
    const pending = (() => { try { return readdirSync(join(dir, '.journal')).some((n) => n.endsWith('.json')); } catch { return false; } })();
    if (!committed && !pending) return [];
    return ['no state.json'];
  }
  const state = JSON.parse(readFileSync(file, 'utf8'));
  const aud = state.audit.entries; const issues = [];
  const ok = (e) => aud.filter((x) => x.event === e && x.outcome === 'ok');
  const reg = state.registry; const org = reg.orgs[0];
  if (ok('client_added').length && !org.clients.some((c) => c.id === 'K1')) issues.push('audit client_added, no client');
  if (org.clients.some((c) => c.id === 'K1') && !ok('client_added').length) issues.push('client exists, no audit');
  const u = reg.users.find((x) => x.displayId === 'kuser');
  if (ok('user_added').length && !u) issues.push('audit user_added, no user');
  if (u && !state.invites.some((i) => i.userKey === u.userKey)) issues.push('user with no invitation (orphan)');
  const redeemed = ok('invite_redeemed').some((e) => e.target === 'kuser');
  if (u && redeemed && !state.credentials.users.some((c) => c.userKey === u.userKey)) issues.push('audit says redeemed, no credential');
  if (u && state.credentials.users.some((c) => c.userKey === u.userKey) && state.invites.some((i) => i.userKey === u.userKey && !i.usedAt)) issues.push('credential set, token still unused (replayable)');
  if (ok('grant_added').length && !org.grants.some((g) => g.roleId === 'viewer' && g.scope?.level === 'org')) issues.push('audit grant_added, no grant');
  if (!state.audit.head || state.audit.head.seq !== aud.length) issues.push('audit head does not match the entries');
  return issues;
};

test('KM-1 a kill -9 at a commit never leaves the state disagreeing with its audit trail (round 4 H1/H4)', async () => {
  for (const [when, nth] of [['before', 2], ['after', 2], ['before', 3], ['after', 3], ['before', 4], ['after', 4]]) {
    const dir = mkdtempSync(join(tmpdir(), 'sfa-km-'));
    const b = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(b.status, 0, b.stderr);
    const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
    assert.ok(password, 'bootstrap printed no password');
    const first = await start(dir, { CRASH: `${when}:state.json:${nth}` });
    const login = await call(first.url, 'POST', '/api/session', {}, { displayId: 'owner', password });
    const cookie = String(login.setCookie ?? '').split(';')[0];
    try {
      await call(first.url, 'POST', '/api/clients', { cookie }, { id: 'K1', name: 'k1' });
      const made = await call(first.url, 'POST', '/api/org/users', { cookie }, { displayId: 'kuser', name: 'kuser' });
      if (made.body?.inviteToken) await call(first.url, 'POST', '/api/invites/redeem', {}, { token: made.body.inviteToken, password: 'kuser-password-123' });
    } catch { /* the kill is the point */ }
    await new Promise((r) => { first.p.once('exit', r); setTimeout(r, 4000); });
    if (first.p.signalCode !== 'SIGKILL') first.p.kill('SIGKILL');
    const second = await start(dir);
    second.p.kill('SIGTERM');
    const issues = consistency(dir);
    assert.deepEqual(issues, [], `kill ${when} state.json#${nth} left: ` + issues.join('; '));
    rmSync(dir, { recursive: true, force: true });
  }
});
