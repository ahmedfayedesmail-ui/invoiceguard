// Keyboard support: a screen that re-renders its whole root drops the focused control. This puts focus back on the same control.
export function withFocus(root, render) {
  const a = document.activeElement; const inside = a && root.contains(a) && a !== root;
  const sel = inside ? (a.id ? '#' + CSS.escape(a.id) : a.dataset?.action ? `[data-action="${CSS.escape(a.dataset.action)}"]` : a.dataset?.focus ? `[data-focus="${CSS.escape(a.dataset.focus)}"]` : null) : null;
  const pos = inside && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  render();
  if (sel) { const n = root.querySelector(sel); if (n) { n.focus(); if (pos && n.setSelectionRange) try { n.setSelectionRange(...pos); } catch {} } }
}
/** WAI-ARIA tabs: Left/Right wrap, Home/End, the active tab is the only one in the Tab order. */
export function tabKeys(tabEls, activate) {
  tabEls.forEach((t, i) => t.addEventListener('keydown', (e) => {
    const k = e.key; let j = null; if (k === 'ArrowRight') j = (i + 1) % tabEls.length; else if (k === 'ArrowLeft') j = (i + tabEls.length - 1) % tabEls.length; else if (k === 'Home') j = 0; else if (k === 'End') j = tabEls.length - 1;
    if (j == null) return; e.preventDefault(); activate(j); tabEls[j].focus();
  }));
}
