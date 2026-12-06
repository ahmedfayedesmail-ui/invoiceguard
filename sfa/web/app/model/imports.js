// What a file produced in this session. In memory only: nothing is sent anywhere and a reload forgets it. A row is
// written only after a read finished, so the table can never show an import that did not happen, and it carries the
// numbers the read produced rather than a number the surface worked out for itself.
const rows = [];

export function recordImport(r) { rows.unshift(r); }

export function imports() { return rows.slice(); }

export function importTotals() {
  return rows.reduce((a, r) => ({ files: a.files + 1, cases: a.cases + r.cases, rows: a.rows + r.rows }), { files: 0, cases: 0, rows: 0 });
}

// A file chosen on the home surface is carried to the Data page, because the columns are chosen there and nothing on
// this surface guesses which column is the date. One slot: the newest choice wins, and the Data page clears it on take.
let pending = null;
export function setPendingFile(f) { pending = f; }
export function takePendingFile() { const f = pending; pending = null; return f; }
