# Handoff: the Wave 5.1 server surface

This note describes a local branch of the InvoiceGuard repository, `local/sfa-round5-wave`, so that someone who was not in the
room can run it and see what it does.

## State

- The code is commit `36b593da`. Documentation-only commits follow it, each touching only `docs/wave5.1/` (this note,
  `CONTRACT-DECISIONS.md`, `GATE-RUN.md`, `STATE.md`), so no source file differs between the code and the bundle's tip. The tip's
  own SHA is in the message that delivered the bundle, and `git log -1 --format=%H` on the branch shows it.
- The bundle file is `tip-pvr-fixround.bundle`; its sha256 is in the message that delivered it, because a file cannot contain the
  hash of the archive it is inside.
- Branch: `local/sfa-round5-wave`. Nothing has been pushed, merged or deployed. `main` and PR #7 are untouched.

## What it is

The Wave 5.1 server surface: authentication and sessions, the authorization route table, the server-rendered admin pages, the
invitation flow, the audit log and the refusal log, import/export, and the per-organization office store. It was written against an
independent design review's 22 risks and has been attacked three times: once by its author and twice by an independent reviewer
whose reports are outside the repository.

## How to run it

```
git clone /downloads/tip-pvr-fixround.bundle ig2 && cd ig2/sfa
node src/server/bootstrap.mjs --dir /tmp/sfa-data --org "Test practice" --display owner   # prints a one-time password once
npm start -- --dir /tmp/sfa-data --port 8787                                              # http://127.0.0.1:8787/login
node --test --no-warnings test/server/*.test.js                                           # 184 tests
```

The server binds 127.0.0.1 only. It refuses to start when the registry, the credentials file or the audit log is missing or does
not verify, and it refuses to start a second writer while another holds the lock.

Test suites, with the counts on this commit:

| Suite | Command | Result |
| --- | --- | --- |
| server | `node --test --no-warnings test/server/*.test.js` | 184 pass, 0 fail |
| office engine | `node --test --no-warnings test/office/*.test.js` | 250 pass, 0 fail |
| browser safety | `node --test --no-warnings test/f-safety/*.test.js` (run in windows of 8 files) | 281 pass, 0 fail |
| web | `node --test --no-warnings test/e-web/*.test.js` (run in windows; a few files take a minute each) | 102 pass, 0 fail |

## Constraints on this work

The work is local only: no push, no merge, no deploy, no edit to `main` or to PR #7. It uses synthetic data only: no real client
data and no real person's name in any file, fixture or screenshot. It contacts no external service and spends nothing. Commits are
made under the repository's local noreply identity.

## Known limits, stated rather than hidden

- The audit chain detects an edit or a truncation, not a consistent rewrite with a recomputed head: there is no signing key.
- `data/registry.json` and `data/credentials.json` carry no integrity protection; see `CONTRACT-DECISIONS.md` for what that accepts.
- The admin form posts accept `Origin: null` and an absent Origin (Chrome sends `null` on a same-origin form post); the
  session-bound CSRF token is the control there.
- There is no password-change or password-reset route yet.
- Rate limiting is a fixed per-actor window in memory, not persisted across a restart. An anonymous source has one budget per
  route; a signed-in person has one budget across the server.
- `data/reports.json` is written by whatever runs a check; the server only reads it.
- Import and export are unreachable through the server by design: see `CONTRACT-DECISIONS.md`.
- The office log is chained but not tail-anchored: see `CONTRACT-DECISIONS.md`.
