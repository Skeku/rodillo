import type { Strip } from './heartRate';
import type { Session } from './trainer';

export type Readings = { watts: number | null; rpm: number | null; ppm: number | null; sample: boolean };

/** Trainer and strap, shared by all screens: moving from one to another keeps them connected. */
export class Sensors {
  session: Session | null = null;
  strip: Strip | null = null;
  simulatedOnes = false;
  constructor(private clock: () => number = () => performance.now()) {}

  get connected(): boolean {
    return this.session?.state === 'ready' || this.session?.state === 'fallen';
  }

  /** Once per second, from whichever screen is open. */
  async tick(): Promise<void> {
    this.last = this.clock();
    await this.beat();
  }
  private async beat(): Promise<void> {
    void this.strip?.tick(); // without awaiting: the strap never holds up the trainer
    if (this.session) this.session.heartRate = this.strip?.ppm;
    if (this.connected) await this.session!.tick();
  }
  /** Ticks on behalf of the screens that don't (menu, summary, settings): if the last order was lost on leaving, the trainer would be left with the watts applied. */
  async fallbackPoll(): Promise<void> {
    if (this.clock() - this.last >= 1500) await this.beat();
  }
  private last = -Infinity;
  /** Without trainer or strap it gives sample data, marked as such. As soon as there's a real one, only real data counts. */
  readings(): Readings {
    const strip = this.strip && this.strip.state !== 'without' && this.strip.state !== 'error';
    if (this.connected || strip) {
      const { watts = null, rpm = null, ppm = null } = this.session?.data ?? {};
      return { watts, rpm: rpm === null ? null : Math.round(rpm), ppm: this.strip?.ppm ?? ppm, sample: this.simulatedOnes };
    }
    const t = this.clock() / 1000;
    return {
      watts: Math.round(158 + 9 * Math.sin(t / 7) + 6 * Math.sin(t / 2.3)),
      rpm: Math.round(85 + 2 * Math.sin(t / 5)),
      ppm: Math.round(146 + 4 * Math.sin(t / 31)),
      sample: true,
    };
  }
}
export const sensors = new Sensors();
