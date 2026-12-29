import { widthAt, lane, pointAt, type Route } from '../route/route';

/** Who else is on the road and what they do. No graphics: tested on its own. Everything is in route meters; `dir` −1 is oncoming. */
export type Kind = 'car' | 'motorbike' | 'bike';
export type Vehicle = {
  id: number;
  kind: Kind;
  dir: 1 | -1;
  s: number;
  /** m/s */ v: number;
  wants: number;
  /** Their usual pace: `wants` drops while they let themselves fall back. */ taste: number;
  /** Meters to the right of the route centerline. */ lat: number;
  vlat: number;
  overtakes: boolean;
  greets: boolean;
  cuts: boolean;
  /** Seconds waiting behind to overtake. */ waiting: number;
};
export type Life = 'nothing' | 'few' | 'normal';
export const readLife = (bounds: Pick<Storage, 'getItem'> = localStorage): Life => {
  const v = bounds.getItem('life');
  return v === 'nothing' || v === 'few' ? v : 'normal';
};

/** Width from which two directions fit. Roundabouts and one-way streets are narrower: nobody comes the other way there. */
export const TWO_WAY = 5.4;
const SOMETHING = 3.9,
  AHEAD = 320,
  FORGET_DIST = 340,
  /** A cyclist who has passed you is dropped sooner: at that distance it is seven pixels tall and twenty parts. */ BIKE_FORGET_DIST = 190,
  BEHIND = 130,
  /** How long a car waits behind before falling back. */ PATIENCE = 25,
  /** Average seconds between one and the next. */ EVERY = { front: 17, after: 34, bike: 70, quick: 210 };
export const LENGTH: Record<Kind, number> = { car: 4.3, motorbike: 2.1, bike: 1.7 };

/** Running count of invalid points: telling whether a whole stretch works is one subtraction. */
class Segments {
  private a: Uint32Array;
  constructor(
    private r: Route,
    minimum: number,
  ) {
    const n = Math.floor(r.extent / r.step) + 1;
    this.a = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const m = i * r.step,
        g = Math.abs(((pointAt(r, m + 20).heading - pointAt(r, m - 20).heading + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      this.a[i + 1] = this.a[i]! + (widthAt(r, m) < minimum || g > 2.2 ? 1 : 0);
    } // in a U-turn nobody else turns
  }
  free(from: number, a: number): boolean {
    if (from < 0 || a > this.r.extent || a < from) return false;
    const k = (m: number) => Math.min(this.a.length - 1, Math.max(0, Math.floor(m / this.r.step)));
    return this.a[k(a) + 1 < this.a.length ? k(a) + 1 : k(a)]! === this.a[k(from)]!;
  }
}

export class Traffic {
  vehicles: Vehicle[] = [];
  private double: Segments;
  private track: Segments;
  private remainingCount: Record<keyof typeof EVERY, number>;
  private n = 0;
  private rider = 0;
  constructor(
    private r: Route,
    private life: Life,
    private rng: () => number = Math.random,
  ) {
    this.double = new Segments(r, TWO_WAY);
    this.track = new Segments(r, SOMETHING);
    this.remainingCount = this.dodge(0.35);
  }
  private dodge(portion = 1) {
    const s = {} as Record<keyof typeof EVERY, number>;
    for (const k of Object.keys(EVERY) as (keyof typeof EVERY)[]) s[k] = this.waiting(k) * portion;
    return s;
  }
  private waiting(k: keyof typeof EVERY): number {
    return EVERY[k] * (this.life === 'few' ? 2.6 : 1) * (0.25 + 0.75 * -Math.log(1 - this.rng() * 0.95));
  }
  /** After a jump, the road starts empty. */
  restart(): void {
    this.vehicles = [];
    this.remainingCount = this.dodge(0.35);
  }
  /** If an oncoming cyclist waves and is already close, the wave is returned. */
  get greeting(): boolean {
    return this.vehicles.some((q) => q.greets && q.s - this.rider > 3 && q.s - this.rider < 24);
  }

  private spawn(k: keyof typeof EVERY, m: number, vYo: number): void {
    const bike = k === 'bike' || k === 'quick',
      dir = k === 'front' || k === 'bike' ? -1 : 1,
      kind: Kind = bike ? 'bike' : this.rng() < 0.14 ? 'motorbike' : 'car',
      s = dir < 0 ? m + AHEAD : m - (bike ? 60 : BEHIND),
      wants = bike ? (dir < 0 ? 6.6 + this.rng() * 2.2 : vYo + 2 + this.rng()) : 14 + this.rng() * 7;
    if (
      dir < 0
        ? !this.double.free(Math.max(0, m - 60), s)
        : !this.track.free(s, Math.min(this.r.extent, m + 350)) || wants - vYo < 1.8 || (k === 'quick' && vYo > 12.5)
    )
      return; // at 45 km/h a bike does not overtake you
    if (
      this.vehicles.some((q) => q.dir === dir && Math.abs(q.s - s) < 45) ||
      this.vehicles.filter((q) => (q.kind === 'bike') === bike).length >= (bike ? 2 : 6)
    )
      return;
    const w = widthAt(this.r, s);
    this.vehicles.push({
      id: ++this.n,
      kind,
      dir,
      s,
      v: wants,
      wants,
      taste: wants,
      lat: dir * w * (bike ? 0.33 : 0.25),
      vlat: 0,
      overtakes: false,
      greets: false,
      waiting: 0,
      cuts: bike && dir < 0 && this.rng() < 0.85,
    });
  }
  /** What the bend allows: above 2.5 m/s² sideways nobody is comfortable. */
  private curve(q: Vehicle): number {
    const a = pointAt(this.r, q.s + q.dir * 4).heading,
      b = pointAt(this.r, q.s + q.dir * 26).heading,
      g = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) / 22;
    return Math.sqrt(2.5 / Math.max(g, 1e-3));
  }

  /** Is there a solid line between those two meters? */
  private stripe(from: number, a: number): boolean {
    return !!this.r.solidLines?.some(([x, y]) => x < a && y > from);
  }

  /** Minimum pace of whoever is ahead of you so that you do not catch them. It pushes the whole queue: if the first one does not pull, the second would run into them. */
  private nudges(m: number, vYo: number): Map<number, { v: number; hurry: number }> {
    const out = new Map<number, { v: number; hurry: number }>();
    let edge = m,
      vb = vYo;
    for (const q of this.vehicles.filter((o) => o.dir > 0 && o.s > m).sort((a, b) => a.s - b.s)) {
      const gap = q.s - LENGTH[q.kind] / 2 - edge;
      if (gap > 12 + Math.max(0, vb - q.v) * 5) break;
      const asks = vb + 1.5,
        closes = Math.max(0, asks - q.v);
      out.set(q.id, { v: asks, hurry: Math.max(9, closes ** 2 / (2 * Math.max(0.5, gap - 3))) });
      edge = q.s + LENGTH[q.kind] / 2;
      vb = asks;
    }
    return out;
  }
  move(m: number, kmh: number, dt: number): readonly Vehicle[] {
    this.rider = m;
    if (this.life === 'nothing') return this.vehicles;
    const vYo = kmh / 3.6,
      r = this.r;
    for (const k of Object.keys(EVERY) as (keyof typeof EVERY)[])
      if ((this.remainingCount[k] -= dt) <= 0) {
        this.remainingCount[k] = this.waiting(k);
        this.spawn(k, m, vYo);
      }
    const pushes = this.nudges(m, vYo);
    // Whoever is in front goes first: those behind brake according to what that one has just done.
    for (const q of [...this.vehicles].sort((a, b) => b.s * b.dir - a.s * a.dir)) {
      const e = pushes.get(q.id),
        w = widthAt(r, q.s),
        bike = q.kind === 'bike',
        slope = bike ? pointAt(r, q.s).slope * q.dir : 0;
      let v = Math.min(q.wants, this.curve(q)),
        lat = q.dir * w * (bike ? 0.33 : 0.25);
      let hurry = 1.8;
      if (bike) v = q.dir > 0 ? Math.max(vYo + (q.s > m + 6 ? 4 : 2), 3) : Math.min(13, Math.max(3.2, q.wants - 0.62 * slope));
      if (q.dir > 0) {
        const gap = m - q.s,
          step = LENGTH[q.kind] / 2 + 4;
        if (gap < -step - 3) q.overtakes = false;
        // If you are faster than them, you do not ride through them: they pull away so as not to be in the way. Happens going down a mountain pass or watching the scenery at 100.
        const openWide = () => {
          if (q.overtakes) lat = lane(r, m) - (bike ? 1.35 : q.kind === 'motorbike' ? 1.95 : 2.7);
        }; // a meter and a half of clearance, as the law requires
        if (gap < 0) {
          openWide();
          q.wants = q.taste;
          q.waiting = 0;
          if (e && v < e.v) {
            v = e.v;
            hurry = e.hurry;
          }
        } else {
          if (
            q.overtakes &&
            !bike &&
            gap > 8 + Math.max(0, q.v - vYo) ** 2 / 9 /* how long it takes to brake: any closer, it finishes */ &&
            !this.can(q, m, vYo, gap + step)
          )
            q.overtakes = false; // still behind: better to wait
          else if (!q.overtakes && gap > 0 && gap < 16 + Math.max(0, q.v - vYo) * 2.4)
            q.overtakes = bike ? widthAt(r, m) >= SOMETHING : this.can(q, m, vYo, gap + step);
          openWide();
          q.waiting = gap > 0 && gap < 40 && !q.overtakes ? q.waiting + dt : 0;
          if (!bike && q.waiting > PATIENCE) {
            const pair = this.vehicles.some(
              (o) => o.id < q.id && o.dir > 0 && o.kind !== 'bike' && o.waiting > PATIENCE && Math.abs(o.s - q.s) < 9,
            );
            q.wants = Math.max(pair ? 1.5 : 3, vYo * (pair ? 0.3 : 0.6));
            v = Math.min(v, q.wants);
          } // if two fall back side by side, one more: otherwise the outer one never returns to its lane
          if (!q.overtakes && gap > 0)
            v = Math.min(v, Math.max(0, vYo + (gap - 14) * 0.4)); // behind the camera, not inside it
          else if (gap > 0 && Math.abs(q.lat - lane(r, m)) < (bike ? 0.9 : q.kind === 'motorbike' ? 1.2 : 1.9))
            v = Math.min(v, Math.max(0, vYo + (gap - 5) * 0.6)); // not yet pulled out: it does not drive over the top
        }
      } else q.greets = q.cuts && q.s - m < 40 && q.s - m > -2;
      // Whoever is ahead in the same direction and the same part of the roadway takes precedence, even over the hurry not to be in your way.
      let braking = 4.5,
        cap = Infinity;
      for (const o of this.vehicles) {
        if (
          o === q ||
          o.dir !== q.dir ||
          (o.s - q.s) * q.dir <= 0 ||
          Math.abs(o.lat - q.lat) >= (o.vlat * (q.lat - o.lat) > 0.1 ? 2.8 : 1.5)
        )
          continue; // whoever is cutting in ahead counts too
        const gap = (o.s - q.s) * q.dir - (LENGTH[o.kind] + LENGTH[q.kind]) / 2;
        if (gap < 0) {
          v = Math.min(v, o.v * 0.7);
          continue;
        } // they are side by side: it drops back without slamming the brakes
        const yields = Math.max(0, o.v + (gap - 6 - o.v * 0.7) * 0.5);
        v = Math.min(v, e ? Math.max(yields, Math.min(e.v, o.v + (gap - 2) * 0.5)) : yields);
        /* when in a hurry the gap shrinks, without ever touching */ if (q.v > o.v)
          braking = Math.max(braking, (q.v - o.v) ** 2 / (2 * Math.max(0.3, gap - 1.5)));
        cap = Math.min(cap, Math.max(0, (gap - 0.8) / dt));
      }
      if (
        this.vehicles.some(
          (o) =>
            o !== q &&
            o.dir === q.dir &&
            (o.lat - q.lat) * (lat - q.lat) > 0 &&
            Math.abs(o.s - q.s) < (LENGTH[o.kind] + LENGTH[q.kind]) / 2 + 3 &&
            Math.abs(o.lat - lat) < 1.9,
        )
      )
        lat = q.lat; // someone is alongside: do not close in on them
      lat = Math.max(-w / 2 + 0.4 + (bike ? 0 : 0.55), Math.min(w / 2 - 0.4, lat));
      q.v = Math.min(cap, q.v + Math.max(-braking * dt, Math.min(hurry * dt, v - q.v)));
      q.vlat += (Math.max(-1.5, Math.min(1.5, (lat - q.lat) * 1.1)) - q.vlat) * Math.min(1, dt * 3);
      if (q.v < 0.5) q.vlat = 0;
      if (
        this.vehicles.some(
          (o) =>
            o !== q &&
            o.dir === q.dir &&
            (o.lat - q.lat) * q.vlat > 0 &&
            Math.abs(o.lat - q.lat) < 1.75 &&
            Math.abs(o.s - q.s) < (LENGTH[o.kind] + LENGTH[q.kind]) / 2 + 1.5,
        )
      )
        q.vlat = 0; // not even momentum pushes it into the one beside it
      q.lat += q.vlat * dt;
      q.s += q.dir * q.v * dt;
    }
    this.vehicles = this.vehicles.filter((q) => {
      const d = q.s - m;
      if (d >= (q.kind === 'bike' && q.dir > 0 ? BIKE_FORGET_DIST : FORGET_DIST) || d <= -BEHIND - 10 || q.s <= 0 || q.s >= r.extent)
        return false;
      // Whoever is already on the road stays on it, also in a roundabout or a narrowing: nobody in view is deleted.
      return (d > -50 && d < 300) || (q.dir > 0 ? this.track : this.double).free(q.s, q.s);
    });
    return this.vehicles;
  }
  /** Overtaking needs room for both directions and nobody coming for as long as it lasts. */
  private can(q: Vehicle, m: number, vYo: number, missing: number): boolean {
    if (this.vehicles.some((o) => o !== q && o.dir > 0 && o.kind !== 'bike' && o.s > q.s && o.s < m + 3)) return false; // one at a time, in order
    const t = missing / Math.max(2, Math.min(q.taste, q.v + 2) - vYo) + 4,
      finale = q.s + q.taste * t;
    if (!this.double.free(q.s, Math.min(this.r.extent, Math.max(finale, m + 12))) || this.stripe(q.s, m + 12)) return false;
    return !this.vehicles.some((o) => o.dir < 0 && o.s > q.s - 4 && o.s - Math.max(o.v, o.wants) * t < finale + 12);
  }
}
