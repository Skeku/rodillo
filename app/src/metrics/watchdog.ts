import { t, tn } from '../i18n';

/** Measure whole sessions: turned on in Settings. */
export const measuring = (bounds: Pick<Storage, 'getItem'> = localStorage): boolean => bounds.getItem('measure') === 'true';

export type Second = {
  rolling: boolean;
  trainer: string;
  strip: string;
  ppm: number | null;
  w: number | null;
  /** Watts the trainer is set to, only once it is no longer ramping. */ obj: number | null;
  minute: number;
};
const FIXED = 120;
/** What a real session has and the 20-minute spin does not: trainer, strap, heart rate and whether what is asked is met. No screen. */
export class Watchdog {
  readonly dropouts: {
    what: 'trainer' | 'strip';
    minute: number;
    /** Seconds until it came back; null if it did not. */ returns: number | null;
  }[] = [];
  readonly quality: { minute: number; sharpness: number }[] = [];
  private before = { trainer: '', strip: '' };
  private same = 0;
  private last: number | null = null;
  private w = 0;
  private obj = 0;
  private n = 0;
  /** Consecutive seconds with the same heart rate: a strap that is stuck. */ fixedHeartRate = 0;

  watch(s: Second): void {
    for (const [what, badly, okay] of [
      ['trainer', 'fallen', 'ready'],
      ['strip', 'dropout', 'items'],
    ] as const) {
      const isOpen = this.dropouts.findLast((c) => c.what === what && c.returns === null);
      if (s[what] === badly && this.before[what] === okay) {
        this.dropouts.push({ what, minute: s.minute, returns: null });
        this.waiting[what] = 1;
      } else if (isOpen && s[what] === okay) isOpen.returns = this.waiting[what];
      else if (isOpen) this.waiting[what]++;
      this.before[what] = s[what];
    }
    if (!s.rolling) {
      this.same = 0;
      this.last = null;
      return;
    }
    this.same = s.ppm !== null && s.ppm === this.last ? this.same + 1 : s.ppm === null ? 0 : 1;
    this.last = s.ppm;
    this.fixedHeartRate = Math.max(this.fixedHeartRate, this.same);
    if (s.obj !== null && s.w !== null) {
      this.w += s.w;
      this.obj += s.obj;
      this.n++;
    }
  }
  private waiting = { trainer: 0, strip: 0 };
  descend(minute: number, sharpness: number): void {
    this.quality.push({ minute, sharpness });
  }
  /** Average pedaled and requested, outside ramps. */
  get detour(): { seconds: number; watts: number; target: number } | null {
    return this.n
      ? { seconds: this.n, watts: Math.round((this.w / this.n) * 10) / 10, target: Math.round((this.obj / this.n) * 10) / 10 }
      : null;
  }
  /** `lateCount`: scenery chunks that did not arrive in time. */
  report(lateCount: number, charges: number): { data: unknown; failures: string[] } {
    const d = this.detour,
      failures: string[] = [];
    if (lateCount) failures.push(tn('metrics.late', lateCount));
    if (this.dropouts.some((c) => c.what === 'trainer' && c.returns === null)) failures.push(t('metrics.trainerLost'));
    if (this.quality.length) failures.push(t('metrics.qualityDropped', { n: this.quality[0]!.minute }));
    if (d && d.seconds >= 300 && Math.abs(d.watts - d.target) > Math.max(8, d.target * 0.05))
      failures.push(t('metrics.detour', { w: Math.round(d.watts), target: Math.round(d.target) }));
    return {
      data: {
        lateCount,
        charges,
        dropouts: this.dropouts,
        quality: this.quality,
        fixedHeartRate: this.fixedHeartRate,
        heartRateStuck: this.fixedHeartRate >= FIXED,
        detour: d,
      },
      failures,
    };
  }
}
