// The connector interface. A connector teaches the Core about one kind of source; it never teaches the Core that source's
// vocabulary. Everything a connector must provide is listed here, and validateConnector refuses a connector that is missing
// a piece rather than letting the Core fail later on a file nobody expected.
export const CONNECTOR_METHODS = ['detect', 'columns', 'read', 'events', 'rules', 'vocabulary'];

/** validateConnector(c) -> { ok, problems }. A connector that does not satisfy this is not registered. */
export function validateConnector(c) {
  const problems = [];
  if (!c || typeof c !== 'object') return { ok: false, problems: ['the connector is not an object'] };
  for (const k of ['id', 'version', 'label']) if (typeof c[k] !== 'string' || !c[k].trim()) problems.push(`${k} must be a non-empty string`);
  for (const m of CONNECTOR_METHODS) if (typeof c[m] !== 'function') problems.push(`${m} must be a function`);
  if (typeof c.columns === 'function') {
    const cols = c.columns();
    if (!Array.isArray(cols) || !cols.length) problems.push('columns() must return at least one column');
    else for (const col of cols) if (!col || typeof col.key !== 'string' || typeof col.required !== 'boolean') problems.push('every column needs a key and a required flag');
  }
  return { ok: problems.length === 0, problems };
}

/** A registry the Core reads from: a connector is added here, never by editing the Core. */
export function createRegistry(connectors = []) {
  const list = [];
  const add = (c) => { const v = validateConnector(c); if (!v.ok) throw new Error(`connector refused: ${v.problems.join('; ')}`); if (list.some((x) => x.id === c.id)) throw new Error(`connector ${c.id} is already registered`); list.push(c); return c; };
  for (const c of connectors) add(c);
  return {
    add,
    all: () => [...list],
    /** The connector that claims this file with the highest confidence, or null. A tie is reported, never resolved silently. */
    forFile: (bytes) => {
      const hits = list.map((c) => ({ c, d: c.detect(bytes) })).filter((x) => x.d && x.d.matched);
      if (!hits.length) return { connector: null, why: 'no connector claimed this file' };
      hits.sort((a, b) => (b.d.confidence ?? 0) - (a.d.confidence ?? 0));
      if (hits.length > 1 && (hits[0].d.confidence ?? 0) === (hits[1].d.confidence ?? 0)) return { connector: null, why: `more than one connector claimed this file with the same confidence: ${hits.map((h) => h.c.id).join(', ')}` };
      return { connector: hits[0].c, why: hits[0].d.why ?? null };
    },
  };
}
