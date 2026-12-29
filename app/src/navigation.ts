import type { SavedSession } from './workout/saved';
import type { Rival } from './workout/ghost';
import type { Extras } from './workout/phases';
import type { Mode } from './workout/target';
import { t } from './i18n';
import { summit, tabs, round } from './widgets/tabs';

export type Screen = 'menu' | 'valley' | 'trainer' | 'prepare' | 'riding' | 'summary' | 'sessions' | 'settings';
/** What was chosen on one screen for the next. */
export const choice: {
  route: string;
  trial: boolean;
  /** For a benchmark launched from the Mac: quality and minutes, without touching what the rider has selected. */ measure: {
    quality?: string;
    minutes?: number;
    start?: number;
  };
  mode: Mode;
  resume: SavedSession | null;
  extras: Extras;
  rival: Rival | null;
  /** Starting meter. */ start: number;
  /** The session the summary shows. */ session: SavedSession | null;
} = {
  route: '',
  trial: false,
  measure: {},
  mode: { kind: 'erg', intensity: 100 },
  resume: null,
  extras: { warm: false, calm: false },
  rival: null,
  start: 0,
  session: null,
};
/** Mounts a screen into `root` and returns its cleanup. `goBack` goes to the menu and `goTo`, to another. */
export type Mount = (root: HTMLElement, goBack: () => void, goTo: (p: Screen) => void) => () => void;
type Paint = (where: HTMLElement, goTo: (p: Screen) => void) => unknown;

export const attribution = (): string => t('screens.attribution');

export function createApp(
  root: HTMLElement,
  screens: Record<Exclude<Screen, 'menu'>, Mount>,
  routes: (where: HTMLElement, open: (id: string) => void, importFile: HTMLElement | null) => unknown = () => {},
  interrupted: Paint = () => {},
) {
  let cleanUp: () => void = () => {};
  const show = (p: Screen): void => {
    cleanUp();
    cleanUp = () => {};
    root.replaceChildren();
    cleanUp =
      p === 'menu' ? menu(root, show, routes, interrupted) : screens[p](root, () => show(p === 'summary' ? 'sessions' : 'menu'), show);
  };
  return { show };
}

function menu(
  root: HTMLElement,
  show: (p: Screen) => void,
  routes: (where: HTMLElement, open: (id: string) => void, importFile: HTMLElement | null) => unknown,
  interrupted: Paint,
): () => void {
  root.innerHTML = `<main class="menu sheet" data-tone="routes">${summit('menu', round('trainer', t('screens.testTrainer'), 'data-screen="trainer"') + round('plusSign', t('screens.importRoute'), 'data-a="importFile"'))}
    <section class="interrupted"></section><section class="routes"></section><footer>${attribution()}</footer></main>`;
  tabs(root, show);
  routes(
    root.querySelector<HTMLElement>('.routes')!,
    (id) => {
      choice.route = id;
      show('prepare');
    },
    root.querySelector<HTMLElement>('[data-a=importFile]'),
  );
  interrupted(root.querySelector<HTMLElement>('.interrupted')!, show);
  return () => {};
}
