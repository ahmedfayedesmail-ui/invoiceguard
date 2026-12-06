# Wave 5.1 Phase 1: the three failing tests, resolved one at a time

Starting point: head c11eec3f, gate 43 stages, 3179 pass, 3 fail. The three failures were A2-S2, A3-S12 and A3-L3. None was skipped to make the gate green; each was read against its specification and the behaviour was decided first, then the code was changed, then the test was made to prove the behaviour.

## A3-S12 - a write with no session

**What it asserted.** A handler that forwards `req.session?.auth` from an empty session must not write. In Wave 5 it failed: `store.authorize` treated `auth === undefined` as "the single-user local workspace" and let the write through unchecked and unlogged.

**Source of the conflict.** The store had one implicit deployment mode, chosen by whether a caller passed an argument. That is the exact shape the client called out: an absent session silently becoming a bypass.

**Correct behaviour.** A write needs an identity. Absence of a session is a refusal, and the refusal is recorded. The single-user workspace still exists, but as an explicitly declared mode (`createLocalStore()`), never as the absence of an argument.

**What changed.** `store.js` now has two named factories: `createStore()` (session mode, the default and the only mode the server runs) and `createLocalStore()` (single-user, no organization, no accounts). In session mode `authorize` records a `no-session` refusal and returns the store unchanged. The mode is a non-enumerable property, so it never reaches a saved file or changes a serialised value, and every mutation carries it forward.

**Test.** A3-S12 keeps its assertion (nothing is written) and adds two: the refusal is logged, and its rule is `no-session`. Every caller that had relied on the absent-auth path (9 test files, 3 web pages, `confirmClosing`) was moved to the declared local store or given an `auth` argument. No assertion was weakened.

## A3-L3 - events that cannot identify a process step

**What it asserted.** Events whose action is unknown (`frobnicate`) or is a note must not create a case in `rows` or in the undecided count. In Wave 5 the lens created a case for any event with readable ids, so both inflated the case total while reaching no stage - the client's "inflated case counts and hidden unexplained data" in one line.

**Correct behaviour.** Only the four step actions (`ask_client`, `resolve`, `accept_as_is`, `reopen`) can create a case. Anything else is not a step, so it creates no case, and it is not dropped either: it is counted under its own action name and reported in a new `unrecognized` field (`events`, `actions[]`, bounded to 20 names plus an `otherActions` count) and named in `couldNotCompute`.

**Test.** A3-L3 passes unmodified. ADV-L13 had required the opposite (a hostile action `toString` still counted as a case), so its assertion was changed to the correct behaviour and strengthened: the hostile action must not be a case, must not pollute, and must now be reported in `unrecognized`. The change is commented in place. No other lens test moved: 47 tests across the four lens suites pass.

## A2-S2 - the recorded author is the exact id

**What it asserted.** A user id `"acc "` exists beside `"acc"`, and a write by `"acc "` must not be recorded as `"acc"`.

**Source of the conflict.** The test's setup calls `addUser(o, { id: 'acc ' })`, and A2-P6 requires `addUser` to refuse exactly that look-alike. Both cannot hold. A2-P6 is the security-relevant one: a look-alike account is how a write gets attributed to someone else.

**Correct behaviour.** The look-alike cannot be created. When an imported organization already holds one, its writes are refused outright (`unclean-user-id`) and nothing is recorded under either name. An exact id is recorded as itself.

**Resolution.** A2-S2 is RETIRED with its reason in the test file, not deleted, and its replacement A2-S2R sits directly below it in the same file and proves both reachable forms of the protection. The retirement is a skip with the reason in the skip text, so the gate shows one retired test rather than a silent pass.

## Result at the end of Phase 1

- office 247 pass, 0 fail (was 244 pass, 3 fail), 1 retired with its replacement.
- b7-office 61/0, b8-portfolio 61/0, n2-packet 86/0, pickb-audit 26/0 after the caller migration.
- Every caller of a store write now declares its mode: the server is session-only, the static single-user app is local-only, and no third path exists.
