// Tenant-scoped role policy for the InvoiceGuard platform APIs.
// Existing invoice issuance routes retain their pre-existing authorization path in Wave 1.
export const PLATFORM_ROLES = Object.freeze(['owner', 'admin', 'analyst', 'finance', 'reviewer', 'operator', 'viewer']);
export const PLATFORM_PERMISSIONS = Object.freeze([
  'data:read', 'process:analyze', 'bank:preview', 'documents:extract', 'evidence:export',
  'access:read', 'access:manage', 'dataset:analyze'
]);

const ROLE_PERMISSIONS = Object.freeze({
  owner: new Set(PLATFORM_PERMISSIONS),
  admin: new Set(['data:read', 'dataset:analyze', 'process:analyze', 'bank:preview', 'documents:extract', 'evidence:export', 'access:read']),
  analyst: new Set(['data:read', 'dataset:analyze', 'process:analyze', 'documents:extract']),
  finance: new Set(['data:read', 'dataset:analyze', 'bank:preview', 'evidence:export']),
  reviewer: new Set(['data:read', 'dataset:analyze', 'process:analyze', 'evidence:export']),
  operator: new Set(['data:read', 'process:analyze']),
  viewer: new Set(['data:read'])
});

export function hasPlatformPermission(role, permission) {
  return PLATFORM_ROLES.includes(role) && ROLE_PERMISSIONS[role].has(permission);
}

export function migratePlatformAccess(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS platform_memberships (
      seller_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','admin','analyst','finance','reviewer','operator','viewer')),
      granted_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (seller_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_platform_memberships_user ON platform_memberships(user_id);
  `);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO platform_memberships
      (seller_id, user_id, role, granted_by, created_at, updated_at)
    SELECT seller_id, id, 'owner', id, ?, ?
    FROM users WHERE seller_id IS NOT NULL AND trim(seller_id) <> ''
  `).run(now, now);
}

export function resolvePlatformContext(db, user, requestedSellerId = null) {
  if (!user?.id) return null;
  let membership;
  if (requestedSellerId) {
    membership = db.prepare('SELECT * FROM platform_memberships WHERE seller_id=? AND user_id=?').get(requestedSellerId, user.id);
  } else if (user.seller_id) {
    membership = db.prepare('SELECT * FROM platform_memberships WHERE seller_id=? AND user_id=?').get(user.seller_id, user.id);
    // A seller profile may be created after the server boot migration has run.
    if (!membership) {
      const now = new Date().toISOString();
      db.prepare("INSERT OR IGNORE INTO platform_memberships (seller_id,user_id,role,granted_by,created_at,updated_at) VALUES (?,?,'owner',?,?,?)")
        .run(user.seller_id, user.id, user.id, now, now);
      membership = db.prepare('SELECT * FROM platform_memberships WHERE seller_id=? AND user_id=?').get(user.seller_id, user.id);
    }
  } else {
    const memberships = db.prepare('SELECT * FROM platform_memberships WHERE user_id=? ORDER BY seller_id LIMIT 2').all(user.id);
    if (memberships.length === 1) membership = memberships[0];
    else return null;
  }
  if (!membership || !PLATFORM_ROLES.includes(membership.role)) return null;
  const seller = db.prepare('SELECT * FROM sellers WHERE id=?').get(membership.seller_id);
  if (!seller) return null;
  return Object.freeze({ seller, role: membership.role, membership });
}

export function grantPlatformMembership(db, { sellerId, targetUserId, role, grantedBy }) {
  if (!PLATFORM_ROLES.includes(role) || role === 'owner') {
    throw Object.assign(new Error('A new member role must be admin, analyst, finance, reviewer, operator or viewer.'), { status: 400 });
  }
  if (targetUserId === grantedBy) {
    throw Object.assign(new Error('The owner membership cannot be changed through member invitation.'), { status: 409 });
  }
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO platform_memberships (seller_id,user_id,role,granted_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(seller_id,user_id) DO UPDATE SET role=excluded.role, granted_by=excluded.granted_by, updated_at=excluded.updated_at
  `).run(sellerId, targetUserId, role, grantedBy, now, now);
  return db.prepare('SELECT seller_id,user_id,role,granted_by,created_at,updated_at FROM platform_memberships WHERE seller_id=? AND user_id=?')
    .get(sellerId, targetUserId);
}
