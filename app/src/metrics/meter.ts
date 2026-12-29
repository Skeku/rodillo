import { num, t } from '../i18n';

export type Environment = { thermal: string; battery: number; scale: number };
export type Block = Environment & { minute: number; n: number; p50: number; p95: number; dropped: number };

export type Limit = { minutes: number; lastOnes: number; p95: number; lost: number; dropped: number };
export const LIMIT: Limit = { minutes: 90, lastOnes: 10, p95: 36, lost: 45, dropped: 0.01 };
/** Ride the route at 100 km/h for 20 minutes: loads scenery four times faster than pedaling. */
export const LOAD_LIMIT: Limit = { ...LIMIT, minutes: 20 };

/** Frame times, summarized per minute. */
export class Meter {
  readonly blocks: Block[] = [];
  readonly gaps: { minute: number; reason: string }[] = [];
  private ms: number[] = [];
  private skip = false;
  videoFrame(ms: number): void {
    if (this.skip) {
      this.skip = false;
      return;
    }
    this.ms.push(ms);
  }
  /** The next interval is not a slow frame: the app was off screen. */
  gap(reason: string): void {
    this.skip = true;
    this.gaps.push({ minute: this.blocks.length + 1, reason });
  }
  closeMinute(e: Environment): Block {
    const v = this.ms.sort((a, b) => a - b),
      q = (f: number) => (v.length ? Math.round(v[Math.min(v.length - 1, Math.floor(v.length * f))]! * 10) / 10 : 0);
    const b = {
      minute: this.blocks.length + 1,
      n: v.length,
      p50: q(0.5),
      p95: q(0.95),
      dropped: v.filter((x) => x > LIMIT.lost).length,
      ...e,
    };
    this.blocks.push(b);
    this.ms = [];
    return b;
  }
}

export function verdict(b: Block[], minutes: number, l: Limit = LIMIT): { passes: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (minutes < l.minutes) reasons.push(t('metrics.short', { n: l.minutes }));
  const finale = b.slice(-l.lastOnes);
  for (const x of finale) if (x.p95 > l.p95) reasons.push(t('metrics.slowMinute', { n: x.minute, ms: num(x.p95, 1) }));
  const n = finale.reduce((s, x) => s + x.n, 0),
    dropped = finale.reduce((s, x) => s + x.dropped, 0);
  if (n && dropped / n >= l.dropped) reasons.push(t('metrics.dropped', { pct: num((100 * dropped) / n, 1) }));
  return { passes: !reasons.length, reasons };
}
