export const $ = (s, r = document) => r.querySelector(s);
export const el = (t, props = {}, ...kids) => { const e = document.createElement(t); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on') && typeof v === 'function') { e.addEventListener(k.slice(2), v); continue; } k === 'class' ? (e.className = v) : e.setAttribute(k, v === true ? '' : v); } for (const x of kids.flat()) if (x != null && x !== false) e.append(x.nodeType ? x : String(x)); return e; };
export const fmtBytes = (n) => (n >= 1e6 ? String(+(n / 1e6).toFixed(1)) + ' MB' : n >= 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' B');
export const num = (n) => Number(n).toLocaleString('en-US');
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
