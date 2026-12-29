import { num, t, tn, type Key } from '../i18n';
import { LIMIT, Meter, verdict, type Environment, type Limit } from './meter';
import { Log, type Store } from './log';

/** The heat levels iPadOS reports, coolest to hottest. */
const HEAT: readonly [level: string, name: Key][] = [
  ['nominal', 'metrics.heatNominal'],
  ['fair', 'metrics.heatFair'],
  ['serious', 'metrics.heatSerious'],
  ['critical', 'metrics.heatCritical'],
];

/** Performance benchmark of the valley. Counts drawn time, not clock time: off screen it does not advance. */
export class ValleyTest {
  result: { passes: boolean; reasons: string[] } | null = null;
  readonly log: Log;
  private meter = new Meter();
  private isActive = 0;
  private skip = false;
  private closing = false;
  private failures: string[] = [];
  /** Slow frames with the route meter where they happened, so you can go and look. */
  readonly slowOnes: { m: number; ms: number; minute: number }[] = [];
  constructor(
    store: Store,
    private environment: () => Promise<Environment>,
    clock?: () => number,
    readonly limit: Limit = LIMIT,
    private extra: () => { data: unknown; failures: string[] } = () => ({ data: undefined, failures: [] }),
  ) {
    this.log = new Log(store, 'valley', clock);
  }
  get minutes(): number {
    return this.isActive / 60_000;
  }
  get finished(): boolean {
    return this.result !== null;
  }
  get last() {
    return this.meter.blocks.at(-1);
  }

  /** One line to read when you get back, without exporting anything. */
  summary(): string {
    const b = this.meter.blocks;
    if (!b.length) return '';
    const worst = Math.max(...b.map((x) => HEAT.findIndex(([level]) => level === x.thermal))),
      bat = b.map((x) => x.battery).filter((x) => x >= 0),
      pct = (x: number) => Math.round(x * 100);
    const n = b.reduce((s, x) => s + x.n, 0),
      dropped = b.reduce((s, x) => s + x.dropped, 0);
    return (
      [
        tn('metrics.minutes', b.length),
        bat.length ? t('metrics.battery', { from: pct(bat[0]!), to: pct(bat.at(-1)!) }) : t('metrics.batteryNoData'),
        t('metrics.heat', { level: t(HEAT[worst]?.[1] ?? 'metrics.noData') }),
        t('metrics.lostFrames', { pct: num(n ? (100 * dropped) / n : 0, 1) }),
        t('metrics.slowest', { ms: num(Math.max(...b.map((x) => x.p95)), 1) }),
      ].join('. ') + '.'
    );
  }
  videoFrame(ms: number, m = 0): void {
    if (this.finished) return;
    this.meter.videoFrame(ms);
    if (this.skip) {
      this.skip = false;
      return;
    }
    if (ms > this.limit.lost && this.slowOnes.length < 2000)
      this.slowOnes.push({ m: Math.round(m), ms: Math.round(ms), minute: this.meter.blocks.length + 1 });
    this.isActive += ms;
  }
  gap(reason: string): void {
    this.skip = true;
    this.meter.gap(reason);
  }

  /** Something that invalidates the benchmark even if the timings look good. */
  failNow(reason: string): void {
    if (!this.failures.includes(reason)) this.failures.push(reason);
  }

  /** Once a second. */
  async tick(): Promise<void> {
    if (this.finished || this.closing) return;
    this.closing = true;
    try {
      if (this.meter.blocks.length < this.limit.minutes && this.minutes >= this.meter.blocks.length + 1 - 1e-6)
        this.meter.closeMinute(await this.environment());
      if (this.meter.blocks.length >= this.limit.minutes) return await this.closeUp();
      await this.log.tick(this.content());
    } finally {
      this.closing = false;
    }
  }
  async end(): Promise<void> {
    if (!this.finished) await this.closeUp();
  }
  private async closeUp(): Promise<void> {
    const v = verdict(this.meter.blocks, this.meter.blocks.length, this.limit),
      reasons = [...this.failures, ...this.extra().failures, ...v.reasons];
    const result = { passes: !reasons.length, reasons };
    // It only counts as finished once written: if that fails, the next tick retries.
    await this.log.closeUp(this.content(result));
    this.result = result;
  }
  private content(result = this.result) {
    return {
      blocks: this.meter.blocks,
      gaps: this.meter.gaps,
      failures: this.failures,
      slowOnes: this.slowOnes,
      extra: this.extra().data,
      result,
    };
  }
}
