// Small DOM helpers shared by the views. Content is always inserted as text, never as HTML.
const SVG_NS = 'http://www.w3.org/2000/svg';

function build(node, attrs, children) {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.setAttribute('class', value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter(present));
  return node;
}

const present = child => child !== null && child !== undefined && child !== false && child !== '';

// Like node.replaceChildren, but skips null/false/'' so optional sections never render as text.
export const replaceChildren = (node, ...children) => node.replaceChildren(...children.flat(Infinity).filter(present));

export const el = (tag, attrs = {}, ...children) => build(document.createElement(tag), attrs, children);
export const svg = (tag, attrs = {}, ...children) => build(document.createElementNS(SVG_NS, tag), attrs, children);

// One floating tooltip per page, positioned near the pointer and kept inside the viewport.
export class Tooltip {
  constructor() { this.node = el('div', { class: 'tooltip', role: 'tooltip', hidden: true }); document.body.append(this.node); }

  show(event, ...lines) {
    this.node.replaceChildren(...lines.filter(Boolean).map((line, i) => el(i === 0 ? 'strong' : 'div', {}, line)));
    this.node.hidden = false;
    this.move(event);
  }

  move(event) {
    if (this.node.hidden) return;
    const { innerWidth, innerHeight } = window;
    const rect = this.node.getBoundingClientRect();
    const x = event.clientX + 14 + rect.width > innerWidth ? event.clientX - rect.width - 14 : event.clientX + 14;
    const y = event.clientY + 14 + rect.height > innerHeight ? event.clientY - rect.height - 14 : event.clientY + 14;
    this.node.style.left = `${Math.max(4, x)}px`; this.node.style.top = `${Math.max(4, y)}px`;
  }

  hide() { this.node.hidden = true; }
}
