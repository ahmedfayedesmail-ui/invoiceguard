# Wave 5 — Phase 3: Enterprise Permissions Architecture (design, 2026-12-03)

Status: DESIGN. No permission engine is implemented yet. This document states what exists today, the model to build, and the tests that must exist before any of it can be called working.

## 3.1 What exists today (verified in code)

- Root app: one seller account model (`sellers` table), scrypt password hashing with a bounded async queue, AES-256-GCM encryption for stored credentials, random 32-byte tokens, MFA table (src/auth.js, src/db.js). No roles, no teams, no per-client isolation, no permission checks beyond authentication.
- sfa office layer: single-user local workspace. Per-client directories exist (`clients/<id>/decisions.jsonl`, `signoffs.jsonl`), with a hash-chained append-only log. Decisions and signoffs record `by` and `at`, so attribution exists but authorization does not.
- Consequence: the mandate's Part 6 is genuinely new work, not a retrofit of an existing system. Any claim that permissions "already exist" would be false.

## 3.2 The model to build

Entities: Organization -> Teams -> Users; Clients belong to an Organization and can be assigned to Teams or Users. A User has one or more Roles; a Role is a named set of Permissions. Permissions are (module, action) pairs with an optional scope restriction.

Actions (from the mandate): view, create, edit, delete, approve, export, manage, assign, configure.
Scopes: organization, team, client, resource, action-level.

Seeded roles (starting points, not fixed): Super Admin, Organization Admin, Finance Manager, Accountant, Reviewer, Auditor, Viewer. Custom roles are first-class: an admin composes any subset of permissions within a scope; nothing is hardcoded to a role name.

Evaluation rule (single function, used everywhere):
1. Default deny.
2. Resolve the user's roles in the target organization.
3. Intersect granted permissions with the resource's scope chain (organization -> team -> client -> resource).
4. Deny wins over allow when two roles conflict (explicit deny always beats allow).
5. Every evaluation returns `{ allowed, reason, rule }` so the UI can explain refusals in plain words and the audit log can record the rule.

Separation of duties: the permission to create a decision and the permission to approve it are independent; a role holding both must be flagged in the UI when configured (visible, not silently allowed). An approver cannot approve their own record unless a role explicitly grants self-approval.

## 3.3 Where enforcement lives

- Server-side only, at the single choke point where each request is routed, before any data access. The UI hides nothing as a security measure; hidden buttons are cosmetics (the product already has a `[hidden]` display guard for a different reason).
- Every mutation writes an audit entry: actor, role(s), permission used, scope, before/after reference, timestamp. The existing hash-chained log is the natural home; permission denials are logged too.
- Tenant isolation: every query is scoped by organization and client at the storage layer (not by prompt/UI), with a test that a valid session from org A cannot read any org B row by any id.
- Session permission changes take effect immediately: roles are read per request, not cached in the session; a revoked role denies on the next request (test: revoke mid-session).

## 3.4 The tests that must exist before it can be called working

A permission matrix test that enumerates (role x action x scope) combinations and asserts allow/deny against a written table; adversarial tests for: privilege escalation by self-role-change, cross-tenant id guessing on every route, export permission bypass via direct download path, role deletion while a session is active, conflicting roles (allow+deny), and approval of one's own decision. Each of these must be written to fail first against a deliberately weakened implementation (the product's standing rule: a test that never failed proves nothing).

## 3.5 Honest limits

- This is a local-first product; a real multi-tenant deployment needs a server with its own storage, which does not exist yet. The architecture above is designed so the office workspace can carry organizations and roles when such a server exists, without pretending it does today.
- Until then, permissions can be implemented and tested inside the office workspace model (roles and assignments stored as part of the workspace, enforcement in the office layer's request path), which is honest and testable, but it protects a shared workspace file, not a multi-tenant service. The final report must say exactly this.
