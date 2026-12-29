import { mainMode, sessions } from '../workout/saved';
import { store } from '../metrics/store';
import { choice, type Screen } from '../navigation';
import { locale, t as tx } from '../i18n';
import { link } from '../widgets/list';
import { distance, clock } from '../widgets/texts';
import { modeName } from './summary';

/** Finished sessions, newest first. Tapping one opens its summary, from where it can be exported again. */
export async function paintDone(where: HTMLElement, goTo: (p: Screen) => void): Promise<void> {
  const s = (await sessions(store).catch(() => [])).filter((g) => g.closedShut);
  if (!s.length || !where.isConnected) return;
  const t = document.createElement('h3'),
    ul = document.createElement('ul');
  t.textContent = tx('screens.history');
  ul.className = 'done-list rows';
  ul.append(
    ...s.map((g) => {
      const li = document.createElement('li');
      const b = link(
          g.name,
          `${new Date(g.startPoint).toLocaleString(locale(), { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(/^./, (c) => c.toUpperCase())}${g.simulatedOne ? tx('screens.simulatedSuffix') : ''}`,
          () => {
            choice.session = g;
            goTo('summary');
          },
        ),
        p = document.createElement('div');
      p.className = 'pills';
      p.append(
        ...[clock(g.seconds), distance(g.done), modeName(mainMode(g))].map((q) => {
          const o = document.createElement('span');
          o.textContent = q;
          return o;
        }),
      );
      b.querySelector('.sign')!.append(p);
      li.append(b);
      return li;
    }),
  );
  const all = document.createElement('button');
  all.className = 'text';
  all.textContent = tx('screens.seeAll', { n: s.length });
  all.hidden = s.length <= 6;
  all.addEventListener('click', () => {
    ul.classList.add('all');
    all.remove();
  });
  where.replaceChildren(t, ul, all);
}
