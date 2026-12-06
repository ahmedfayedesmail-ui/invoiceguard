// A small, strict XML reader: enough for a FacturaE invoice, and nothing more.
//
// It refuses rather than guesses. A DTD or an entity declaration is refused outright, so a file cannot pull in a reference to something
// else (XXE) or expand into a size nobody expected. A file bigger than the limit is refused before it is read. A tag that does not close
// the way it opened is refused. Namespaces are dropped to the local name, because FacturaE names every element in the same namespace and
// the prefix is not part of the name.
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_DEPTH = 64;

const refuse = (code, message) => ({ ok: false, code, message });
const NAME = /^[A-Za-z_][\w.:-]*$/;

function parseTag(src, at) {
  let i = at;
  const start = i;
  while (i < src.length && !/[\s/>]/.test(src[i])) i++;
  const name = src.slice(start, i);
  if (!name || !NAME.test(name)) return null;
  const attrs = {};
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i >= src.length) return null;
    if (src[i] === '>' || src.startsWith('/>', i)) return { name, attrs, at: i };
    const s2 = i;
    while (i < src.length && !/[\s=/>]/.test(src[i])) i++;
    const attr = src.slice(s2, i);
    if (!attr || !NAME.test(attr)) return null;
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src[i] !== '=') return null;
    i++;
    while (i < src.length && /\s/.test(src[i])) i++;
    const q = src[i];
    if (q !== '"' && q !== "'") return null;
    const end = src.indexOf(q, i + 1);
    if (end === -1) return null;
    attrs[attr] = src.slice(i + 1, end).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    i = end + 1;
  }
}

const localName = (n) => { const k = n.indexOf(':'); return k === -1 ? n : n.slice(k + 1); };

/** Read an XML document into a tree of { name, attrs, children, text }. Text is trimmed and entities are decoded for the five
 *  predefined ones only. Nothing is fetched, nothing is resolved, nothing is expanded. */
export function readXml(input) {
  const src = typeof input === 'string' ? input : String(input ?? '');
  if (!src.trim()) return refuse('XML_EMPTY', 'The file is empty, so there is no invoice in it.');
  if (Buffer.byteLength(src, 'utf8') > MAX_BYTES) return refuse('XML_TOO_LARGE', 'This file is larger than 2 MB, which is larger than an invoice file this tool will read.');
  const head = src.slice(0, 4096);
  if (/<!DOCTYPE/i.test(head) || /<!ENTITY/i.test(src)) return refuse('XML_DTD_REFUSED', 'This file declares a document type or an entity. It was not read: an invoice does not need one, and a file that declares one can make a reader fetch or expand something else.');
  const root = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [root];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt === -1) { stack[stack.length - 1].text += decode(src.slice(i)); break; }
    if (lt > i) stack[stack.length - 1].text += decode(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { const end = src.indexOf('-->', lt + 4); if (end === -1) return refuse('XML_NOT_WELL_FORMED', 'A comment in this file never ends.'); i = end + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const end = src.indexOf(']]>', lt + 9); if (end === -1) return refuse('XML_NOT_WELL_FORMED', 'A CDATA section in this file never ends.'); stack[stack.length - 1].text += src.slice(lt + 9, end); i = end + 3; continue; }
    if (src.startsWith('<?', lt)) { const end = src.indexOf('?>', lt + 2); if (end === -1) return refuse('XML_NOT_WELL_FORMED', 'A processing instruction in this file never ends.'); i = end + 2; continue; }
    if (src.startsWith('</', lt)) {
      const end = src.indexOf('>', lt + 2); if (end === -1) return refuse('XML_NOT_WELL_FORMED', 'A closing tag in this file never ends.');
      const name = src.slice(lt + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== localName(name)) return refuse('XML_NOT_WELL_FORMED', `The tag </${name}> closes something that was not open.`);
      i = end + 1; continue;
    }
    const parsed = parseTag(src, lt + 1);
    if (!parsed) return refuse('XML_NOT_WELL_FORMED', 'A tag in this file could not be read.');
    const selfClosing = src.startsWith('/>', parsed.at);
    const node = { name: localName(parsed.name), attrs: parsed.attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) { stack.push(node); if (stack.length > MAX_DEPTH) return refuse('XML_TOO_DEEP', 'This file nests tags deeper than 64 levels, which an invoice does not do.'); }
    i = selfClosing ? parsed.at + 2 : parsed.at + 1;
  }
  if (stack.length !== 1) return refuse('XML_NOT_WELL_FORMED', `The tag <${stack[stack.length - 1].name}> was never closed.`);
  const top = root.children.filter((c) => c.name !== '#text');
  if (top.length !== 1) return refuse('XML_NOT_WELL_FORMED', 'This file has more than one root element.');
  return { ok: true, root: top[0] };
}

function decode(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** The first child with this name, or null. */
export const child = (el, name) => (el?.children ?? []).find((c) => c.name === name) ?? null;
/** Every child with this name. */
export const children = (el, name) => (el?.children ?? []).filter((c) => c.name === name);
/** The trimmed text of the first child with this name, or null when there is none. */
export const text = (el, name) => { const c = child(el, name); return c ? c.text.trim() : null; };
/** The text of this element itself. */
export const own = (el) => (el?.text ?? '').trim();
