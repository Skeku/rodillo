/** The KICKR CORE infers cadence from the force pulses, and at low watts it sometimes overcounts: it once went from 81 to 121 in one second, at a dead steady 90 W, and stayed like that for up to 50 s.
 *  Nobody speeds up their legs like that without the watts rising. While it lasts the last good value is held, for a minute at most; then a gap. */
const SUSPICION = 105,
  JUMP = 12,
  RISE_FACTOR = 1.15,
  HOLDS_ON = 60_000,
  BRAKING = 60,
  /** Below this it isn't repeated: `Protection` would see a collapsed cadence that doesn't exist and would ease off the trainer. */ REPEATABLE = 66,
  JERK = 1.3;
export class Cadence {
  private good: number | null = null;
  private watts = 0;
  private start: number | null = null;
  watch(rpm: number, watts: number, now: number): number | undefined {
    if (!rpm) {
      this.start = null;
      this.watts = Infinity;
      if ((this.good ?? 0) < BRAKING) this.good = null;
      /* the braking one is no good for starting again */ return rpm;
    }
    const fake =
      rpm >= SUSPICION &&
      (this.good === null || rpm - this.good > JUMP) &&
      ((this.start !== null && !this.tape(watts)) || this.good === null || watts <= Math.max(30, this.watts) * RISE_FACTOR);
    if (!fake) {
      this.good = rpm;
      this.watts = watts;
      this.start = null;
      return rpm;
    }
    this.start ??= now;
    return this.good !== null && this.good >= REPEATABLE && now - this.start < HOLDS_ON ? this.good : undefined;
  }
  /** Already under suspicion, the watts have jumped: it was a sprint. */
  private tape(watts: number): boolean {
    return Number.isFinite(this.watts) && watts >= this.watts * JERK && watts >= this.watts + 60;
  }
}
