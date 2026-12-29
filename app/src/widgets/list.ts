import { t as text } from '../i18n';
import { icon } from './icons';

const el = <K extends keyof HTMLElementTagNameMap>(q: K, category = '', content = '') => {
  const o = document.createElement(q);
  if (category) o.className = category;
  if (content) o.textContent = content;
  return o;
};
/** Group of rows with its title, like the system's grouped lists. */
export function group(title: string, rows: HTMLElement[], note = ''): HTMLElement {
  const s = el('section', 'group'),
    d = el('div', 'rows');
  if (title) s.append(el('h3', '', title));
  d.append(...rows);
  s.append(d);
  if (note) s.append(el('p', 'note', note));
  return s;
}
export function row(sign: string, detail: string, remote: HTMLElement | null): HTMLElement {
  const f = el('div', 'row-l'),
    t = el('div', 'sign');
  t.append(el('span', '', sign));
  if (detail) t.append(el('small', '', detail));
  f.append(t);
  if (remote) f.append(remote);
  return f;
}
export function toggleSwitch(sign: string, placed: boolean, f: (yes: boolean) => void): HTMLElement {
  const b = el('button', 'toggleSwitch');
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-checked', String(placed));
  b.setAttribute('aria-label', sign);
  b.append(el('i'));
  b.addEventListener('click', () => f(!placed));
  return b;
}
/** Figure with plus and minus. The figure is always visible, next to them. */
export function stepper(
  sign: string,
  value: string,
  move: (s: -1 | 1) => void,
  /** With this, the figure can be tapped and typed. */ write?: { value: number; put: (v: number) => number },
): HTMLElement {
  const d = el('div', 'stepper'),
    button = (n: string, s: -1 | 1) => {
      const b = el('button');
      b.innerHTML = icon(n);
      b.setAttribute('aria-label', text(s < 0 ? 'widgets.less' : 'widgets.more', { sign }));
      b.addEventListener('click', () => move(s));
      return b;
    },
    v = el('output', '', value),
    p = el('div', 'pair');
  p.append(button('minusSign', -1), button('plusSign', 1));
  let c: HTMLElement = v;
  if (write) {
    let last = write.value;
    const i = el('input'),
      u = el('label', 'writes'),
      q = el('span', '', value.replace(/^[+−-]?[\d.,]+/, ''));
    i.type = 'text';
    i.inputMode = write.value < 0 ? 'text' : 'numeric';
    i.value = value.replace(/[^\d.,+−-]/g, '');
    i.size = 4;
    i.setAttribute('aria-label', sign);
    i.addEventListener('focus', () => i.select());
    i.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') i.blur();
    });
    i.addEventListener('change', () => {
      const n = Number(i.value.replace('−', '-').replace(',', '.'));
      last = Number.isFinite(n) && i.value.trim() ? write.put(n) : last;
      i.value = String(last).replace('-', '−');
    });
    u.append(i, q);
    c = u;
  }
  d.append(c, p);
  return d;
}
export function segmented(
  sign: string,
  op: readonly { k: string; n: string; no?: boolean }[],
  current: string,
  f: (k: string) => void,
): HTMLElement {
  const d = el('div', 'segmented');
  d.setAttribute('role', 'radiogroup');
  d.setAttribute('aria-label', sign);
  d.append(
    ...op.map(({ k, n, no }) => {
      const b = el('button', '', n);
      b.disabled = !!no;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(k === current));
      b.addEventListener('click', () => f(k));
      return b;
    }),
  );
  return d;
}
/** Row that leads to another screen. */
export function link(title: string, detail: string, f: () => void, symbol = ''): HTMLElement {
  const b = el('button', 'row-l link'),
    t = el('div', 'sign');
  t.append(el('span', '', title));
  if (detail) t.append(el('small', '', detail));
  if (symbol) {
    const i = el('i', 'symbol');
    i.innerHTML = icon(symbol);
    b.append(i);
  }
  const s = el('i', 'arrow');
  s.innerHTML = icon('goesOn');
  b.append(t, s);
  b.addEventListener('click', f);
  return b;
}
const escaped = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export const header = (title: string) =>
  `<header class="barShape"><button class="goBack" data-a="goBack" aria-label="${text('widgets.back')}">${icon('behind')}<span>${text('widgets.routes')}</span></button><h1>${escaped(title)}</h1></header>`;
/** Rebuilds some controls without the keyboard or VoiceOver losing their place. */
export function withFocus(root: HTMLElement, f: () => void): void {
  const a = document.activeElement,
    k = a && root.contains(a) ? (a.getAttribute('aria-label') ?? a.textContent) : null;
  f();
  if (k)
    [...root.querySelectorAll<HTMLElement>('button')]
      .find((b) => (b.getAttribute('aria-label') ?? b.textContent) === k)
      ?.focus({ preventScroll: true });
}
