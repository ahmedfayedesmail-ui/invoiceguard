// One scope normaliser for every path that takes a scope from a request.
//
// Round 7 F3: three paths read a scope three ways. An invitation refused a malformed one; the grants route and the users route passed
// it through a function that turned anything it did not recognise into an organization-wide grant, so `{"level":"client"}` with no
// id became "the whole organization" and answered 201. A scope that is not one of the two shapes is now refused everywhere, by the
// same function, with the same rule.
export class ScopeRefused extends Error {
  constructor(message) { super(message); this.name = 'ScopeRefused'; this.rule = 'bad-scope'; }
}

const MAX_ID = 64;

/**
 * A scope is the whole organization, or one client named by its code. Anything else is refused; nothing is widened.
 * @returns {{ level: 'org' } | { level: 'client', id: string }}
 */
export function normaliseScope(scope) {
  if (scope === undefined || scope === null) return { level: 'org' };
  if (typeof scope !== 'object' || Array.isArray(scope)) throw new ScopeRefused('A scope is the whole organization, or one client named by its code.');
  if (scope.level === 'org') return { level: 'org' };
  if (scope.level === 'client') {
    const id = typeof scope.id === 'string' ? scope.id.trim() : '';
    if (!id || id.length > MAX_ID) throw new ScopeRefused('A client scope needs the client code: a scope with no client is not a scope.');
    return { level: 'client', id };
  }
  throw new ScopeRefused('A scope is the whole organization, or one client named by its code.');
}
