import { el, card } from '../components/dom.js';
export function render() {
  return card('Page not found', el('p', { class: 'muted', text: 'That address is not part of this app.' }), el('a', { href: '#/', text: 'Back to the start' }));
}
