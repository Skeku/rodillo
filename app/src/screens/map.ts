import type { SavedSession } from '../workout/saved';
import { wattsZone } from '../workout/target';
import { fitIn, line, type P } from '../widgets/trace';
import { t as tx } from '../i18n';
import type { Route } from '../route/route';

/** Consecutive pieces of the route with the power zone they were done in, or 0 where you did not ride. */
export function byZones(g: Pick<SavedSession, 'samples' | 'settings'>, m: readonly number[]): { zone: number; from: number; to: number }[] {
  const n = m.length - 1,
    s = new Float64Array(n),
    k = new Uint32Array(n),
    step = m[n]! / n;
  for (const x of g.samples)
    if (x.w !== null) {
      const i = Math.min(n - 1, Math.floor(x.m / step));
      s[i]! += x.w;
      k[i]!++;
    }
  // At 60 km/h there are pieces with no sample at all: they inherit from the previous one if the gap is short.
  const z = Array.from({ length: n }, (_, i) => (k[i] ? wattsZone(s[i]! / k[i]!, g.settings.ftp) : 0) as number);
  for (let i = 1; i < n - 1; i++) if (!z[i] && z[i - 1] && (z[i + 1] || z[i + 2])) z[i] = z[i - 1]!;
  const out: { zone: number; from: number; to: number }[] = [];
  z.forEach((v, i) => {
    const u = out[out.length - 1];
    if (u && u.zone === v) u.to = i + 1;
    else out.push({ zone: v, from: i, to: i + 1 });
  });
  return out;
}
/** Map of the route colored by your watts. The way out and the way back each run on their own side. */
export function zonesMap(r: Route, g: SavedSession, w: number, h: number): string {
  const { p, m } = fitIn(r, w, h, 34, 4.2),
    t = byZones(g, m),
    chunk = (q: { from: number; to: number }) => line(p.slice(q.from, q.to + 1)),
    [x, y] = p[0] as P;
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${tx('screens.zonesMap')}"><defs><mask id="strokeLine" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><path class="discovers" pathLength="1" d="${line(p)}"/></mask></defs><path class="base" d="${line(p)}"/><g mask="url(#strokeLine)">${t
    .filter((q) => q.zone)
    .map((q) => `<path class="t${q.zone}" d="${chunk(q)}"/>`)
    .join('')}</g><circle class="start-m" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8"/></svg>`;
}
