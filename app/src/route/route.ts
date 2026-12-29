import { ROUTE_NOTICE } from './container';

export type Read = (part: string) => Promise<ArrayBuffer>;
export type Segment = { start: number; until: number; watts: number };
export type Reference = { m: number; kind: 'village' | 'milestone'; name: string };
export type Meta = {
  version: number;
  id: string;
  name: string;
  attribution: string;
  extent: number;
  climbGain: number;
  step: number;
  frame: { width: number; high: number; side: number };
  chunks: string[];
  background: { step: number; columns: number; rows: number };
  segments: Segment[] | null;
  references: Reference[];
  /** Meters where the center line is solid. Without them, an old route. */ solidLines?: [start: number, until: number][];
  ride: { date: string; ftp: number | null; maxHeartRate: number | null; weight: number | null };
};
/** `centerline`: x, y, z, trainer slope (%) and roadway width, every `step` meters. `real`: seconds and watts every 10 m. */
export type Route = Meta & { centerline: Float32Array; real: Float32Array | null };
export const VERSION = 4,
  FIELDS = 5;

export function mountRoute(meta: Meta, centerline: Float32Array, real: Float32Array | null): Route {
  if (meta.version !== VERSION) throw new Error(ROUTE_NOTICE.another);
  if (centerline.length < 2 * FIELDS || centerline.length % FIELDS || !meta.chunks?.length || !(meta.extent > 0))
    throw new Error(ROUTE_NOTICE.damaged);
  return { ...meta, centerline, real };
}
export async function openRoute(read: Read): Promise<Route> {
  const meta = JSON.parse(new TextDecoder().decode(await read('route.json'))) as Meta;
  if (meta.version !== VERSION) throw new Error(ROUTE_NOTICE.another);
  const [centerline, real] = await Promise.all([read('centerline.f32'), meta.segments ? read('real.f32') : null]);
  return mountRoute(meta, new Float32Array(centerline), real && new Float32Array(real));
}

const points = (r: Route) => r.centerline.length / FIELDS;
function mix(r: Route, m: number, field: number): number {
  const u = Math.min(points(r) - 1, Math.max(0, m / r.step)),
    i = Math.min(points(r) - 2, Math.floor(u)),
    t = u - i;
  return r.centerline[i * FIELDS + field]! * (1 - t) + r.centerline[(i + 1) * FIELDS + field]! * t;
}
/** Smoothed slope: the one that goes to the trainer, the physics and the screen. */
export const trainerGradient = (r: Route, m: number): number => mix(r, m, 3);
export const widthAt = (r: Route, m: number): number => mix(r, m, 4);
/** Meters from the centerline at which the bike rides: to its right, without going off on a path. */
export const lane = (r: Route, m: number): number => widthAt(r, m) * 0.31;

export type Point = { x: number; y: number; z: number; heading: number; slope: number };
/** Point on the journey. Heading 0 = north, increasing towards the east. `rightSide`: meters from the centerline. `slope`: that of the roadway, in %. */
export function pointAt(r: Route, m: number, rightSide = 0): Point {
  const n = points(r),
    u = Math.min(n - 1, Math.max(0, m / r.step)),
    i = Math.min(n - 2, Math.floor(u)),
    t = u - i;
  const v = (k: number, c: number) => r.centerline[Math.min(n - 1, Math.max(0, k)) * FIELDS + c]!;
  // The heading is taken over 8 m and blended between segments: that way the camera doesn't jerk and a U-turn is turned, not jumped.
  const d = (c: number) => (v(i + 2, c) - v(i - 2, c)) * (1 - t) + (v(i + 3, c) - v(i - 1, c)) * t;
  let dx = d(0),
    dz = d(2);
  const dy = d(1);
  let h = Math.hypot(dx, dz);
  if (h < 1e-3) {
    dx = v(i + 1, 0) - v(i, 0);
    dz = v(i + 1, 2) - v(i, 2);
    h = Math.hypot(dx, dz) || 1;
  }
  const p = (c: number) => v(i, c) * (1 - t) + v(i + 1, c) * t;
  return {
    x: p(0) - (dz / h) * rightSide,
    y: p(1),
    z: p(2) + (dx / h) * rightSide,
    heading: Math.atan2(dx, -dz) || 0,
    slope: (100 * dy) / Math.max(h, 1),
  };
}
