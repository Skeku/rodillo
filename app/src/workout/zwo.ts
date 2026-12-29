import { t } from '../i18n';
import type { Workout, Step } from './workout';
import { crc32 } from '../route/container';

export const ZWO_NOTICE = {
  get broken() {
    return t('workout.zwoBroken');
  },
  get runOn() {
    return t('workout.zwoRun');
  },
  get empty() {
    return t('workout.zwoEmpty');
  },
  get extent() {
    return t('workout.zwoLong');
  },
};
const HOURS = 12 * 3600,
  BLOCKS = 1000,
  /** Middle of each zone, in case only the zone is given. */ ZONE = [0.5, 0.5, 0.65, 0.83, 0.98, 1.12, 1.35, 1.6];
/** Reads a Zwift workout. With no name in the file or its title, it is left empty: `workoutName` fills it in. `PowerLow` is where a ramp starts and `PowerHigh` where it ends, cool-down included. */
export function readZwo(text: string, fileName = ''): Workout {
  const clean = text.replace(/^\uFEFF/, '').trim(),
    open = (t: string) => new DOMParser().parseFromString(t, 'application/xml'),
    badly = (d: Document) => d.getElementsByTagName('parsererror').length > 0;
  let d = open(clean);
  if (badly(d)) d = open(clean.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;'));
  if (badly(d)) throw new Error(ZWO_NOTICE.broken);
  const datum = (q: string) => d.querySelector(`workout_file > ${q}`)?.textContent?.trim() ?? '',
    body = d.querySelector('workout_file > workout');
  if (!body) throw new Error(ZWO_NOTICE.broken);
  if (/run/i.test(datum('sportType')) || /distance/i.test(datum('durationType'))) throw new Error(ZWO_NOTICE.runOn);
  const num = (s: string | null | undefined): number | null => {
      const v = s?.trim() ? Number(s.trim().replace(',', '.')) : NaN;
      return Number.isFinite(v) ? v : null;
    },
    own = num(datum('ftpOverride')),
    steps: Step[] = [];
  const put = (duration: number | null, from: number | null, a: number | null, rpm: number | null) => {
    if (!duration || duration < 1) return;
    if (from !== null && (from < 0 || a === null || a < 0)) throw new Error(ZWO_NOTICE.broken);
    if (steps.length >= BLOCKS) throw new Error(ZWO_NOTICE.extent);
    let w = false,
      x = from,
      y = a;
    if (x !== null && y !== null) {
      if (Math.max(x, y) > 5) w = true;
      else if (own) {
        w = true;
        x *= own;
        y *= own;
      }
    } // nobody asks for five times their FTP: above that they are watts
    steps.push({
      duration: Math.round(duration),
      from: x,
      to: y,
      ...(w ? { w } : {}),
      ...(rpm && rpm >= 30 && rpm <= 200 ? { rpm: Math.round(rpm) } : {}),
    });
  };
  for (const e of body.children) {
    const at = new Map([...e.attributes].map((q) => [q.name.toLowerCase(), q.value])),
      v = (...k: string[]) => {
        for (const q of k) {
          const n = num(at.get(q));
          if (n !== null) return n;
        }
        return null;
      },
      k = e.tagName.toLowerCase(),
      middle = (x: number | null, y: number | null) => (x !== null && y !== null ? (x + y) / 2 : (x ?? y)),
      zone = v('zone'),
      duration = v('duration'),
      rpm = v('cadence');
    if (k === 'textevent' || k === 'textnotification') continue;
    if (k === 'intervalst') {
      const n = Math.max(1, Math.round(v('repeat') ?? 1)),
        on = v('onpower') ?? middle(v('poweronlow'), v('poweronhigh')),
        off = v('offpower') ?? middle(v('powerofflow'), v('poweroffhigh'));
      for (let i = 0; i < n; i++) {
        if (!v('onduration') && !v('offduration')) break;
        put(v('onduration'), on, on, rpm);
        put(v('offduration'), off, off, v('cadenceresting'));
      }
    } else if (['freeride', 'maxeffort', 'restday'].includes(k)) put(duration, null, null, rpm);
    else {
      const fixed = v('power') ?? (zone !== null ? ZONE[Math.min(7, Math.max(0, Math.round(zone)))]! : null),
        lo = v('powerlow'),
        hi = v('powerhigh');
      if (['warmup', 'cooldown', 'ramp'].includes(k)) {
        const x = lo ?? fixed ?? hi,
          y = hi ?? fixed ?? lo;
        put(duration, x, y, rpm);
      } else {
        const x = fixed ?? middle(lo, hi);
        put(duration, x, x, rpm);
      }
    }
  }
  if (!steps.length) throw new Error(ZWO_NOTICE.empty);
  if (steps.reduce((s, p) => s + p.duration, 0) > HOURS) throw new Error(ZWO_NOTICE.extent);
  return {
    id: `z${crc32(new TextEncoder().encode(clean)).toString(36)}`,
    name: (datum('name') || fileName.replace(/\.zwo$/i, '')).replace(/\s+/g, ' ').slice(0, 80),
    steps,
  };
}
