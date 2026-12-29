import { pointAt, type Route } from '../route/route';
import { corner, SIDE } from './build';

export const LOAD_IN = 1500,
  RELEASE = 1750,
  ALREADY = 400,
  GAPS = 8;
const CORNERS = new Map<string, [number, number]>(),
  nook = (k: string) => {
    let e = CORNERS.get(k);
    if (!e) CORNERS.set(k, (e = corner(k)));
    return e;
  };
const far = (keyName: string, x: number, z: number) => {
  const [a, b] = nook(keyName),
    u = Math.max(a - x, 0, x - a - SIDE),
    v = Math.max(b - z, 0, z - b - SIDE);
  return Math.hypot(u, v);
};

/** Which chunks are needed at meter `m`. First what will be seen soonest: what is near and what lies ahead. */
export function plan(route: Route, m: number, loaded: ReadonlySet<string>): { load: string[]; release: string[] } {
  const p = pointAt(route, m),
    ahead = [200, 500, 900].map((d) => pointAt(route, m + d));
  const load = route.chunks
    .filter((k) => !loaded.has(k) && far(k, p.x, p.z) < LOAD_IN)
    .map((k) => ({ k, d: Math.min(far(k, p.x, p.z), ...ahead.map((q, i) => far(k, q.x, q.z) + (i + 1) * 60)) }));
  return {
    load: load.sort((a, b) => a.d - b.d || (a.k < b.k ? -1 : 1)).map((x) => x.k),
    release: [...loaded].filter((k) => far(k, p.x, p.z) > RELEASE),
  };
}

export interface Destination<T> {
  put(keyName: string, t: T): void;
  remove(keyName: string): void;
}
type State = 'requesting' | 'placed' | 'broken';

/** Keeps track of chunks: requests a few at a time, retries once and releases what is left behind. */
export class Loader<T> {
  private state = new Map<string, State>();
  private failures = new Map<string, number>();
  private counted = new Set<string>();
  /** Chunks that were missing when the bike was already within 400 m of them. */
  lateCount = 0;
  charges = 0;
  alive = true;
  private waiters: { m: number; ok: () => void }[] = [];
  constructor(
    private route: Route,
    private ask: (keyName: string) => Promise<T>,
    private destination: Destination<T>,
    private atOnce = 3,
  ) {}

  get pending(): number {
    return [...this.state.values()].filter((e) => e === 'requesting').length;
  }
  private remainingCount(m: number, radius: number): string[] {
    const p = pointAt(this.route, m);
    return this.route.chunks.filter((k) => far(k, p.x, p.z) < radius && (this.state.get(k) ?? 'requesting') === 'requesting');
  }
  ready(m: number): boolean {
    return !this.remainingCount(m, ALREADY).length;
  }

  refresh(m: number, countUp = true): void {
    if (!this.alive) return;
    const { load, release } = plan(this.route, m, new Set(this.state.keys()));
    for (const k of release) {
      if (this.state.get(k) === 'placed') this.destination.remove(k);
      this.state.delete(k);
      this.failures.delete(k);
      this.counted.delete(k);
    }
    if (countUp)
      for (const k of this.remainingCount(m, ALREADY))
        if (!this.counted.has(k)) {
          this.counted.add(k);
          this.lateCount++;
        }
    for (const k of load) {
      if (this.pending >= this.atOnce) break;
      this.fetchIt(k);
    }
    this.waiters = this.waiters.filter((e) => {
      if (this.remainingCount(e.m, ALREADY).length) return true;
      e.ok();
      return false;
    });
  }
  private fetchIt(k: string): void {
    this.state.set(k, 'requesting');
    this.charges++;
    this.ask(k)
      .then(
        (t) => {
          if (!this.alive || this.state.get(k) !== 'requesting') return; // already behind us
          this.state.set(k, 'placed');
          this.destination.put(k, t);
        },
        () => {
          if (!this.alive || this.state.get(k) !== 'requesting') return;
          const n = (this.failures.get(k) ?? 0) + 1;
          this.failures.set(k, n);
          if (n > 1) this.state.set(k, 'broken');
          else this.state.delete(k); // broken: the backdrop stays and the ride goes on
        },
      )
      .finally(() => {
        if (this.alive && this.last !== null) this.refresh(this.last, false);
      });
  }
  private last: number | null = null;
  /** Moves loading to another point. Finishes when what is nearby is in place. */
  goTo(m: number): Promise<void> {
    this.last = this.lookedAt = m;
    return new Promise((ok) => {
      this.waiters.push({ m, ok });
      this.refresh(m, false);
    });
  }
  /** Every frame, but chunks are 500 m long: checking every 5 is enough. Whatever has just loaded requests the next one by itself. */
  advanceBy(m: number): void {
    this.last = m;
    if (Math.abs(m - this.lookedAt) < 5) return;
    this.lookedAt = m;
    this.refresh(m);
  }
  private lookedAt = Infinity;
  closeUp(): void {
    this.alive = false;
    for (const [k, e] of this.state) if (e === 'placed') this.destination.remove(k);
    this.state.clear();
    this.waiters.forEach((e) => e.ok());
    this.waiters = [];
  }
}
