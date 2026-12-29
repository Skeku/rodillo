import type { Pose } from './cyclist';

export type Effort = { kmh: number; watts: number; rpm: number; /** % */ gradient: number; ftp: number };
/** When to stand up and when to sit down. With different margins to get in and out, and a minimum number of seconds: each watt spike can't move the rider up and down. */
export class Posture {
  private w = 0;
  private clock = 0;
  private start = -Infinity;
  private rest = -Infinity;
  private waiting = 0;
  private foot = false;
  private aero = false;
  private fromAero = -Infinity;
  /** On pause everything is forgotten: on resuming it may be at another kilometer. */
  release(): Pose {
    this.w = this.waiting = 0;
    this.foot = this.aero = false;
    this.fromAero = this.rest = -Infinity;
    return { foot: 0, aero: 0 };
  }
  watch(e: Effort, dt: number): Pose {
    this.clock += dt;
    this.w += ((Number.isFinite(e.watts) ? e.watts : 0) - this.w) * (1 - Math.exp(-dt / 2));
    const x = this.w / Math.max(80, e.ftp),
      t = this.clock,
      pedals = e.rpm > 30;
    const hard = (k: number) => pedals && e.rpm < 100 && e.kmh > 5 && ((e.gradient >= 5 * k && x >= 0.9 * k) || x >= 1.4 * k);
    if (this.foot) {
      const carries = t - this.start;
      if (!pedals || carries > 25 || (carries > 8 && !hard(0.8))) {
        this.foot = false;
        this.rest = t;
      }
    } // nobody can stand for the whole climb
    else {
      this.waiting = hard(1) ? this.waiting + dt : 0;
      if (this.waiting > 2 && t - this.rest > 20) {
        this.foot = true;
        this.start = t;
        this.waiting = 0;
      }
    }
    const fast = (k: number) => e.kmh >= 36 * k || (e.kmh >= 28 * k && x >= 1.12 * k);
    if (this.aero) {
      if (t - this.fromAero > 6 && !fast(0.9)) {
        this.aero = false;
        this.fromAero = t;
      }
    } else if (fast(1) && t - this.fromAero > 6) {
      this.aero = true;
      this.fromAero = t;
    }
    return { foot: this.foot ? 1 : 0, aero: this.aero && !this.foot ? 1 : 0 };
  }
}
/** When to raise the fist: on topping out one of the route's climbs while pedaling, and on leaving the ghost behind. Once each. */
export class Achievements {
  private remains = 0;
  private before: number | null = null;
  private ahead: number | null = null;
  private finishedOnes = new Set<number>();
  constructor(private summits: readonly number[]) {}
  /** After a jump or on starting again there's nothing to celebrate. */
  release(): void {
    this.remains = 0;
    this.before = this.ahead = null;
  }
  /** `ghost`: meters the other one is ahead by, or null. Returns whether the fist is raised. */
  watch(m: number, kmh: number, ghost: number | null, dt: number): boolean {
    const jump = this.before === null || Math.abs(m - this.before) > 30;
    this.remains = Math.max(0, this.remains - dt);
    if (!jump && kmh > 6)
      for (const c of this.summits)
        if (this.before! < c && m >= c && !this.finishedOnes.has(c)) {
          this.finishedOnes.add(c);
          this.remains = 2.6;
        }
    if (jump) this.ahead = null;
    if (ghost === null) this.ahead = null;
    else if (ghost > 15) this.ahead = 1;
    else if (ghost < -4 && this.ahead === 1) {
      this.ahead = 0;
      if (kmh > 6) this.remains = 2.6;
    }
    this.before = m;
    return this.remains > 0;
  }
}
/** Lean in the bend, in radians. Positive, to the right. `spin`: radians per meter. */
export const tilt = (kmh: number, spin: number): number => Math.max(-0.32, Math.min(0.32, Math.atan(((kmh / 3.6) ** 2 * spin) / 9.81)));
