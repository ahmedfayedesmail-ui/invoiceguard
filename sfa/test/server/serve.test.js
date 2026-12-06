// Wave 5.1 Phase 3: the app starts the way the bootstrap tells the user it starts, and refuses to start when a file fails closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const boot = (dir) => spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', dir, '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8' });

const start = (dir) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('serve did not print a URL: ' + out)); }, 20000);
  p.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/[^\s]+)/.exec(out); if (m) { clearTimeout(timer); resolve({ p, url: m[1], out }); } });
  p.stderr.on('data', (d) => { out += d; });
  p.on('exit', (code) => { clearTimeout(timer); if (code !== 0) reject(new Error('serve exited ' + code + ': ' + out)); });
});

test('SV-1 bootstrap then npm start: the sign-in page and the admin page answer over the socket', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const { p, url } = await start(dir);
  try {
    const signIn = await fetch(url + '/login'); assert.equal(signIn.status, 200);
    const admin = await fetch(url + '/admin'); assert.equal(admin.status, 401);
    const api = await fetch(url + '/api/clients'); assert.equal(api.status, 401);
  } finally { p.kill('SIGTERM'); }
});

test('SV-2 a truncated audit log stops the start with a reason instead of loading', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-bad-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const file = join(dir, 'audit.json'); const saved = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...saved, entries: [] }));
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /audit log/i);
});

test('SV-3 a data directory with no registry stops the start and says how to bootstrap', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-empty-'));
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bootstrap/);
});

test('SV-4 what an admin changes survives a restart, and so does the audit trail', async () => {
  // A security reviewer added a user and a client, restarted, and found both gone while audit.json still held only the bootstrap
  // entry: registry, credentials and audit were written once at bootstrap and never again. A restart silently erased the record.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-persist-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'bootstrap printed no password: ' + b.stdout);
  const first = await start(dir);
  let cookie;
  try {
    const login = await fetch(first.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    assert.equal(login.status, 200);
    cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    assert.match(cookie, /^sfa_session=/);
    const addClient = await fetch(first.url + '/api/clients', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify({ id: 'acme', name: 'Acme Trading' }) });
    assert.equal(addClient.status, 201);
    const addUser = await fetch(first.url + '/api/org/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify({ displayId: 'nadia', name: 'Nadia Saleh', roleId: 'accountant' }) });
    assert.equal(addUser.status, 201);
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }

  const second = await start(dir);
  try {
    const again = await fetch(second.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: second.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    assert.equal(again.status, 200, 'the owner could not sign in after a restart');
    const c2 = String(again.headers.get('set-cookie') ?? '').split(';')[0];
    const clients = await fetch(second.url + '/api/clients', { headers: { Cookie: c2 } });
    assert.equal(clients.status, 200);
    const list = await clients.json();
    assert.ok(list.clients.some((c) => c.id === 'acme'), 'the client was lost: ' + JSON.stringify(list));
    const users = await (await fetch(second.url + '/api/org/users', { headers: { Cookie: c2 } })).json();
    assert.ok(users.users.some((u) => u.name === 'Nadia Saleh'), 'the person was lost: ' + JSON.stringify(users));
    const audit = await (await fetch(second.url + '/api/org/audit', { headers: { Cookie: c2 } })).json();
    const events = audit.entries.map((e) => e.event);
    assert.ok(events.includes('client_added'), 'client_added is not in the log: ' + events.join(','));
    assert.ok(events.includes('user_added'), 'user_added is not in the log: ' + events.join(','));
    assert.ok(audit.head.seq >= 4, 'the head did not move: ' + JSON.stringify(audit.head));
  } finally { second.p.kill('SIGTERM'); }
});

test('SV-REDEEM a redeemed invitation survives a restart, and the same token cannot be used twice (round 3 C1)', async () => {
  // A round-3 security reviewer redeemed an invitation, signed in as the new person, restarted, and found the account gone while the
  // token still worked: `guarded` persisted synchronously around an async redeem, so the pre-redemption state was written and the
  // redemption's writes never were. The token could be replayed after every restart.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-redeem-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'bootstrap printed no password: ' + b.stdout);
  const first = await start(dir);
  let token;
  const newPassword = 'a-very-long-password-1';
  try {
    const login = await fetch(first.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    assert.equal(login.status, 200);
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const invite = await fetch(first.url + '/api/org/invites', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify({ displayId: 'sara', roleId: 'accountant', scope: { level: 'org' } }) });
    const inviteBody = await invite.json();
    assert.equal(invite.status, 201, 'the invitation was refused: ' + JSON.stringify(inviteBody));
    token = inviteBody.token;
    assert.ok(token);
    const redeem = await fetch(first.url + '/api/invites/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ token, password: newPassword }) });
    const redeemBody = await redeem.json();
    assert.equal(redeem.status, 201, 'the redemption was refused: ' + JSON.stringify(redeemBody));
    // On disk, before any restart: the person, their credential and the used token.
    // The state is one commit unit now: the person, their credential and the used token are in the same file (round 4 H1/H4).
    const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    const saved = state.registry;
    assert.ok(saved.users.some((u) => u.displayId === 'sara'), 'the redeemed person was never written to the registry');
    const creds = state.credentials;
    const saraKey = saved.users.find((u) => u.displayId === 'sara').userKey;
    assert.ok(creds.users.some((u) => u.userKey === saraKey), 'the redeemed password was never written');
    const invites = state.invites;
    assert.ok(invites.every((i) => i.usedAt !== null), 'the used token was written as unused');
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }

  const second = await start(dir);
  try {
    const again = await fetch(second.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: second.url }, body: JSON.stringify({ displayId: 'sara', password: newPassword }) });
    assert.equal(again.status, 200, 'the person could not sign in after a restart: their account was not persisted');
    const replay = await fetch(second.url + '/api/invites/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: second.url }, body: JSON.stringify({ token, password: 'another-long-password-2' }) });
    assert.equal(replay.status, 400, 'a used token was accepted again after a restart (' + replay.status + ')');
  } finally { second.p.kill('SIGTERM'); await new Promise((r) => second.p.once('exit', r)); }
});

test('SV-M4 a data directory whose invitations file is gone refuses to start (round 3 M4)', () => {
  // Round 3 M4: a missing invites.json loaded as an empty set, so the server started happily, every invitation an admin had handed
  // out stopped working, and nothing said so. It is written with every administrative change, so its absence is a loss, not a fresh
  // start: the server refuses to start and says what to restore.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-m4-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  rmSync(join(dir, 'invites.json'));
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, 'the server started with no invitations file: ' + r.stdout);
  assert.match(r.stderr, /invitations file/i);
});

test('SV-GUARD-LINT every administrative persist goes through the async-aware path (round 3 C1 follow-up)', () => {
  // C1 was an async change wrapped by a synchronous persist: the write happened, the change had not. guarded now handles both, so
  // the only way to reintroduce it is to persist somewhere that is not guarded. This fails if a persistAdmin() call appears outside
  // persistAfter or guarded, and if guarded loses its promise branch.
  const src = readFileSync(join(ROOT, 'src/server/serve.mjs'), 'utf8');
  const region = (name) => { const at = src.indexOf('const ' + name + ' ='); assert.ok(at > 0, name + ' is gone from serve.mjs'); const next = src.indexOf('\n  const ', at + 1); return src.slice(at, next === -1 ? src.length : next); };
  const allowed = [region('commitNow'), region('flush'), region('markDirty')].join('\n');
  // Round 4: the commit itself lives in commitNow/flush, and every persist goes through markDirty. The lint now pins the same rule
  // for the new shape: the only journal.commit call is inside commitNow, and commitNow is only reached through flush or markDirty.
  const calls = [...src.matchAll(/journal\.commit\(/g)].map((m) => m.index);
  assert.equal(calls.length, 1, 'journal.commit is called ' + calls.length + ' times: every commit must go through commitNow');
  for (const at of calls) {
    const inside = [region('commitNow'), region('flush'), region('markDirty')].some((r) => { const i = src.indexOf(r); return at >= i && at < i + r.length; });
    assert.ok(inside, 'journal.commit is called outside commitNow/flush/markDirty at offset ' + at);
  }
  assert.match(region('guarded'), /typeof out\.then === 'function'|\.then\(/, 'guarded lost the branch that waits for an async change');
  assert.ok(allowed.includes('commitNow'), 'commitNow is missing');
});

test('SV-SECLOG an unattributed refusal is written to the server log even though no org audit shows it (round 3 M3)', async () => {
  // Anonymous events cannot be attributed to an organization without inventing an owner, so no org's audit view shows them. They are
  // still recorded: the audit file holds them, and the server log says so where an operator can see it.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-seclog-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const p = spawn(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8' });
  let out = '';
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('no url: ' + out)); }, 20000);
    p.stdout.on('data', (d) => { out += d; const m = /running at (http:\/\/[^\s]+)/.exec(out); if (m) { clearTimeout(timer); resolve(m[1]); } });
    p.stderr.on('data', (d) => { out += d; });
  });
  try {
    const r = await fetch(url + '/api/not-a-route');
    assert.ok([404, 401, 403].includes(r.status), 'unexpected status ' + r.status);
    await new Promise((res) => setTimeout(res, 300));
  } finally { p.kill('SIGTERM'); }
  assert.match(out, /"event":"security"/, 'the refusal is not in the server log: ' + out.slice(-400));
  assert.match(out, /not-a-route/);
});

test('SV-C1 a data directory inside the repository refuses to start (round 4 C1)', () => {
  // The data directory holds credential hashes, the registry, invitations and the audit log. It used to default to ./data inside the
  // repository, one traversal away from being served; now a --dir inside the repository (or the web root) stops the start.
  const inside = join(ROOT, 'data-c1-probe');
  mkdirSync(inside, { recursive: true });
  try {
    const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', inside, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 1, 'the server started with its data inside the served repository');
    assert.match(r.stderr, /inside .*serves|Put it outside the repository/i);
  } finally { rmSync(inside, { recursive: true, force: true }); }
});

test('SV-H2 a change that fails to write is not left live in memory (round 4 H2)', async () => {
  // Round 4 H2: the snapshot held the live org objects, so restore() put the same mutated objects back. A change answered 500 stayed
  // in memory, and the next successful write made it durable without anyone being told it was made.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-h2-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'bootstrap printed no password: ' + b.stdout);
  const { p, url } = await start(dir);
  try {
    const login = await fetch(url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ displayId: 'owner', password }) });
    assert.equal(login.status, 200);
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    // The data directory turns read-only, so the write behind the change must fail.
    chmodSync(dir, 0o500);
    const refused = await fetch(url + '/api/org/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url, Cookie: cookie }, body: JSON.stringify({ displayId: 'phantom', name: 'Phantom', roleId: 'viewer' }) });
    assert.ok(refused.status >= 500, 'the write failure answered ' + refused.status);
    chmodSync(dir, 0o700);
    const after = await (await fetch(url + '/api/org/users', { headers: { Cookie: cookie } })).text();
    assert.ok(!after.includes('phantom'), 'a change that failed to write is live in memory: ' + after.slice(0, 300));
  } finally { p.kill('SIGTERM'); }
});


test('SV-H2B a grant whose write fails is not live and does not become durable later (round 4 H2, reviewer script 03 T1)', async () => {
  // The reviewer's T1, reproduced without a fault-injection preload: registry.json is replaced by a directory, so the rename that
  // writes it fails and only that file's write fails. The grant answered 500, the grantee could use it, and the next successful
  // admin write made it durable. This is the case SV-H2 could not reproduce.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-h2b-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'bootstrap printed no password: ' + b.stdout);
  const { p, url } = await start(dir);
  try {
    const login = await fetch(url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const made = await fetch(url + '/api/org/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url, Cookie: cookie }, body: JSON.stringify({ displayId: 'nadia', name: 'Nadia Saleh', roleId: 'viewer' }) });
    assert.equal(made.status, 201);
    const nadia = (await made.json()).userKey;
    // Now make exactly the state write fail: state.json becomes a directory, so the rename that commits it cannot land.
    rmSync(join(dir, 'state.json'));
    mkdirSync(join(dir, 'state.json'));
    const grant = await fetch(url + '/api/org/grants', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url, Cookie: cookie }, body: JSON.stringify({ userKey: nadia, roleId: 'accountant', scope: { level: 'org' } }) });
    assert.ok(grant.status >= 500, 'the failing write answered ' + grant.status);
    rmSync(join(dir, 'state.json'), { recursive: true });
    const users = await (await fetch(url + '/api/org/users', { headers: { Cookie: cookie } })).json();
    const row = users.users.find((u) => u.userKey === nadia);
    assert.deepEqual(row.roles.map((r) => r.roleId), ['viewer'], 'a grant that failed to write is live in memory: ' + JSON.stringify(row.roles));
    // A later successful admin write must not carry the phantom grant to disk.
    const team = await fetch(url + '/api/org/teams', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url, Cookie: cookie }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
    assert.equal(team.status, 201);
    const onDisk = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    assert.equal(onDisk.registry.orgs[0].grants.some((g) => g.userId === nadia && g.roleId === 'accountant'), false, 'the next successful write made the failed grant durable');
  } finally { p.kill('SIGTERM'); }
});

test('SV-JOURNAL a crash between the commit and the cleanup is applied at start, and a change that was never committed is discarded (round 4 H1/H4)', async () => {
  // The state is one commit unit. A journal entry with a commit marker happened and is applied before the server answers anything; an
  // entry without a marker did not happen and is discarded, so nothing was ever told about it.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-journal-serve-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  assert.ok(password, 'bootstrap printed no password: ' + b.stdout);
  const first = await start(dir);
  let userKey;
  try {
    const login = await fetch(first.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const made = await fetch(first.url + '/api/org/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify({ displayId: 'omar', name: 'Omar', roleId: 'viewer' }) });
    assert.equal(made.status, 201);
    userKey = (await made.json()).userKey;
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  // Adding a person is one commit: the person and their invitation are in the same file, so a kill cannot leave one without the other.
  const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  assert.ok(state.registry.users.some((u) => u.userKey === userKey), 'the person is not in the committed state');
  assert.ok(state.invites.some((i) => i.userKey === userKey), 'the invitation is not in the same commit as the person');
  // A committed entry a crash left behind: applied at start.
  // Round 6 M5 keyed the marker digest with the audit key, so a forged entry is refused. This fixture writes a marker the way a crash
  // leaves one, with the key, rather than the unkeyed digest it used to write.
  const { createHmac } = await import('node:crypto');
  const auditKey = JSON.parse(readFileSync(join(dir, 'audit.key'), 'utf8')).key;
  // The registry keeps each person twice: `id` on the organization's list (which the users page reads) and `userKey` in the flat
  // list. The first version of this fixture had only `userKey`, so the page listed a null and the entry looked unapplied.
  const crashUser = { id: 'uk-crash', userKey: 'uk-crash', orgId: state.registry.orgs[0].id, displayId: 'crash', name: 'crash' };
  const next = { ...state, registry: { ...state.registry, users: [...state.registry.users, crashUser], orgs: state.registry.orgs.map((o, i) => (i === 0 ? { ...o, users: [...(o.users ?? []), crashUser] } : o)) } };
  const payload = JSON.stringify({ format: 'sfa-state.v1', ...next }, null, 1);
  mkdirSync(join(dir, '.journal'), { recursive: true });
  // The entry has to be NEWER than the state on disk, as a crash between the rename and the cleanup leaves it: the fence added for the
  // round 5 HIGH discards an entry that is older, and a fixture with a made-up low sequence would be testing the wrong thing.
  const crashSeq = String(state.seq ?? '00000000000001-aaaa') + '-crash';
  writeFileSync(join(dir, '.journal', crashSeq + '.json'), payload);
  writeFileSync(join(dir, '.journal', crashSeq + '.commit'), JSON.stringify({ digest: createHmac('sha256', auditKey).update(payload).digest('hex') }));
  const second = await start(dir);
  try {
    const login = await fetch(second.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: second.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const users = await (await fetch(second.url + '/api/org/users', { headers: { Cookie: cookie } })).json();
    const onDisk = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    assert.ok(onDisk.registry.users.some((u) => u.userKey === 'uk-crash'), 'the journal entry did not reach the state file; journal left: ' + JSON.stringify(readdirSync(join(dir, '.journal'))));
    assert.ok(users.users.some((u) => u.userKey === 'uk-crash'), 'not listed; served: ' + JSON.stringify(users.users.map((u) => u.userKey)));
  } finally { second.p.kill('SIGTERM'); await new Promise((r) => second.p.once('exit', r)); }
  // An entry with no marker: discarded, and the server starts on the state it had.
  const stale = JSON.stringify({ format: 'sfa-state.v1', registry: { ...state.registry, users: [] } });
  writeFileSync(join(dir, '.journal', '00000000000010-bbbb.json'), stale);
  const third = await start(dir);
  try {
    const login = await fetch(third.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: third.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    assert.equal(login.status, 200);
  } finally { third.p.kill('SIGTERM'); await new Promise((r) => third.p.once('exit', r)); }
  const after = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  assert.ok(after.registry.users.length > 0, 'an entry without a commit marker was applied');
});

test('L5 a data directory that cannot be written answers 503, not 500, and says what is wrong', async () => {
  // Round 4 L5: a sign-in on a read-only data directory threw from the audit write after the session had been minted, and the answer
  // was a bare 500. A server that cannot write its own record is not broken in the same way as a bug: it cannot do what it promised,
  // and it says so.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-ro-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  const { p, url } = await start(dir);
  try {
    chmodSync(dir, 0o500);
    const r = await fetch(url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const body = await r.json().catch(() => ({}));
    assert.equal(r.status, 503, 'a sign-in on a read-only data directory answered ' + r.status + ' ' + JSON.stringify(body));
    assert.match(String(body.error ?? ''), /storage|unavailable/i, 'the 503 does not say the record could not be written: ' + JSON.stringify(body));
  } finally { chmodSync(dir, 0o700); p.kill('SIGTERM'); }
});

test('L5b an outstanding invitation can be revoked over HTTP, and the token stops working', async () => {
  // Round 4 L5: invites.revoke and admin.revoke had no route, so an invitation that was handed out by mistake could not be taken back
  // before it expired. The reviewer could not test revoke-after-kill because of it.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-revoke-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  const { p, url } = await start(dir);
  try {
    const login = await fetch(url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ displayId: 'owner', password }) });
    assert.equal(login.status, 200);
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url, Cookie: cookie }, body: JSON.stringify(body) });
    const made = await post('/api/org/invites', { displayId: 'newbie', roleId: 'accountant' });
    assert.equal(made.status, 201, 'creating an invitation answered ' + made.status);
    const { token } = await made.json();
    const revoked = await post('/api/org/invites/revoke', { token });
    assert.equal(revoked.status, 200, 'revoking an invitation answered ' + revoked.status);
    assert.equal((await revoked.json()).revoked, true);
    const redeem = await fetch(url + '/api/invites/redeem', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ token, password: 'a-long-password-1' }) });
    assert.equal(redeem.status, 400, 'a revoked invitation was still redeemable');
  } finally { p.kill('SIGTERM'); }
});

test('R5-MED-1 a deleted state file stops the start instead of loading the older files beside it', async () => {
  // Round 5 security MEDIUM: state.json is the committed state. Deleting it made the server fall back to registry.json, which still
  // holds the bootstrap state, so every person added since simply disappeared and the server announced a healthy start.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-nostate-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  const first = await start(dir);
  try {
    const login = await fetch(first.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const made = await fetch(first.url + '/api/clients', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify({ id: 'c1', name: 'Haddad Trading' }) });
    assert.equal(made.status, 201);
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  rmSync(join(dir, 'state.json'), { force: true });
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 6000 });
  assert.equal(r.status, 1, 'the server started with its committed state deleted: ' + r.stdout);
  assert.match(r.stderr, /state\.json/);
});

test('R5-MED-2 + R8-L7 a lost decision mirror is survivable, and a marker with no copy anywhere stops the start', async () => {
  // Round 5 security MEDIUM: an organization whose office-entries file was deleted started with an empty record and only a line in the
  // log, so every decision it had recorded was gone and the start looked healthy. The marker written with the first decision is what
  // makes the difference between "has never recorded one" and "has, and the file is gone".
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-norec-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const orgId = /\((org-[0-9a-f]+)\)/.exec(b.stdout)?.[1];
  assert.ok(orgId, 'bootstrap printed no organization id: ' + b.stdout);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  // A check result for one client, so a decision can be recorded and the store file is written by the product itself.
  writeFileSync(join(dir, 'reports.json'), JSON.stringify({ reports: { [orgId]: { c1: { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [{ id: 'F1', rule: 'fee-preview', claimState: 'claimable', currency: 'USD', money: '12.40' }] } } } } }));
  const first = await start(dir);
  try {
    const login = await fetch(first.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const post = (path, body) => fetch(first.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify(body) });
    assert.equal((await post('/api/clients', { id: 'c1', name: 'Haddad Trading' })).status, 201);
    const found = await (await fetch(first.url + '/api/clients/c1/findings', { headers: { Cookie: cookie } })).json();
    const key = found.findings?.[0]?.key;
    assert.ok(key, 'no finding key was served: ' + JSON.stringify(found));
    const decided = await post('/api/clients/c1/decisions', { findingKey: key, action: 'accept', reason: 'invoice matches the PO' });
    assert.equal(decided.status, 201);
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  const record = join(dir, 'office-entries.' + orgId + '.json');
  assert.ok(existsSync(record), 'the decision did not write a record file: ' + readdirSync(dir).join(', '));
  rmSync(record, { force: true });
  // Round 8 security L7 changed this expectation on purpose: the signed state holds the decision, so a lost readable copy is not an
  // outage. The server starts and the decision is still there. The refusal now belongs to the case where neither copy has it (below).
  const second = await start(dir);
  try {
    const login = await fetch(second.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: second.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const found = await fetch(second.url + '/api/clients/c1/findings', { headers: { Cookie: cookie } });
    assert.equal(found.status, 200, 'the client page data is not served after the mirror was lost: ' + found.status);
    // The state is what holds the decision: it is the commit unit, and the file beside it is only the readable mirror.
    const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    assert.match(JSON.stringify(state), /invoice matches the PO/, 'the decision is gone from the signed state');
  } finally { second.p.kill('SIGTERM'); await new Promise((r) => second.p.once('exit', r)); }
});

test('R8-L7 a marker with no record and no state refuses the start, and names the file', async () => {
  // The half of the rule that must stay: decisions were recorded (the marker says so), the readable copy is gone, and the signed state
  // has nothing for this organization either. Starting empty would drop them silently.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-marker-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const orgId = /\((org-[0-9a-f]+)\)/.exec(b.stdout)?.[1];
  assert.ok(orgId, 'bootstrap printed no organization id: ' + b.stdout);
  writeFileSync(join(dir, 'office-entries.' + orgId + '.json.marker'), JSON.stringify({ format: 'sfa-office-marker.v1', orgId, at: new Date().toISOString() }));
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 6000 });
  assert.equal(r.status, 1, 'the server started with a marker and no record anywhere: ' + r.stdout);
  assert.match(r.stderr, new RegExp('office-entries\\.' + orgId + '\\.json'));
});

// Round 6 M1/M2. These spawn the real server: the commit unit and the audit log are wired in serve.mjs, so a unit test of either
// piece would prove nothing about them being one thing.
const bootWithPassword = (dir) => {
  const b = boot(dir);
  const m = /one-time password \(shown once, not written to any file or log\): (\S+)/.exec(b.stdout + b.stderr);
  assert.ok(m, 'bootstrap did not print a password: ' + b.stdout + b.stderr);
  return m[1];
};
const signIn = async (url, password) => {
  const r = await fetch(url + '/api/session', { method: 'POST', headers: { 'content-type': 'application/json', origin: url }, body: JSON.stringify({ displayId: 'owner', password }) });
  assert.ok(r.status === 200 || r.status === 201, 'sign-in answered ' + r.status);
  const cookie = r.headers.getSetCookie?.()[0] ?? r.headers.get('set-cookie');
  const csrf = r.headers.get('x-sfa-csrf');
  return { cookie: String(cookie).split(';')[0], csrf };
};

test('SV-R6-M1 a change that is rolled back leaves no audit entry claiming it happened', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-rb-'));
  const password = bootWithPassword(dir);
  const { p, url } = await start(dir);
  let s;
  try { s = await signIn(url, password); } finally { /* keep it running for the failed write */ }
  try {
    // The data directory cannot be written, so the commit fails and the server rolls the change back.
    chmodSync(dir, 0o500);
    const failed = await fetch(url + '/api/org/users', { method: 'POST', headers: { 'content-type': 'application/json', origin: url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ displayId: 'ghost1', roleId: 'viewer' }) });
    assert.ok(failed.status >= 500, 'the write was expected to fail while the directory is read-only, got ' + failed.status);
    chmodSync(dir, 0o700);
    // A successful write afterwards commits whatever the audit log holds.
    const ok = await fetch(url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
    assert.equal(ok.status, 201, 'the follow-up write answered ' + ok.status);
  } finally { p.kill('SIGTERM'); }
  const audit = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).audit;
  const claims = (audit.entries ?? []).filter((e) => (e.event === 'user_added' && String(e.target ?? '').includes('ghost1')) || (e.event === 'user_added' && String(e.detail?.displayId ?? '') === 'ghost1'));
  assert.deepEqual(claims, [], 'the audit log claims a person was added who was rolled back');
  const users = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).registry;
  assert.ok(!JSON.stringify(users).includes('ghost1'), 'the rolled-back person is in the state');
});

test('SV-R6-M2 a flood of unauthenticated refusals does not grow the audit log without bound', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-flood-'));
  const password = bootWithPassword(dir);
  const { p, url } = await start(dir);
  try {
    for (let i = 0; i < 60; i++) {
      const r = await fetch(url + '/api/me', { headers: { cookie: 'sfa_session=not-a-session' } });
      assert.equal(r.status, 401);
    }
    // One attributed write afterwards commits whatever the log holds, which is what the flood would have grown.
    const s = await signIn(url, password);
    const ok = await fetch(url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
    assert.equal(ok.status, 201, 'the write after the flood answered ' + ok.status);
  } finally { p.kill('SIGTERM'); }
  const audit = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).audit;
  const anonymous = (audit.entries ?? []).filter((e) => e.actor === 'anonymous' || e.actor === 'unknown');
  assert.ok(anonymous.length <= 5, 'sixty refused requests left ' + anonymous.length + ' anonymous audit entries');
});

test('SV-R6-M4 a decision is in the same commit as the audit entry that records it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-dec-'));
  const password = bootWithPassword(dir);
  // The client page reads a report from reports.json, which is how the product is wired today (H2 will replace this).
  const { p, url } = await start(dir);
  try {
    const s = await signIn(url, password);
    const c = await fetch(url + '/api/clients', { method: 'POST', headers: { 'content-type': 'application/json', origin: url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 'c1', name: 'Alpha' }) });
    assert.equal(c.status, 201, 'client answered ' + c.status);
  } finally { p.kill('SIGTERM'); await new Promise((r) => p.once('exit', r)); }
  // Write a report the way the client page expects it, then start again and record a decision through the UI.
  const reports = join(dir, 'reports.json');
  const finding = { id: 'F-001', rule: 'fee-preview', claimState: 'claimable', currency: 'USD', money: '10.00', sku: 'SKU1' };
  const { findingKey } = await import('../../src/office/findings.js');
  // After the first commit the bootstrap files are tombstones, so the organization id is read from the committed state.
  const orgId = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).registry.orgs[0].id;
  writeFileSync(reports, JSON.stringify({ reports: { [orgId]: { c1: { periodId: 'p1', runId: 'r1', ruleVersion: 'rv1', report: { findings: [finding] } } } } }));
  const second = await start(dir);
  try {
    const s = await signIn(second.url, password);
    const page = await (await fetch(second.url + '/admin/clients/c1', { headers: { cookie: s.cookie } })).text();
    const key = /name="findingKey" value="([^"]+)"/.exec(page)?.[1] ?? findingKey(finding);
    const post = await fetch(second.url + '/admin/clients/c1/decisions', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: second.url, cookie: s.cookie }, body: new URLSearchParams({ csrf: /name="csrf" value="([^"]+)"/.exec(page)?.[1] ?? '', findingKey: key, action: 'accept', reason: 'checked the fee preview' }) });
    assert.ok(post.status === 303 || post.status === 200, 'the decision answered ' + post.status);
  } finally { second.p.kill('SIGTERM'); await new Promise((r) => second.p.once('exit', r)); }
  const state = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const decisions = JSON.stringify(state.office ?? {});
  assert.ok(decisions.includes('accept') || decisions.includes('F-001'), 'the decision is not inside the committed state: ' + Object.keys(state).join(','));
  const auditHasIt = (state.audit.entries ?? []).some((e) => e.event === 'decision_recorded');
  assert.ok(auditHasIt, 'the decision is committed with no audit entry beside it');
});

test('SV-R6-M5c deleting state.json and layout.json together still refuses to start on the bootstrap files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-tomb-'));
  const password = bootWithPassword(dir);
  const first = await start(dir);
  try {
    const s = await signIn(first.url, password);
    const c = await fetch(first.url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: first.url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
    assert.equal(c.status, 201, 'the write answered ' + c.status);
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  rmSync(join(dir, 'state.json'), { force: true });
  rmSync(join(dir, 'layout.json'), { force: true });
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, 'the server started on the bootstrap files after the committed state was deleted');
  assert.match(r.stderr, /tombstone|committed state/i);
});

test('SV-R6-M5d an older signed state put back over the newer one is refused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-rb-'));
  const password = bootWithPassword(dir);
  const first = await start(dir);
  try {
    const s = await signIn(first.url, password);
    await fetch(first.url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: first.url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  const older = readFileSync(join(dir, 'state.json'), 'utf8');
  const second = await start(dir);
  try {
    const s = await signIn(second.url, password);
    await fetch(second.url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: second.url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't2', name: 'Team two' }) });
  } finally { second.p.kill('SIGTERM'); await new Promise((r) => second.p.once('exit', r)); }
  writeFileSync(join(dir, 'state.json'), older);
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, 'an older signed state was accepted');
  assert.match(r.stderr, /older|rollback|put back/i);
});

test('SV-R6-H1 the bootstrap writes where the server reads, and refuses a directory inside the repository', () => {
  const home = mkdtempSync(join(tmpdir(), 'sfa-home-'));
  const b = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--org', 'Haddad Trading', '--display', 'owner'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, HOME: home } });
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /\.sfa\/data/, 'the bootstrap did not use the directory the server defaults to: ' + b.stdout);
  assert.match(b.stdout, /npm start -- --dir/, 'the printed start command does not name the directory it wrote');
  assert.ok(existsSync(join(home, '.sfa', 'data', 'registry.json')), 'nothing was written to the server default');
  // A directory inside the repository is refused, with the same reasoning the server gives.
  const inside = spawnSync(process.execPath, [join(ROOT, 'src/server/bootstrap.mjs'), '--dir', join(ROOT, 'data-h1'), '--org', 'Haddad Trading'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(inside.status, 1, 'the bootstrap wrote a data directory inside the repository');
  assert.match(inside.stderr, /inside|outside the repository/i);
});

test('SV-R7-F1 a state with its signature stripped and layout.json deleted does not start, and the forged grant never goes live', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-f1-'));
  const password = bootWithPassword(dir);
  const first = await start(dir);
  try {
    const s = await signIn(first.url, password);
    const t = await fetch(first.url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: first.url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
    assert.equal(t.status, 201, 'the write answered ' + t.status);
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  // The reviewer's sequence: strip the signature, delete the marker, and edit the state to give a viewer a super-admin grant.
  const saved = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  const { sig: _sig, ...unsigned } = saved;
  const grants = unsigned.registry?.grants ?? [];
  const viewer = (unsigned.registry?.users ?? [])[0];
  grants.push({ userId: viewer?.id ?? 'someone', roleId: 'super_admin', scope: { level: 'org' } });
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ ...unsigned, registry: { ...unsigned.registry, grants } }));
  rmSync(join(dir, 'layout.json'), { force: true });
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, 'the server started on a state whose signature was stripped and whose marker was deleted');
  assert.match(r.stderr, /signature|committed state/i);
});

test('SV-R7-F2 deleting the state, the marker and every tombstone does not start on the bootstrap files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-f2-'));
  const password = bootWithPassword(dir);
  const first = await start(dir);
  try {
    const s = await signIn(first.url, password);
    const t = await fetch(first.url + '/api/org/teams', { method: 'POST', headers: { 'content-type': 'application/json', origin: first.url, cookie: s.cookie, 'x-sfa-csrf': s.csrf }, body: JSON.stringify({ id: 't1', name: 'Team one' }) });
    assert.equal(t.status, 201, 'the write answered ' + t.status);
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  // Every artifact the old rule looked at: the state, the layout marker, and the four tombstones. The audit key keeps the committed
  // sequence, and that is the proof the start now uses.
  for (const name of ['state.json', 'layout.json', 'registry.json', 'credentials.json', 'audit.json', 'invites.json']) rmSync(join(dir, name), { force: true });
  const r = spawnSync(process.execPath, [join(ROOT, 'src/server/serve.mjs'), '--dir', dir, '--port', '0'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, 'the server started with no state at all although the audit key records a committed change');
  assert.match(r.stderr, /committed state|committed the last change|audit key/i);
});

test('R8-H1 a report file imported through the running server shows its findings and survives a restart', async () => {
  // Round 8 UX H1 end to end: the form posts a file, the server writes it beside the rest of the data, and a person sees the findings
  // after a restart. Nothing leaves the machine.
  const dir = mkdtempSync(join(tmpdir(), 'sfa-serve-import-'));
  const b = boot(dir); assert.equal(b.status, 0, b.stderr);
  const password = /one-time password[^:]*:\s*(\S+)/.exec(b.stdout)?.[1];
  const first = await start(dir);
  let location = null;
  try {
    const login = await fetch(first.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    assert.equal((await fetch(first.url + '/api/clients', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: first.url, Cookie: cookie }, body: JSON.stringify({ id: 'c1', name: 'Haddad Trading' }) })).status, 201);
    const page = await fetch(first.url + '/admin/clients/c1', { headers: { Cookie: cookie } });
    const html = await page.text();
    const token = /name="csrf" value="([^"]+)"/.exec(html)?.[1];
    assert.ok(token, 'the client page has no import form');
    const form = new FormData();
    form.set('csrf', token);
    form.set('report', new Blob([JSON.stringify({ periodId: '2026-10', runId: 'r1', ruleVersion: 'rp-1', report: { findings: [{ id: 'F1', rule: 'fee-preview', title: 'per unit went from 3.95 to 8.00', claimState: 'claimable', currency: 'USD', money: '12.40' }] } })], { type: 'application/json' }), 'report.json');
    const posted = await fetch(first.url + '/admin/clients/c1/import', { method: 'POST', headers: { Cookie: cookie, Origin: first.url }, body: form, redirect: 'manual' });
    assert.equal(posted.status, 303, 'the import answered ' + posted.status);
    location = posted.headers.get('location');
  } finally { first.p.kill('SIGTERM'); await new Promise((r) => first.p.once('exit', r)); }
  const second = await start(dir);
  try {
    const login = await fetch(second.url + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: second.url }, body: JSON.stringify({ displayId: 'owner', password }) });
    const cookie = String(login.headers.get('set-cookie') ?? '').split(';')[0];
    const after = await fetch(second.url + String(location), { headers: { Cookie: cookie } });
    const html = await after.text();
    assert.match(html, /per unit went from 3.95 to 8.00/, 'the imported finding is not on the page after a restart');
  } finally { second.p.kill('SIGTERM'); await new Promise((r) => second.p.once('exit', r)); }
});

// Re-review finding 6 (LOW): signoff.request writes the office entry and its audit row, like decisions.write and signoff.write, so it
// has to be wrapped in guarded() too. This is a guard on the source: a kill between the two writes would otherwise leave a sign-off
// with no audit row.
test('SEC-6 the prepare-side sign-off route is wrapped in guarded() with the other two writers', async () => {
  const src = readFileSync(new URL('../../src/server/serve.mjs', import.meta.url), 'utf8');
  const line = /for \(const name of \[([^\]]*)\]\)/.exec(src)?.[1] ?? '';
  for (const name of ['decisions.write', 'signoff.write', 'signoff.request']) assert.ok(line.includes(`'${name}'`), name + ' is not wrapped in guarded()');
});
