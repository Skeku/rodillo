import { t, type Key } from '../i18n';
import type { Screen } from '../navigation';
import { icon } from './icons';

const P: [Screen, Key, string][] = [
  ['menu', 'widgets.routes', 'routes'],
  ['sessions', 'widgets.sessions', 'sessions'],
  ['settings', 'widgets.settings', 'settings'],
];
/** Top bar of the three sections: title, tabs and actions. On iPad the tabs go at the top. */
export const summit = (current: Screen, actions = ''): string =>
  `<header class="summit"><h1>${t(P.find(([p]) => p === current)![1])}</h1><nav class="tabs" aria-label="${t('widgets.sections')}">${P.map(([p, n, i]) => `<button data-screen="${p}"${p === current ? ' aria-current="page"' : ''}>${icon(i)}<span>${t(n)}</span></button>`).join('')}</nav><div class="actions">${actions}</div></header>`;
export const round = (i: string, sign: string, data: string): string =>
  `<button class="round" ${data} aria-label="${sign}">${icon(i)}</button>`;
export function tabs(root: HTMLElement, goTo: (p: Screen) => void): void {
  root.querySelectorAll<HTMLButtonElement>('[data-screen]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-current') !== 'page') goTo(b.dataset.screen as Screen);
    }),
  );
}
