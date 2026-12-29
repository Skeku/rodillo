import { t, type Key } from '../i18n';
import { workout as texts } from '../i18n/strings/workout';
import type { Settings } from './target';

/** A timed block. `from` and `a`, fractions of FTP (1 = FTP) or watts if `w`; equal, steady block; null, no target. */
export type Step = { duration: number; from: number | null; to: number | null; w?: boolean; rpm?: number };
export type Recipe = { warm: number; timesCount: number; work: number; force: number; rest: number; easy: number; calm: number };
export type Workout = { id: string; name: string; steps: Step[]; /** Used to edit it again. */ recipe?: Recipe };
/** Nothing above this is ever sent, whoever asks. In the other modes, `CAP`. */
export const WORKOUT_CAP = 700;

const fixed = (duration: number, v: number): Step => ({ duration, from: v, to: v }),
  ramp = (duration: number, from: number, to: number): Step => ({ duration, from, to });
const intervals = (n: number, duration: number, v: number, clamp: number, easy: number): Step[] =>
  Array.from({ length: n }, (_, i) => [fixed(duration, v), ...(i < n - 1 && clamp ? [fixed(clamp, easy)] : [])]).flat();
const WARM_UP = ramp(600, 0.5, 0.75),
  CALM = ramp(300, 0.6, 0.45);
/** Known by its id: the name is looked up each time it is shown. */
const stock = (id: string, key: Key, steps: Step[]): Workout => ({
  id,
  get name() {
    return t(key);
  },
  steps,
});
export const STOCK: readonly Workout[] = [
  stock('recovery', 'workout.recovery', [ramp(300, 0.45, 0.55), fixed(1800, 0.55), ramp(300, 0.55, 0.45)]),
  stock('background', 'workout.endurance', [ramp(600, 0.5, 0.68), fixed(2700, 0.68), ramp(300, 0.6, 0.45)]),
  stock('sweet-spot', 'workout.sweetSpot', [WARM_UP, ...intervals(3, 720, 0.9, 240, 0.55), CALM]),
  stock('threshold', 'workout.threshold', [WARM_UP, ...intervals(4, 480, 1, 180, 0.55), CALM]),
  stock('vo2', 'workout.vo2', [WARM_UP, ...intervals(5, 180, 1.18, 180, 0.5), CALM]),
  stock('30-30', 'workout.thirties', [
    WARM_UP,
    ...intervals(10, 30, 1.25, 30, 0.5),
    fixed(300, 0.5),
    ...intervals(10, 30, 1.25, 30, 0.5),
    CALM,
  ]),
];

export const total = (e: Pick<Workout, 'steps'>): number => e.steps.reduce((s, p) => s + p.duration, 0);
/** Which block is up at `t` seconds. Null, none left. */
export function stepAt(
  e: Pick<Workout, 'steps'>,
  t: number,
): { i: number; step: Step; goes: number; remaining: number; next: Step | null } | null {
  let from = 0;
  for (const [i, step] of e.steps.entries()) {
    if (t < from + step.duration - 1e-6)
      return { i, step, goes: t - from, remaining: from + step.duration - t, next: e.steps[i + 1] ?? null };
    from += step.duration;
  }
  return null;
}
type Measurements = Pick<Settings, 'ftp' | 'minimum' | 'adjustment'>;
/** Watts to send at a point of the block, from 0 to 1. Null, no target. */
export function stepWatts(p: Step, k: number, intensity: number, a: Measurements): number | null {
  if (p.from === null || p.to === null) return null;
  const v = (p.from + (p.to - p.from) * Math.min(1, Math.max(0, k))) * (p.w ? 1 : a.ftp) * (intensity / 100);
  return Math.min(WORKOUT_CAP, Math.max(0, Math.round(Math.max(a.minimum, v) * (1 + a.adjustment / 100))));
}
/** Expected average power, to work out how far you will get. Parts with no target count as easy riding. */
export const expectedMean = (e: Pick<Workout, 'steps'>, intensity: number, a: Measurements): number =>
  e.steps.reduce((s, p) => s + p.duration * (stepWatts(p, 0.5, intensity, a) ?? a.ftp * 0.6), 0) / Math.max(1, total(e));

/** Durations that plus and minus step through in the editor. */
export const TIMES = [
  0, 10, 15, 20, 30, 40, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 420, 480, 600, 720, 900, 1200, 1500, 1800, 2400, 2700, 3600,
] as const;
export const otherTime = (s: number, d: -1 | 1, minimum = 0): number => {
  const v = TIMES.filter((q) => q >= minimum);
  return (d > 0 ? v.find((q) => q > s) : [...v].reverse().find((q) => q < s)) ?? s;
};
export const RECIPE: Recipe = { warm: 600, timesCount: 4, work: 480, force: 100, rest: 180, easy: 55, calm: 300 };
/** “8 min”, “30 s” or “1:30”. */
export const short = (s: number): string =>
  s % 60 === 0 ? `${s / 60} min` : s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const recipeParts = (r: Recipe) => ({ work: `${r.timesCount > 1 ? `${r.timesCount} x ` : ''}${short(r.work)}`, force: r.force });
export const recipeName = (r: Recipe): string => t('workout.recipe', recipeParts(r));
/** Left unnamed by the rider: empty, or the automatic name in either language. */
const isAutomatic = (name: string, r: Recipe): boolean => {
  const { work, force } = recipeParts(r);
  return !name || [texts.en, texts.es].some((q) => q.recipe.replace('{work}', work).replace('{force}', String(force)) === name);
};
/** The name to show: built-in and automatic ones follow the language; one typed by the rider or read from a file stays as it is. */
export const workoutName = (e: Pick<Workout, 'id' | 'name' | 'recipe'>): string =>
  STOCK.find((q) => q.id === e.id)?.name ??
  (e.recipe && isAutomatic(e.name, e.recipe) ? recipeName(e.recipe) : e.name || t('workout.untitled'));
/** A workout read from disk, with the name to show. */
export const named = (e: Workout): Workout => ({ ...e, name: workoutName(e) });
/** Ramp up to three quarters of the work, never above 75 %, then the intervals and the cool-down. */
export function fromRecipe(r: Recipe): Step[] {
  const f = r.force / 100,
    g = r.easy / 100;
  return [
    ...(r.warm ? [ramp(r.warm, 0.5, Math.max(0.5, Math.min(0.75, f * 0.75)))] : []),
    ...intervals(r.timesCount, r.work, f, r.rest, g),
    ...(r.calm ? [ramp(r.calm, Math.min(0.6, f), 0.45)] : []),
  ];
}
