import { locale, t } from '../i18n';
import { store } from './store';
import { listItems } from './log';

/** List of benchmarks saved on the iPad, with an export button. Draws nothing if there are none. */
export async function paintSaved(where: HTMLElement, cap = 3): Promise<void> {
  const cards = await listItems(store).catch(() => []);
  if (!cards.length || !where.isConnected) return;
  const title = document.createElement('h3'),
    ul = document.createElement('ul'),
    notice = document.createElement('p');
  title.textContent = t('metrics.savedTitle');
  ul.className = 'savedSessions';
  notice.setAttribute('role', 'status');
  for (const f of cards.slice(0, cap)) {
    const li = document.createElement('li'),
      label = document.createElement('span'),
      b = document.createElement('button');
    const kind = t(f.kind === 'valley' ? 'metrics.valley' : 'metrics.trainer'),
      date = f.startPoint
        ? new Date(f.startPoint).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
        : t('metrics.noDate'),
      ending = f.damaged ? t('metrics.damagedFile') : f.closedShut ? t('metrics.finished') : t('metrics.cutOff', { n: f.minutes });
    label.textContent = `${kind}, ${date} · ${ending}`;
    b.textContent = t('metrics.export');
    b.addEventListener('click', () => {
      store.share(f.name).then(
        () => {
          notice.textContent = '';
        },
        () => {
          notice.textContent = t('metrics.notShared');
        },
      );
    });
    li.append(label, b);
    ul.append(li);
  }
  where.replaceChildren(title, ul, notice);
}
