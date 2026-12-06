// Who confirmed a file set: taken from the session, never from the request.
//
// A confirmation says "these files are all of one settlement", and it is what lets the office count figures that a split otherwise
// holds. So the record of who said it has to outlive a rename and a removed account, and it has to be impossible for a request to
// say who it came from. The identity is therefore the account id the session is bound to, plus the display name as it was at that
// moment, snapshotted into the record. A `by` in the request body is dropped here: it is a typed field, and a typed field cannot say
// who pressed the button.
//
// The engine (src/engine/derive/load.js) reads the identity in that shape and only that shape: { accountId, displayName }. It no longer
// accepts a bare string, so an identity that names no account is refused rather than recorded against nobody. (Red team pass 2, weak
// point (c): this paragraph said the opposite of what the engine does.)

export const NO_SESSION_TEXT = 'A confirmation has to come from a signed-in account. This request carried no verified session, so no confirmation was made.';

/** The identity of the signed-in person, or null when there is no session. Never reads anything from a request body. */
export function identityFromSession({ session, org } = {}) {
  const accountId = typeof session?.userKey === 'string' ? session.userKey.trim() : '';
  if (!accountId) return null;
  const person = (org?.users ?? []).find((u) => u && u.id === accountId);
  const displayName = typeof person?.name === 'string' && person.name.trim() ? person.name.trim() : null;
  return { accountId, displayName };
}

/**
 * Build the confirmation the engine takes, from a session and the organization it is bound to.
 * `body.by` is ignored on purpose, whatever it holds. A missing session is a refusal, not an anonymous confirmation.
 */
export function confirmationFor({ session, org, body = {}, files = [], at = null } = {}) {
  const who = identityFromSession({ session, org });
  if (!who) return { ok: false, code: 'no-session', message: NO_SESSION_TEXT };
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  return {
    ok: true,
    confirmation: {
      settlementId: String(body?.settlementId ?? ''),
      // The files as the page named them, index and hash: the engine voids the confirmation the moment that set changes.
      files: (Array.isArray(body?.files) ? body.files : files).map((f) => ({ index: Number(f?.index), sha256: String(f?.sha256 ?? '') })),
      reason,
      by: who,
      at: at ?? null,
    },
  };
}
