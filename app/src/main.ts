import './style.css';
import './look.css';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { STOCK } from './workout/workout';
import { createApp, choice } from './navigation';
import { lang, setLang } from './i18n';
import { sensors } from './trainer/sensors';
import { connectStrap, connectTrainer } from './trainer/connection';
import { mountTrainer } from './trainer/screen';
import { library, pickUpLeftover } from './route/library';
import { paintInterrupted } from './screens/interrupted';
import { mountSettings } from './screens/settings';
import { mountSessions } from './screens/sessions';
import { mountSummary } from './screens/summary';
import { mountRiding } from './screens/ride';
import { mountSetup } from './screens/setup';
import { paintRoutes } from './route/list';
import { followFont } from './widgets/font';
import { mountValley } from './valley/screen';

if (Capacitor.isNativePlatform()) followFont(); // in Chrome that system font measures differently
setLang(lang()); // `<html lang>` as the device
const app = createApp(
  document.getElementById('app')!,
  {
    valley: mountValley,
    trainer: mountTrainer,
    prepare: mountSetup,
    riding: mountRiding,
    summary: mountSummary,
    sessions: mountSessions,
    settings: mountSettings,
  },
  (d, open, importFile) => void paintRoutes(d, open, importFile),
  (d, goTo) => void paintInterrupted(d, goTo),
);

setInterval(() => {
  void sensors.fallbackPoll().catch(() => {});
}, 1000);

/** From the Mac you can drop `command.json` ({ "trial": true }, plus "quality", "minutes", "route" and "start", the starting meter, if wanted) into the app folder to benchmark without touching the iPad. Good for one use. */
async function command(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  const f = { path: 'command.json', directory: Directory.Documents };
  try {
    const o = JSON.parse((await Filesystem.readFile({ ...f, encoding: Encoding.UTF8 })).data as string) as {
      trial?: boolean;
      quality?: string;
      minutes?: number;
      route?: string;
      start?: number;
    };
    await Filesystem.deleteFile(f);
    if (!o.trial) return false;
    await pickUpLeftover(library);
    choice.measure = { quality: o.quality, minutes: o.minutes, start: o.start };
    choice.route = o.route ?? (await library.listItems())[0]?.id ?? '';
    choice.trial = !!choice.route;
    return choice.trial;
  } catch {
    return false;
  }
}
if (import.meta.env.DEV) {
  const q = new URLSearchParams(location.search).get('quality');
  if (q) localStorage.setItem('quality', q);
}
const direct = import.meta.env.DEV ? new URLSearchParams(location.search).get('route') : null;
/** Mac only: `?riding=<id>&m=<meters>` opens the session with simulated sensors. */
const simulatedOne = import.meta.env.DEV ? new URLSearchParams(location.search).get('ride') : null;
if (simulatedOne) {
  choice.route = simulatedOne;
  choice.start = Number(new URLSearchParams(location.search).get('m')) || 0;
  const mode = new URLSearchParams(location.search).get('mode');
  if (mode === 'gradient') choice.mode = { kind: 'gradient', scale: 80 };
  if (mode === 'fixed') choice.mode = { kind: 'fixed', watts: 180 };
  if (mode === 'workout')
    choice.mode = {
      kind: 'workout',
      intensity: 100,
      scale: 100,
      workout: STOCK.find((e) => e.id === new URLSearchParams(location.search).get('workout')) ?? STOCK[5]!,
    };
  if (location.search.includes('phases')) choice.extras = { warm: true, calm: true };
  if (location.search.includes('rival')) choice.rival = 'ride';
  if (location.search.includes('measure')) localStorage.setItem('measure', 'true');
  void Promise.all([connectTrainer(true, () => {}), connectStrap(true, () => {})]).then(() => app.show('riding'));
}
if (direct) choice.route = direct;
const preview = import.meta.env.DEV ? new URLSearchParams(location.search).get('setup') : null;
if (preview) choice.route = preview;
if (preview) app.show('prepare');
else if (direct) app.show('valley');
else if (!simulatedOne) void command().then((yes) => app.show(yes ? 'valley' : 'menu'));
