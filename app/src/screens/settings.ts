import { clampRange, saveSettings, readSettings } from '../workout/settings';
import type { Settings } from '../workout/target';
import { preference } from '../metrics/quality';
import { measuring } from '../metrics/watchdog';
import { paintSaved } from '../metrics/savedTrials';
import { attribution, type Mount } from '../navigation';
import { t as tx } from '../i18n';
import { summit, tabs } from '../widgets/tabs';
import { withAirpods, saveAirpods } from '../widgets/remote';
import { withFocus, row, stepper, group, toggleSwitch, segmented } from '../widgets/list';
import { chooseDashboard } from '../widgets/dashboard';
import { playSound } from '../widgets/beep';
import { readHub, sampleHub, saveHub } from '../valley/hub';
import { withRadar, saveRadar, radarBeep } from '../valley/radar';
import { readLife } from '../world/traffic';
import { readJersey, JERSEYS, type Jersey } from '../valley/jerseys';
import { library } from '../route/library';

const F = (): Record<keyof Settings, [name: string, unit: string, step: number, detail: string]> => ({
  ftp: ['FTP', 'W', 5, tx('screens.ftpDetail')],
  maxHeartRate: [tx('screens.maxHeartRate'), tx('screens.bpm'), 1, tx('screens.maxHeartRateDetail')],
  weight: [tx('screens.weight'), 'kg', 1, ''],
  bike: [tx('screens.bike'), 'kg', 1, ''],
  minimum: [tx('screens.minimum'), 'W', 5, tx('screens.minimumDetail')],
  adjustment: [tx('screens.adjustment'), '%', 1, tx('screens.adjustmentDetail')],
});
export const mountSettings: Mount = (root, goBack, goTo) => {
  root.innerHTML = `<main class="sheet settings" data-tone="settings">${summit('settings')}<div class="columns"><div></div><div></div></div><section class="logs"></section><footer>${attribution()}<br>openstreetmap.org/copyright · ign.es · catastro.hacienda.gob.es</footer></main>`;
  const [left, right] = [...root.querySelectorAll<HTMLElement>('.columns > div')] as [HTMLElement, HTMLElement];
  let alive = true,
    a = readSettings(null);
  const dashboard = chooseDashboard();
  const put = (k: keyof Settings, v: number) => {
    a = { ...a, [k]: clampRange(k, v) };
    saveSettings({ [k]: a[k] });
    return a[k];
  };
  const digit = (k: keyof Settings) => {
    const [n, u, p, d] = F()[k];
    return row(
      n,
      d,
      stepper(
        n,
        `${k === 'adjustment' && a[k] > 0 ? '+' : ''}${u === '%' ? tx('screens.pct', { v: a[k] }) : `${a[k]} ${u}`}`.replace('-', '−'),
        (s) => {
          put(k, a[k] + s * p);
          paint();
        },
        { value: a[k], put: (v) => put(k, v) },
      ),
    );
  };
  const sound = () =>
    group(tx('screens.sound'), [
      row(
        tx('screens.hub'),
        tx('screens.hubDetail'),
        toggleSwitch(tx('screens.hub'), readHub(), (yes) => {
          saveHub(yes);
          paint();
          if (yes) playSound(sampleHub);
        }),
      ),
    ]);
  const paint = () =>
    withFocus(root, () => {
      left.replaceChildren(
        group(tx('screens.you'), [digit('ftp'), digit('maxHeartRate'), digit('weight'), digit('bike')]),
        group(tx('screens.trainer'), [digit('minimum'), digit('adjustment')]),
        group(
          tx('screens.handsFree'),
          [
            row(
              tx('screens.airpods'),
              tx('screens.airpodsDetail'),
              toggleSwitch(tx('screens.airpods'), withAirpods(), (yes) => {
                saveAirpods(yes);
                paint();
              }),
            ),
          ],
          tx('screens.airpodsNote'),
        ),
        sound(),
      );
      right.replaceChildren(
        dashboard,
        group(
          tx('screens.life'),
          [
            segmented(
              tx('screens.life'),
              [
                { k: 'nothing', n: tx('screens.lifeNone') },
                { k: 'few', n: tx('screens.lifeFew') },
                { k: 'normal', n: tx('screens.lifeNormal') },
              ],
              readLife(),
              (k) => {
                localStorage.setItem('life', k);
                paint();
              },
            ),
            row(
              tx('screens.radar'),
              tx('screens.radarDetail'),
              toggleSwitch(tx('screens.radar'), withRadar(), (yes) => {
                saveRadar(yes);
                paint();
                if (yes) playSound(radarBeep);
              }),
            ),
          ],
          tx('screens.lifeNote'),
        ),
        group(tx('screens.jersey'), [
          segmented(
            tx('screens.jersey'),
            (Object.keys(JERSEYS) as Jersey[]).map((k) => ({ k, n: JERSEYS[k].name })),
            readJersey(),
            (k) => {
              localStorage.setItem('jersey', k);
              paint();
            },
          ),
        ]),
        group(
          tx('screens.quality'),
          [
            segmented(
              tx('screens.quality'),
              [
                { k: 'auto', n: tx('screens.qualityAuto') },
                { k: 'descends', n: tx('screens.qualityLow') },
                { k: 'raised', n: tx('screens.qualityHigh') },
                { k: 'ultra', n: tx('screens.qualityUltra') },
              ],
              preference(),
              (k) => {
                localStorage.setItem('quality', k);
                paint();
              },
            ),
          ],
          tx('screens.qualityNote'),
        ),
        group(
          tx('screens.tests'),
          [
            row(
              tx('screens.measure'),
              tx('screens.measureDetail'),
              toggleSwitch(tx('screens.measure'), measuring(), (yes) => {
                localStorage.setItem('measure', String(yes));
                paint();
              }),
            ),
          ],
          tx('screens.measureNote', { title: tx('metrics.savedTitle') }),
        ),
      );
    });
  const listItems = async () => {
    const routes = await library.listItems().catch(() => []);
    if (!alive) return;
    // With nothing saved yet, the values come from the ride with Edge data.
    if (routes[0]) {
      const r = await library.open(routes[0].id).catch(() => null);
      if (!alive) return;
      if (r) a = readSettings(r.route);
    }
    if (!(document.activeElement instanceof HTMLInputElement)) paint();
  };
  tabs(root, (q) => (q === 'menu' ? goBack() : goTo(q)));
  paint();
  void listItems();
  void paintSaved(root.querySelector<HTMLElement>('.logs')!, 6);
  return () => {
    alive = false;
  };
};
