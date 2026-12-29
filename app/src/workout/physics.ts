import { trainerGradient, type Route } from '../route/route';

/** Mass of rider and bike in kg; cda in m². */
export type Body = { mass: number; dragArea: number };
const G = 9.81,
  ROLLING_RESISTANCE = 0.005,
  AIR = 1.2,
  DRIVETRAIN = 0.97,
  STEP = 0.1;
export const DRAG_AREA = { book: 0.32, min: 0.25, max: 0.7 } as const;

/** Speed after `dt` seconds. It adds energy rather than speed, so starting from zero does not divide by zero. */
export function advanceBy(v: number, watts: number, gradient: number, c: Body, dt: number): number {
  const w = Number.isFinite(watts) ? Math.max(0, watts) * DRIVETRAIN : 0,
    a = Math.atan(gradient / 100);
  for (let missing = dt; missing > 1e-9; missing -= STEP) {
    const h = Math.min(STEP, missing),
      braking = c.mass * G * (Math.sin(a) + ROLLING_RESISTANCE * Math.cos(a)) + 0.5 * AIR * c.dragArea * v * v;
    v = Math.sqrt(Math.max(0, v * v + (2 * w * h) / c.mass));
    v = Math.max(0, v - (braking / c.mass) * h);
  }
  return v;
}

/** Seconds needed at those watts over the route, or from `from.m` at `from.v` m/s up to `from.until`. Gives up after 6 hours. */
export function durationText(
  r: Route,
  watts: (m: number) => number,
  c: Body,
  from: { m: number; v: number; until: number } = { m: 0, v: 0, until: r.extent },
): number {
  let { m, v } = from,
    t = 0;
  const dt = 0.25;
  while (m < from.until && t < 21600) {
    v = advanceBy(v, watts(m), trainerGradient(r, m), c, dt);
    if (v < 1) v = 1;
    /* whoever did the ride got through there: a moment at 0 W uphill does not leave it stuck */ m += v * dt;
    t += dt;
  }
  return t;
}
export const actualWatts =
  (r: Route) =>
  (m: number): number => {
    const n = r.real!.length / 2;
    return r.real![Math.min(n - 1, Math.max(0, Math.round(m / 10))) * 2 + 1]!;
  };

/** Air drag with which the ride's watts take as long as it took on the road. `limit`: the data called for going outside what is reasonable. */
export function calibrate(r: Route, mass: number): { dragArea: number; limit: boolean } {
  if (!r.real?.length) return { dragArea: DRAG_AREA.book, limit: false };
  const meta = r.real[r.real.length - 2]!,
    w = actualWatts(r),
    takesLong = (dragArea: number) => durationText(r, w, { mass, dragArea });
  if (takesLong(DRAG_AREA.min) >= meta) return { dragArea: DRAG_AREA.min, limit: true };
  if (takesLong(DRAG_AREA.max) <= meta) return { dragArea: DRAG_AREA.max, limit: true };
  let a: number = DRAG_AREA.min,
    b: number = DRAG_AREA.max;
  for (let i = 0; i < 10; i++) {
    const q = (a + b) / 2;
    if (takesLong(q) < meta) a = q;
    else b = q;
  }
  return { dragArea: (a + b) / 2, limit: false };
}
