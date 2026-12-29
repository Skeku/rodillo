import { t as text } from '../i18n';
import type { Command } from '../trainer/trainer';
import { stepAt, stepWatts, type Workout } from './workout';
import { trainerGradient, type Route, type Segment } from '../route/route';

export type Mode =
  | { kind: 'erg'; intensity: number }
  | { kind: 'fixed'; watts: number }
  | { kind: 'gradient'; scale: number }
  | { kind: 'workout'; intensity: number; /** Fraction of the slope in blocks with no target. */ scale: number; workout: Workout };
/** Kilos, minimum ERG watts, fixed % adjustment to match the trainer to the power meter, FTP and max heart rate. */
export type Settings = { weight: number; bike: number; minimum: number; adjustment: number; ftp: number; maxHeartRate: number };
export const CAP = { watts: 400, gradient: 16 } as const;
export const noWatts = (): string => text('workout.noWatts');
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const ofSegment = (w: number, intensity: number, a: Settings) =>
  clamp(Math.round(Math.max(a.minimum, (w * intensity) / 100) * (1 + a.adjustment / 100)), 0, CAP.watts);
/** Segments with the watts that get sent. Consecutive ones that end up equal, because of the minimum, are merged. */
export function sentSegments(r: Route, intensity: number, a: Settings): Segment[] {
  const out: Segment[] = [];
  for (const t of r.segments ?? []) {
    const watts = ofSegment(t.watts, intensity, a),
      u = out[out.length - 1];
    if (u && u.watts === watts) u.until = t.until;
    else out.push({ ...t, watts });
  }
  return out;
}
export function segmentAt(
  segments: readonly Segment[],
  m: number,
): { i: number; current: Segment; remaining: number; next: Segment | null } {
  let i = segments.findIndex((t) => m < t.until);
  if (i < 0) i = segments.length - 1;
  const current = segments[i]!;
  return { i, current, remaining: Math.max(0, current.until - m), next: segments[i + 1] ?? null };
}
/** `t`: workout seconds done; they only count in that mode. */
export function commandAt(r: Route, m: number, mode: Mode, a: Settings, t = 0): Command {
  if (mode.kind === 'workout') {
    if (!mode.workout.steps.length) throw new Error(text('workout.noBlocks'));
    const q = stepAt(mode.workout, t),
      v = q && stepWatts(q.step, q.goes / q.step.duration, mode.intensity, a);
    return v === null ? commandAt(r, m, { kind: 'gradient', scale: mode.scale }, a) : { kind: 'watts', value: v };
  }
  if (mode.kind === 'fixed') return { kind: 'watts', value: clamp(Math.round(mode.watts), 0, CAP.watts) };
  if (mode.kind === 'gradient')
    return { kind: 'gradient', value: clamp(Math.round((trainerGradient(r, m) * mode.scale) / 10) / 10, -CAP.gradient, CAP.gradient) };
  if (!r.segments?.length) throw new Error(noWatts());
  return { kind: 'watts', value: ofSegment(segmentAt(r.segments, m).current.watts, mode.intensity, a) };
}

/** If cadence collapses in ERG the trainer locks up: resistance is eased until it recovers and then brought back gradually. */
export class Protection {
  private lowPart: number | null = null;
  private high: number | null = null;
  private lap: number | null = null;
  private placedOne = false;
  get activeOne(): boolean {
    return this.placedOne;
  }
  release(): void {
    this.placedOne = false;
    this.lowPart = this.high = this.lap = null;
  }
  adjust(o: Command, rpm: number | null, now: number): Command {
    if (o.kind !== 'watts') {
      this.release();
      return o;
    }
    if (!this.placedOne) {
      this.lowPart = rpm && rpm < 50 ? (this.lowPart ?? now) : null;
      if (this.lowPart !== null && now - this.lowPart >= 3000) {
        this.release();
        this.placedOne = true;
      }
    } else if (this.lap === null) {
      this.high = rpm && rpm > 65 ? (this.high ?? now) : null;
      if (this.high !== null && now - this.high >= 3000) this.lap = now;
    } else if (rpm && rpm < 50) this.lap = this.high = null; // collapses again while coming back
    if (!this.placedOne) return o;
    const k = this.lap === null ? 0 : Math.min(1, (now - this.lap) / 10_000);
    if (k === 1) {
      this.release();
      return o;
    }
    const ground = Math.min(o.value, Math.max(50, o.value * 0.6));
    return { kind: 'watts', value: Math.round(ground + (o.value - ground) * k) };
  }
}

const zone = (v: number, cuts: readonly number[]) => 1 + cuts.filter((c) => v > c).length;
export const wattsZone = (w: number, ftp: number) => zone(w / ftp, [0.55, 0.75, 0.9, 1.05, 1.2, 1.5]) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const heartRateZone = (p: number, max: number) => zone(p / max, [0.6, 0.7, 0.8, 0.9]) as 1 | 2 | 3 | 4 | 5;

/** Heart rate expected for the target. The line comes from two real rides: about 0.3 bpm per watt. Heart rate lags, so the average of the last 3 minutes is used; `pavement` says whether there is that much yet. */
export function expectedHeartRate(
  samples: readonly { obj: number | null; w: number | null }[],
  ftp: number,
  max: number,
): { from: number; to: number; pavement: boolean } | null {
  const v = samples
    .slice(-180)
    .map((q) => q.obj ?? q.w)
    .filter((q): q is number => q !== null);
  if (!v.length) return null;
  const centre = max * Math.min(0.95, 0.584 + (0.367 * v.reduce((s, q) => s + q, 0)) / v.length / ftp),
    width = max * 0.05;
  return { from: Math.round(centre - width), to: Math.min(max, Math.round(centre + width)), pavement: v.length >= 180 };
}
/** How much power may vary without counting as off target: 15 W or 10 %, whichever is greater. */
export const wattsMargin = (target: number) => Math.max(15, target * 0.1);
/** Needle angle on the arc: 27 per margin, so the edges of the green and yellow match those of `tone`. */
export const needle = (v: number, target: number) => clamp(((v - target) / wattsMargin(target)) * 27, -80, 80);
/** Green within the margin, yellow up to `extra` outside it, red beyond. */
export const tone = (v: number, from: number, a: number, extra: number): 'okay' | 'middle' | 'badly' => {
  const d = Math.max(from - v, v - a);
  return d <= 0 ? 'okay' : d <= extra ? 'middle' : 'badly';
};
