import { closeInterrupted, unclosed, type SavedSession } from '../workout/saved';
import { store } from '../metrics/store';
import { choice, type Screen } from '../navigation';
import { t as tx } from '../i18n';
import { distance, clock } from '../widgets/texts';
import { connectStrap, connectTrainer } from '../trainer/connection';
import { sensors } from '../trainer/sensors';
import { library } from '../route/library';

/** “You have an unfinished session”: resume it where it stopped or accept it as it is. */
export async function paintInterrupted(where: HTMLElement, goTo: (p: Screen) => void): Promise<void> {
  const g: SavedSession | null = await unclosed(store).catch(() => null);
  if (!g || !where.isConnected) return;
  const exists = (await library.listItems().catch(() => [])).some((f) => f.id === g.route);
  if (!where.isConnected) return;
  const t = document.createElement('p'),
    notice = document.createElement('p'),
    note = document.createElement('div'),
    closeUp = document.createElement('button'),
    keepGoing = document.createElement('button');
  notice.className = 'note';
  notice.setAttribute('role', 'status');
  t.textContent = tx('screens.unfinished', { name: g.name, distance: distance(g.done), time: clock(g.seconds) });
  keepGoing.className = 'primary';
  keepGoing.textContent = tx('screens.resume');
  closeUp.textContent = tx('screens.saveAsIs');
  if (!exists) notice.textContent = tx('screens.routeGone');
  keepGoing.addEventListener('click', () => {
    void (async () => {
      keepGoing.disabled = closeUp.disabled = true;
      const otherOnes = sensors.simulatedOnes !== !!g.simulatedOne;
      /* real and simulated data are not mixed */ if (!sensors.connected || otherOnes) {
        notice.textContent = tx('screens.searchingTrainer');
        await connectTrainer(!!g.simulatedOne, () => {});
      }
      if (!where.isConnected) return;
      if (!sensors.connected) {
        notice.textContent = sensors.session?.notice ?? tx('screens.noTrainer');
        keepGoing.disabled = closeUp.disabled = false;
        return;
      }
      const b = sensors.strip?.state; // the strap only if the session had one; without it, carry on just the same
      if (g.samples.some((q) => q.ppm !== null) && (otherOnes || !b || b === 'without' || b === 'error')) {
        notice.textContent = tx('screens.searchingStrap');
        await connectStrap(!!g.simulatedOne, () => {}).catch(() => {});
        if (!where.isConnected) return;
      }
      choice.route = g.route;
      choice.mode = g.mode;
      choice.resume = g;
      goTo('riding');
    })();
  });
  closeUp.addEventListener('click', () => {
    closeInterrupted(store, g)
      .then(async () => {
        if (await unclosed(store).then((q) => q?.id === g.id)) throw new Error();
        where.replaceChildren();
        void paintInterrupted(where, goTo);
      })
      .catch(() => {
        notice.textContent = tx('screens.couldNotSaveSpace');
      });
  });
  note.append(...(exists ? [keepGoing] : []), closeUp);
  where.replaceChildren(t, note, notice);
}
