import { t } from '../i18n';
import { mySessions, tile } from '../screens/tiles';
import { confirmNow } from '../widgets/alert';
import { icon } from '../widgets/icons';
import { library, coverImage, demoRoute, pickUpLeftover } from './library';

/** Routes on the iPad and a button to bring in another from Files. */
export async function paintRoutes(where: HTMLElement, open: (id: string) => void, above: HTMLElement | null = null): Promise<void> {
  const ul = document.createElement('ul'),
    notice = document.createElement('p'),
    button = document.createElement('button'),
    demo = document.createElement('button'),
    inputEntry = document.createElement('input');
  ul.className = 'tiles';
  notice.setAttribute('role', 'status');
  ul.innerHTML = '<li class="gap"></li><li class="gap"></li>';
  button.className = 'primary';
  button.hidden = !!above;
  button.innerHTML = `${icon('fetchIt')}<span>${t('route.import')}</span>`;
  demo.className = 'text';
  demo.hidden = true;
  demo.textContent = t('route.demo');
  inputEntry.type = 'file';
  inputEntry.hidden = true;
  const paint = async () => {
    const cards = await library.listItems().catch(() => []);
    const finishedOnes = await mySessions(),
      leaves = await Promise.all(
        cards
          .map(async (f) => {
            const { route, read } = await library.open(f.id),
              photo = await coverImage(read),
              li = document.createElement('li');
            const b = document.createElement('button');
            b.className = 'round remove';
            b.innerHTML = icon('erase');
            b.setAttribute('aria-label', t('route.delete', { name: f.name }));
            b.addEventListener('click', () => {
              void confirmNow(t('route.deleteTitle', { name: f.name }), t('route.deleteText'), t('route.deleteAction'))
                .then((yes) => (yes ? library.erase(f.id).then(paint) : undefined))
                .catch(() => {
                  notice.textContent = t('route.notDeleted');
                });
            });
            li.append(
              tile(route, photo, finishedOnes, () => open(f.id)),
              b,
            );
            return li;
          })
          .map((p) => p.catch(() => null)),
      );
    ul.replaceChildren(...leaves.filter((x) => x !== null));
    ul.hidden = !cards.length;
    ul.dataset.n = String(cards.length);
    where.classList.toggle('blank', !cards.length);
    button.hidden = !!cards.length && !!above;
    demo.hidden = !!cards.length;
    if (!cards.length && !notice.textContent) notice.textContent = t('route.empty');
  };
  button.addEventListener('click', () => inputEntry.click());
  above?.addEventListener('click', () => {
    if (!button.disabled) inputEntry.click();
  });
  /** Only one import at a time, whichever button it comes from. */
  const bring = (importing: (advance: (portion: number) => void) => Promise<{ name: string }>) => {
    if (button.disabled) return;
    button.disabled = demo.disabled = true;
    importing((p) => {
      notice.textContent = t('route.importing', { pct: Math.round(p * 100) });
    })
      .then(
        (r) => {
          notice.textContent = t('route.imported', { name: r.name });
        },
        (e: unknown) => {
          notice.textContent = e instanceof Error ? e.message : t('route.notImported');
        },
      )
      .finally(() => {
        button.disabled = demo.disabled = false;
        void paint();
      });
  };
  inputEntry.addEventListener('change', () => {
    const f = inputEntry.files?.[0];
    inputEntry.value = '';
    if (f) bring((advance) => library.importFile(f, advance));
  });
  demo.addEventListener('click', () => bring((advance) => demoRoute(library, advance)));
  where.replaceChildren(ul, button, demo, inputEntry, notice);
  await pickUpLeftover(library, (text) => {
    notice.textContent = text;
  }).then(
    () => {
      notice.textContent = '';
    },
    (e: unknown) => {
      notice.textContent = e instanceof Error ? e.message : t('route.notImported');
    },
  );
  await paint();
}
