import { FIELDS, pointAt, type Route } from '../route/route';

export type P = [x: number, y: number];
/** Journey fitted into a box, with north up. `track` separates the outbound and return legs: pixels to the right of the direction of travel. */
export function fitIn(r: Route, w: number, h: number, edge: number, track = 0, step = 60): { p: P[]; m: number[] } {
  const n = Math.max(2, Math.ceil(r.extent / step)),
    q = Array.from({ length: n + 1 }, (_, i) => pointAt(r, (i / n) * r.extent));
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (let i = 0; i < r.centerline.length; i += FIELDS * 8) {
    const x = r.centerline[i]!,
      z = r.centerline[i + 2]!;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const k = Math.min((w - 2 * edge) / Math.max(1, x1 - x0), (h - 2 * edge) / Math.max(1, z1 - z0)),
    offsetX = (w - (x1 - x0) * k) / 2,
    offsetZ = (h - (z1 - z0) * k) / 2;
  return {
    m: q.map((_, i) => (i / n) * r.extent),
    p: q.map((e) => [offsetX + (e.x - x0) * k + Math.cos(e.heading) * track, offsetZ + (e.z - z0) * k + Math.sin(e.heading) * track]),
  };
}
export const line = (p: readonly P[]) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
/** Profile area, to draw it at the foot. */
export function profile(r: Route, w: number, h: number, n = 160): string {
  const y = Array.from({ length: n + 1 }, (_, i) => pointAt(r, (i / n) * r.extent).y),
    lo = Math.min(...y),
    high = Math.max(30, Math.max(...y) - lo);
  return y.map((v, i) => `${i ? 'L' : 'M'}${((i / n) * w).toFixed(1)} ${(h - 3 - ((v - lo) / high) * (h - 8)).toFixed(1)}`).join('');
}
