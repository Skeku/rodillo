import type { SavedSession } from './saved';
import { wattsZone } from './target';

export type Summary = {
  seconds: number;
  distance: number;
  climbed: number;
  kmh: number;
  watts: number | null;
  maxWatts: number | null;
  kj: number;
  heartRate: number | null;
  maxHr: number | null;
  cadence: number | null;
  /** seconds in each power zone */ zones: number[];
  /** 0 to 1; null if there was no target */ compliance: number | null;
};
type InputEntry = Pick<SavedSession, 'seconds' | 'done' | 'climbed' | 'samples' | 'settings' | 'stops'>;
const average = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null),
  max = (v: number[]) => (v.length ? v.reduce((a, b) => Math.max(a, b), 0) : null);
export function summarize(g: InputEntry): Summary {
  const f = g.samples,
    w = f.flatMap((x) => (x.w === null ? [] : [x.w])),
    p = f.flatMap((x) => (x.ppm ? [x.ppm] : [])),
    c = f.flatMap((x) => (x.rpm ? [x.rpm] : [])),
    zones = Array(7).fill(0) as number[];
  for (const v of w) zones[wattsZone(v, g.settings.ftp) - 1]!++;
  // A second counts as met if its 10 s average is off by less than 5 % or 8 W. The 10 s after each change or stop do not count, nor inside the average.
  const cuts = new Set((g.stops ?? []).map((q) => q.t));
  let same = 0,
    okay = 0,
    total = 0;
  f.forEach((x, i) => {
    if (i && [...Array(Math.max(1, x.t - f[i - 1]!.t))].some((_, k) => cuts.has(x.t - 1 - k))) same = -1;
    same = i && x.obj !== null && Math.abs(x.obj - (f[i - 1]!.obj ?? -99)) <= 1 ? same + 1 : 0;
    if (x.obj === null || same < 20) return;
    const q = average(f.slice(i - 9, i + 1).map((k) => k.w ?? 0))!;
    total++;
    if (Math.abs(q - x.obj) <= Math.max(8, x.obj * 0.05)) okay++;
  });
  const moving = f.filter((x) => x.kmh > 0.5).length || g.seconds; // standing still in the cool-down at the finish is not riding slowly
  return {
    seconds: g.seconds,
    distance: g.done,
    climbed: g.climbed,
    kmh: moving > 0 ? (g.done / moving) * 3.6 : 0,
    watts: average(w),
    maxWatts: max(w),
    kj: w.reduce((a, b) => a + b, 0) / 1000,
    heartRate: average(p),
    maxHr: max(p),
    cadence: average(c),
    zones,
    compliance: total ? okay / total : null,
  };
}
