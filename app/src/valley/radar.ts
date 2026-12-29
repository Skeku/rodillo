import type { Vehicle } from '../world/traffic';

/** Like the radar of a rear light: warns of who is coming up from behind. Math and sound, no graphics. */
const BEEP_RANGE = 80,
  /** Seconds between beeps: a line of cars is a single alert. */ HUSH = 3;
export class Radar {
  private seenOnes = new Set<number>();
  private does = Infinity;
  /** Returns whether it's time to beep. Those arriving while you're stopped are taken as seen. */
  watch(vehicles: readonly Vehicle[], m: number, kmh: number, dt: number): boolean {
    this.does += dt;
    let isNew = false;
    for (const q of vehicles) {
      const d = m - q.s;
      if (q.dir < 0 || d <= 3 || d > BEEP_RANGE || q.v < kmh / 3.6 + 0.8 || this.seenOnes.has(q.id)) continue;
      this.seenOnes.add(q.id);
      isNew = true;
    }
    if (!isNew) return false;
    const beeps = kmh >= 3 && this.does >= HUSH;
    this.does = 0;
    return beeps;
  }
}
type Box = Pick<Storage, 'getItem' | 'setItem'>;
export const withRadar = (bounds: Pick<Box, 'getItem'> = localStorage): boolean => bounds.getItem('radar') !== 'false';
export const saveRadar = (yes: boolean, bounds: Pick<Box, 'setItem'> = localStorage): void => bounds.setItem('radar', String(yes));

/** Two equal, high-pitched knocks: the segment change is two rising notes, and they can't be confused. */
export function radarBeep(hz: number): Float32Array {
  const DURATION = 0.075,
    EVERY = 0.13,
    d = new Float32Array(Math.ceil((EVERY + DURATION) * hz) + 1);
  for (const t0 of [0, EVERY])
    for (let i = 0, n = Math.floor(DURATION * hz); i < n; i++) {
      const t = i / hz,
        edge = Math.min(1, t / 0.004, (DURATION - t) / 0.02);
      d[Math.floor(t0 * hz) + i] = 0.15 * edge * (Math.sin(2 * Math.PI * 1760 * t) + 0.25 * Math.sin(2 * Math.PI * 3520 * t));
    }
  return d;
}

/** The car that arrives and finds you stopped on the road: sometimes it honks. */
export class Horn {
  private seenOnes = new Set<number>();
  private stopped = 0;
  private does = Infinity;
  constructor(private rng: () => number = Math.random) {}
  watch(vehicles: readonly Vehicle[], m: number, kmh: number, dt: number): boolean {
    this.does += dt;
    this.stopped = kmh < 1 ? this.stopped + dt : 0;
    if (this.stopped < 4) return false;
    for (const q of vehicles) {
      const d = m - q.s;
      if (q.kind !== 'car' || q.dir < 0 || d < 6 || d > 30 || this.seenOnes.has(q.id)) continue;
      this.seenOnes.add(q.id);
      if (this.does > 25 && this.rng() < 0.5) {
        this.does = 0;
        return true;
      }
    }
    return false;
  }
}
