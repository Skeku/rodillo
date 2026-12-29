import { rngAt, GROUND } from './build';
import { pointAt, type Route } from '../route/route';

/** A cow: where, which way it faces, its size, its shade (0 to 1) and what it is doing. */
export type Cow = {
  x: number;
  y: number;
  z: number;
  spin: number;
  sizeScale: number;
  tone: number;
  pose: 'foliageMass' | 'looks' | 'lying';
};
export type Meadow = { ground(x: number, z: number): number; height(x: number, z: number): number };
/** How often along the route, in meters, there can be a herd. */
export const EVERY_HERD = 380;
const NEAR = 13,
  FAR = 105;

/** Herd number `k` of the route, or none if there is no flat, clear meadow there. Always the same one: it comes from the place. */
export function herd(route: Route, k: number, p: Meadow, portion = 1): Cow[] {
  const s = (k + 0.5) * EVERY_HERD;
  if (s >= route.extent) return [];
  const c = pointAt(route, s),
    r = rngAt(c.x, c.z, 41),
    out: Cow[] = [];
  if (r() > 0.72 * portion) return [];
  const flatGround = (x: number, z: number, m: number) => {
    const y = p.height(x, z);
    return (
      Number.isFinite(y) &&
      [
        [m, 0],
        [-m, 0],
        [0, m],
        [0, -m],
      ].every(([a, b]) => p.ground(x + a!, z + b!) === GROUND.meadow && Math.abs(p.height(x + a!, z + b!) - y) < m * 0.4) &&
      p.ground(x, z) === GROUND.meadow
    );
  };
  for (let i = 0; i < 32 && !out.length; i++) {
    const m = Math.min(route.extent, Math.max(0, s + (r() - 0.5) * EVERY_HERD * 0.8)),
      lat = (NEAR + 8 + r() * (FAR - NEAR - 8)) * (r() < 0.5 ? -1 : 1),
      o = pointAt(route, m, lat);
    if (!flatGround(o.x, o.z, 7)) continue;
    const n = 3 + Math.floor(r() * 4),
      toward = r() * 6.283;
    for (let j = 0; j < n * 5 && out.length < n; j++) {
      const a = r() * 6.283,
        d = 2 + r() * 15,
        x = o.x + Math.cos(a) * d,
        z = o.z + Math.sin(a) * d,
        q = r();
      if (!flatGround(x, z, 2.5) || out.some((v) => Math.hypot(v.x - x, v.z - z) < 3.4)) continue;
      // The road winds: it may pass through the meadow again.
      let far = Infinity;
      for (let t = m - 160; t <= m + 160; t += 4)
        if (t >= 0 && t <= route.extent) {
          const e = pointAt(route, t);
          far = Math.min(far, Math.hypot(e.x - x, e.z - z));
        }
      if (far < NEAR) continue;
      out.push({
        x,
        y: p.height(x, z),
        z,
        spin: toward + (r() - 0.5) * 2.6,
        sizeScale: q > 0.9 ? 0.62 : 0.93 + r() * 0.12,
        tone: r(),
        pose: q < 0.6 ? 'foliageMass' : q < 0.8 ? 'looks' : 'lying',
      });
    }
    if (out.length < 2) out.length = 0;
  }
  return out;
}
