import { t } from '../i18n';
import type { Route } from '../route/route';
import { one } from '../widgets/texts';
import type { SavedSession } from './saved';

export type Rival = 'ride' | 'latest' | 'best';
type Times = (m: number) => number;
const END_MARK = 60;
/** Seconds to reach each meter, interpolated. Both lists are increasing. */
function table(ms: readonly number[], ts: readonly number[]): Times {
  return (m) => {
    let a = 0,
      b = ms.length - 1;
    if (m <= ms[0]!) return ts[0]!;
    if (m >= ms[b]!) return ts[b]!;
    while (b - a > 1) {
      const q = (a + b) >> 1;
      if (ms[q]! <= m) a = q;
      else b = q;
    }
    const d = ms[b]! - ms[a]!;
    return ts[a]! + (d > 0 ? ((ts[b]! - ts[a]!) * (m - ms[a]!)) / d : 0);
  };
}
/** Where the other rider is. The clock is the moving time, excluding warm-up and pauses. */
export class Ghost {
  private t0 = 0;
  /** Lead you started with: saved with the session so it resumes the same way. */
  get offset(): number {
    return this.t0;
  }
  set offset(v: number) {
    this.t0 = v;
  }
  constructor(
    private timeAt: Times,
    private extent: number,
    m0 = 0,
  ) {
    this.align(m0, 0);
  }
  /** Lines up alongside at meter `m` when the clock reads `s`. */
  align(m: number, s: number): void {
    this.t0 = this.timeAt(m) - s;
  }
  meterAt(s: number): number {
    const t = s + this.t0;
    let a = 0,
      b = this.extent;
    for (let i = 0; i < 24; i++) {
      const q = (a + b) / 2;
      if (this.timeAt(q) <= t) a = q;
      else b = q;
    }
    return (a + b) / 2;
  }
  /** Positive means you are ahead. */
  difference(m: number, s: number): { seconds: number; meters: number } {
    return { seconds: this.timeAt(m) - this.t0 - s, meters: m - this.meterAt(s) };
  }
}
const wholeOne = (r: Route, g: SavedSession) =>
  g.closedShut && !g.simulatedOne && g.route === r.id && !g.jumpList.length && g.done >= r.extent - END_MARK;
/** How long it took to cover. Warm-up counts: those were kilometers too. */
const took = (r: Route, g: SavedSession) => g.samples.find((x) => x.m >= r.extent - END_MARK)?.t ?? Infinity;
export function pick(r: Route, s: readonly SavedSession[], which: Rival): Times | null {
  if (which === 'ride') {
    const q = r.real;
    if (!q?.length) return null;
    const n = q.length / 2;
    return table(
      Array.from({ length: n }, (_, i) => Math.min(r.extent, i * 10)),
      Array.from({ length: n }, (_, i) => q[i * 2]!),
    );
  }
  const v = s.filter((g) => wholeOne(r, g));
  if (!v.length) return null;
  const g =
    which === 'latest'
      ? [...v].sort((a, b) => b.startPoint.localeCompare(a.startPoint))[0]!
      : v.reduce((a, b) => (took(r, b) < took(r, a) ? b : a));
  const m: number[] = [0],
    t: number[] = [0];
  for (const x of g.samples)
    if (x.m > m[m.length - 1]!) {
      m.push(x.m);
      t.push(x.t);
    }
  return table(m, t);
}
export const selectable = (r: Route, s: readonly SavedSession[]): Rival[] =>
  (['ride', 'latest', 'best'] as const).filter((c) => pick(r, s, c));
export function ghostText({ seconds, meters }: { seconds: number; meters: number }): string {
  const s = Math.round(Math.abs(seconds)),
    m = Math.round(Math.abs(meters));
  if (s < 1 && m < 5) return t('workout.level');
  const time = s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return t(seconds >= 0 ? 'workout.ahead' : 'workout.behind', { time, gap: m < 1000 ? `${m} m` : `${one(m / 1000)} km` });
}
