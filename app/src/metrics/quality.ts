/** `shadow`: shadow map points and meters it covers to each side. `ultra`: reflective glass, bounce light and the whole scenery before setting off. */
export type Level = { sharpness: number; trees: number; shadow: { points: number; side: number }; ultra: boolean };
const SHADE = { points: 2048, side: 42 };
/** Quality levels, best to worst: sharpness and how far out trees have volume. */
export const STAIRS: readonly Level[] = [
  { sharpness: 1.25, trees: 1 },
  { sharpness: 1, trees: 1 },
  { sharpness: 0.85, trees: 1 },
  { sharpness: 0.85, trees: 0.6 },
].map((q) => ({ ...q, shadow: SHADE, ultra: false }));
/** Only if chosen: automatic mode never picks it. If the iPad heats up or cannot keep up, it drops to the others. */
export const ULTRA: Level = { sharpness: 1.6, trees: 1, shadow: { points: 4096, side: 76 }, ultra: true };
export type Preference = 'auto' | 'ultra' | 'raised' | 'descends';
export const preference = (bounds: Pick<Storage, 'getItem'> = localStorage): Preference => {
  const q = bounds.getItem('quality');
  return q === 'ultra' || q === 'raised' || q === 'descends' ? q : 'auto';
};
const SLOW_LIMIT = 40,
  WINDOW = 90,
  FRACTION = 0.25,
  COOLDOWN = 5 * 60_000,
  GRACE = 6000;
/** Drops a level on heat, low battery or sustained slowness. If dropping for slowness does not help, it undoes it and does not insist. */
export class Quality {
  stair: number;
  private items: readonly Level[];
  private alone: boolean;
  private slowOnes: number[] = [];
  private before = -Infinity;
  private cold: number | null = null;
  private trial: { portion: number } | null = null;
  private useless = false;
  private dueToHeat = 0;
  constructor(
    mode: Preference,
    private clock: () => number = () => performance.now(),
  ) {
    this.items = mode === 'ultra' ? [ULTRA, ...STAIRS] : STAIRS;
    this.alone = mode === 'auto' || mode === 'ultra';
    this.stair = mode === 'descends' ? 2 : 0;
    this.before = clock();
  }
  get current() {
    return this.items[this.stair]!;
  }
  private put(n: number): boolean {
    n = Math.min(this.items.length - 1, Math.max(0, n));
    if (n === this.stair) return false;
    this.stair = n;
    this.before = this.clock();
    this.slowOnes = [];
    return true;
  }
  /** Every frame, with how long it took. Returns whether another level must be applied. */
  image(ms: number): boolean {
    if (!this.alone || ms > 250 || this.clock() - this.before < GRACE) return false; // loads, returns from the background and the change itself do not count
    this.slowOnes.push(ms > SLOW_LIMIT ? 1 : 0);
    if (this.slowOnes.length < WINDOW) return false;
    const portion = this.slowOnes.reduce((a, b) => a + b, 0) / WINDOW;
    this.slowOnes = [];
    if (this.trial) {
      const p = this.trial;
      this.trial = null;
      if (portion > p.portion * 0.8) {
        this.useless = true;
        return this.put(this.stair - 1);
      }
    }
    if (portion <= FRACTION || this.useless) return false;
    const yes = this.put(this.stair + 1);
    if (yes) this.trial = { portion };
    return yes;
  }
  /** Now and then, with the heat reported by iPadOS and the battery (0 to 1, or negative if unknown). */
  environment(thermal: string, battery: number): boolean {
    if (!this.alone) return false;
    const badly = thermal === 'serious' || thermal === 'critical' || (battery >= 0 && battery < 0.15),
      t = this.clock();
    if (badly) {
      this.cold = null;
      if (t - this.before < 60_000 && this.stair > 0) return false;
      this.trial = null;
      const yes = this.put(this.stair + 1);
      if (yes) this.dueToHeat++;
      return yes;
    }
    if (!this.dueToHeat || this.stair === 0) return false;
    /* what was lowered for slowness does not come back up on its own */ this.cold ??= t;
    if (t - this.cold < COOLDOWN) return false;
    this.cold = t;
    this.dueToHeat--;
    return this.put(this.stair - 1);
  }
}
