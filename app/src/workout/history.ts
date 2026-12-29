import type { SavedSession } from './saved';

export type Period = 'week' | 'month' | 'year';
export type Metric = 'timeValue' | 'distance' | 'climb' | 'energy';
export type Sum = Record<Metric, number> & { n: number };
export type Segment = { start: Date; until: Date; bars: { from: Date; to: Date; total: Sum }[]; total: Sum };
const nothing = (): Sum => ({ timeValue: 0, distance: 0, climb: 0, energy: 0, n: 0 });
/** kJ of a session: one watt for one second is one joule, and there is one sample per second. */
export const energy = (g: Pick<SavedSession, 'samples'>): number => g.samples.reduce((s, x) => s + (x.w ?? 0), 0) / 1000;
/** Start of the period `behind` steps before the one containing `today`. The week starts on Monday. */
export function startPoint(p: Period, today: Date, behind = 0): Date {
  const a = today.getFullYear(),
    m = today.getMonth(),
    d = today.getDate();
  return p === 'week'
    ? new Date(a, m, d - ((today.getDay() + 6) % 7) - behind * 7)
    : p === 'month'
      ? new Date(a, m - behind, 1)
      : new Date(a - behind, 0, 1);
}
/** Totals by day (week and month) or by month (year). Simulated riding is not training: it does not count. */
export function addUp(s: readonly SavedSession[], p: Period, today: Date, behind = 0): Segment {
  const start = startPoint(p, today, behind),
    until = startPoint(p, today, behind - 1),
    bars: Segment['bars'] = [],
    total = nothing();
  for (let i = 0; ; i++) {
    const from = p === 'year' ? new Date(start.getFullYear(), i, 1) : new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
      to =
        p === 'year' ? new Date(start.getFullYear(), i + 1, 1) : new Date(start.getFullYear(), start.getMonth(), start.getDate() + i + 1);
    if (from >= until) break;
    bars.push({ from, to, total: nothing() });
  }
  for (const g of s) {
    const t = new Date(g.startPoint);
    if (!g.closedShut || g.simulatedOne || !(t >= start && t < until)) continue;
    const b = bars.find((q) => t < q.to)!,
      v = { timeValue: g.seconds, distance: g.done, climb: g.climbed, energy: energy(g), n: 1 };
    for (const k of Object.keys(v) as (keyof Sum)[]) {
      b.total[k] += v[k];
      total[k] += v[k];
    }
  }
  return { start, until, bars, total };
}
/** Average of earlier efforts on the same route, for comparison. `null` if this is the first time. */
export function usual(s: readonly SavedSession[], g: SavedSession): SavedSession[] | null {
  const q = s.filter((x) => x.closedShut && !x.simulatedOne && x.route === g.route && x.id !== g.id && x.startPoint < g.startPoint);
  return q.length ? q : null;
}
