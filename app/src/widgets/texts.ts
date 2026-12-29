import { lang, locale, t } from '../i18n';
import type { Segment } from '../route/route';
import { wattsMargin, segmentAt } from '../workout/target';

/** Thousands with their separator even in four-digit figures. */
export const whole = (v: number) =>
  new Intl.NumberFormat(locale(), { maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean }).format(v);
/** One decimal, and never a negative zero. */
export const one = (v: number) =>
  (Number(v.toFixed(1)) + 0).toLocaleString(locale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: lang() === 'en',
  });
export const distance = (m: number) => (m >= 995 ? `${one(m / 1000)} km` : `${Math.round(m / 10) * 10} m`);
export const clock = (s: number) => {
  s = Math.floor(s);
  const m = Math.floor(s / 60) % 60,
    h = Math.floor(s / 3600),
    q = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${q}` : `${m}:${q}`;
};
export const datum = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? '--' : String(Math.round(v));
/** What remains of the segment, in time at the current speed, and what comes next. When almost stopped no time makes sense: it's shown in meters. */
export function segmentRemaining(
  segments: readonly Segment[],
  m: number,
  kmh: number,
  /** Those from `Countdown`, if any. */ seconds: number | null = null,
): { remains: string; then_: string; watts: number | null } {
  if (!segments.length) return { remains: '', then_: '', watts: null };
  const { remaining, next } = segmentAt(segments, m);
  return {
    remains: kmh < 3 ? distance(remaining) : clock(Math.max(1, Math.round(seconds ?? remaining / (kmh / 3.6)))),
    then_: next ? t('widgets.then', { next: `${next.watts} W` }) : t('widgets.thenFinish'),
    watts: next?.watts ?? null,
  };
}
/** Seconds until the segment change. The segment measures meters, so the time is an estimate: here it runs like a clock and closes in on it by running at most 25 % faster or slower. */
export class Countdown {
  private s = 0;
  private i = -1;
  private before = 0;
  private m = 0;
  private real = 0;
  private lookedAt = 0;
  /** `now`, in seconds. `takesLong`: the seconds it takes from `m`, at `v` m/s, to `until`; asked once per second. Null if barely moving or there are no segments. */
  watch(
    segments: readonly Segment[],
    m: number,
    kmh: number,
    now: number,
    takesLong: (m: number, v: number, until: number) => number,
  ): number | null {
    if (!segments.length || kmh < 3) {
      this.i = -1;
      return null;
    }
    const { i, current } = segmentAt(segments, m),
      dt = now - this.before,
      goesOn = i === this.i && dt >= 0 && dt < 2 && Math.abs(m - this.m) < 60;
    this.before = now;
    this.m = m;
    this.i = i;
    if (!goesOn || now - this.lookedAt >= 1) {
      this.real = takesLong(m, kmh / 3.6, current.until);
      this.lookedAt = now;
    } else this.real -= dt;
    if (!goesOn) return (this.s = this.real);
    this.s -= dt;
    return (this.s = Math.max(0, this.s + Math.max(-0.25 * dt, Math.min(0.25 * dt, this.real - this.s))));
  }
}
/** Warns only once per segment change, about 10 seconds before. */
export class SegmentNotice {
  private die = -1;
  watch(segments: readonly Segment[], m: number, kmh: number, seconds: number | null = null): { text: string; isNew: boolean } | null {
    if (!segments.length || kmh < 3) return null;
    const { i, remaining, next } = segmentAt(segments, m),
      s = seconds ?? remaining / (kmh / 3.6);
    if (!next || (s > 10 && this.die !== i)) return null;
    const isNew = this.die !== i;
    this.die = i;
    return { text: t('widgets.soon', { seconds: Math.max(1, Math.round(s)), next: `${next.watts} W` }), isNew };
  }
}
/** Departs from the target if the difference exceeds 10 % or 15 W, whichever is larger. */
export const subsection = (average: number, target: number): 'lowPart' | 'high' | '' => {
  const d = average - target;
  return Math.abs(d) <= wattsMargin(target) ? '' : d < 0 ? 'lowPart' : 'high';
};
