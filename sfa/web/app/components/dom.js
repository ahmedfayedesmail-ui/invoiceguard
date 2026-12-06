// Small DOM helpers. Every string that comes from a file, a report or a person reaches the page through
// textContent, never through innerHTML, so no value can become markup.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

export const frag = (...children) => { const f = document.createDocumentFragment(); for (const c of children.flat()) if (c != null && c !== false) f.append(c); return f; };

export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

export function badge(text, kind) { return el('span', { class: `badge${kind ? ' badge-' + kind : ''}`, text }); }

export function card(title, ...body) {
  return el('section', { class: 'card' }, title ? el('div', { class: 'card-head' }, el('h2', { text: title })) : null, ...body);
}

export function empty(text) { return el('div', { class: 'empty', text }); }

export function spinner(label) { return el('div', { class: 'busy' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', { text: label })); }
