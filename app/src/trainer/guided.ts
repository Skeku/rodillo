import { t } from '../i18n';
import { type Command, type Session } from './trainer';

export type Step = { id: string; title: string; text: string; seconds: number; command?: Command; mode?: 'cut' | 'manual' };
export type Result = {
  id: string;
  state: 'done' | 'failedStep' | 'skipped';
  passes: boolean;
  average?: number;
  stable?: number;
  cadence?: number;
  reason?: string;
};
export type Report = { complete: boolean; steps: Result[]; heartRate: { seconds: number; min: number; max: number } | null };

/** The texts are getters: they are resolved when shown, in the language of that moment. */
const watts = (v: number): Step => ({
  id: `w${v}`,
  title: `${v} W`,
  seconds: 120,
  command: { kind: 'watts', value: v },
  get text() {
    return t('trainer.wattsText');
  },
});
const slope = (v: number): Step => ({
  id: `p${v}`,
  get title() {
    return t('trainer.slopeTitle', { n: v });
  },
  seconds: 60,
  command: { kind: 'gradient', value: v },
  get text() {
    return t(v === 0 ? 'trainer.flatText' : 'trainer.slopeText');
  },
});

export const STEPS: readonly Step[] = [
  {
    id: 'warm',
    get title() {
      return t('trainer.warmTitle');
    },
    get text() {
      return t('trainer.warmText');
    },
    seconds: 60,
    command: { kind: 'watts', value: 100 },
  },
  watts(100),
  watts(150),
  watts(200),
  slope(0),
  slope(3),
  slope(6),
  {
    id: 'cut',
    get title() {
      return t('trainer.cutTitle');
    },
    mode: 'cut',
    seconds: 240,
    get text() {
      return t('trainer.cutText');
    },
  },
  {
    id: 'two-apps',
    get title() {
      return t('trainer.twoAppsTitle');
    },
    mode: 'manual',
    seconds: 0,
    get text() {
      return t('trainer.twoAppsText');
    },
  },
];

const margin = (w: number) => Math.max(8, w * 0.05);
const average = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Runs the trainer test on its own. `tick` goes once per second, after the session's. */
export class Guided {
  private i = 0;
  private started = false;
  private dropped = false;
  private pressed: 'skip' | 'done' | null = null;
  private samples: number[] = [];
  private withCadence = 0;
  private elapsed = 0;
  private results: Result[] = [];
  private heartRate: Report['heartRate'] = null;
  finished = false;
  /** True if the count is stopped because there's no pedaling. */
  still = false;

  constructor(private s: Session) {}
  get step(): Step {
    return STEPS[Math.min(this.i, STEPS.length - 1)]!;
  }
  get num(): number {
    return Math.min(this.i + 1, STEPS.length);
  }
  get leftover(): number {
    return Math.max(0, this.step.seconds - this.elapsed);
  }
  skip(): void {
    this.pressed = 'skip';
  }
  done(): void {
    this.pressed = 'done';
  }
  report(): Report {
    return { complete: this.finished, steps: [...this.results], heartRate: this.heartRate };
  }

  async tick(): Promise<void> {
    if (this.finished) return;
    this.noteHeartRate(this.s.heartRate);
    const p = this.step;
    if (this.pressed === 'skip') return this.next({ state: 'skipped', passes: false });
    if (this.pressed === 'done' && p.mode === 'manual') return this.next({ state: 'done', passes: true });
    this.pressed = null;
    if (!this.started) {
      this.started = true;
      if (p.command) await this.s.send(p.command);
    }
    if (p.command && this.s.noticeId === 'rejection')
      return this.next({ state: 'failedStep', passes: false, reason: t('trainer.rejection') });
    if (p.mode === 'manual') return;
    if (p.mode === 'cut') return this.watchCut(p);

    const { watts: w = 0, rpm } = this.s.data;
    this.still = this.s.state !== 'ready' || (w <= 20 && !rpm);
    if (this.still) return;
    this.elapsed++;
    this.samples.push(w);
    if (rpm) this.withCadence++;
    if (this.elapsed >= p.seconds) return this.next(this.measure(p));
  }
  private noteHeartRate(v: number | undefined): void {
    if (v === undefined) return;
    const p = this.heartRate ?? { seconds: 0, min: v, max: v };
    this.heartRate = { seconds: p.seconds + 1, min: Math.min(p.min, v), max: Math.max(p.max, v) };
  }
  private async watchCut(p: Step): Promise<void> {
    this.still = false;
    this.elapsed++;
    if (this.s.state === 'fallen') this.dropped = true;
    if (this.dropped && this.s.state === 'ready') return this.next({ state: 'done', passes: true });
    if (this.elapsed >= p.seconds)
      return this.next({ state: 'failedStep', passes: false, reason: t(this.dropped ? 'trainer.notBack' : 'trainer.cutUnnoticed') });
  }
  private measure(p: Step): Omit<Result, 'id'> {
    const m = average(this.samples.slice(-60));
    const r = { state: 'done' as const, average: Math.round(m), cadence: Math.round((100 * this.withCadence) / this.samples.length) };
    const c = this.s.confirmed;
    if (p.command && (c?.kind !== p.command.kind || c.value !== p.command.value))
      return { ...r, passes: false, reason: t('trainer.silence') };
    if (p.command?.kind !== 'watts') return { ...r, passes: true };
    const meta = p.command.value,
      near = Math.abs(m - meta) <= margin(meta);
    const stable = this.firstStable(meta);
    return {
      ...r,
      passes: near,
      ...(stable !== undefined && { stable }),
      ...(!near && { reason: t('trainer.averageReason', { w: Math.round(m) }) }),
    };
  }
  /** Second at which the 3 s average gets within the margin and holds for 5 s. */
  private firstStable(meta: number): number | undefined {
    const ok = this.samples.map((_, i) => i >= 2 && Math.abs(average(this.samples.slice(i - 2, i + 1)) - meta) <= margin(meta));
    const i = ok.findIndex((_, j) => j + 5 <= ok.length && ok.slice(j, j + 5).every(Boolean));
    return i < 0 ? undefined : i + 1;
  }
  private async next(r: Omit<Result, 'id'>): Promise<void> {
    this.results.push({ id: this.step.id, ...r });
    this.i++;
    this.started = false;
    this.dropped = false;
    this.pressed = null;
    this.still = false;
    this.samples = [];
    this.withCadence = 0;
    this.elapsed = 0;
    this.s.noticeId = null;
    if (this.i < STEPS.length) return;
    this.finished = true;
    await this.s.send({ kind: 'gradient', value: 0 });
  }
}
