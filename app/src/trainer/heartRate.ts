import { t } from '../i18n';

export const UUID_HEART_RATE = { service: 0x180d, measurement: 0x2a37 };
const VALIDITY = 5000;
const RETRY = 5000;

/** Reads 0x2A37. Null if there's no skin contact, the value is 0 or the frame is incomplete. */
export function readHeartRate(d: DataView): number | null {
  if (d.byteLength < 2) return null;
  const marks = d.getUint8(0);
  const contactLost = (marks & 0b110) === 0b100;
  const width = marks & 1 ? 2 : 1;
  if (contactLost || d.byteLength < 1 + width) return null;
  return (width === 2 ? d.getUint16(1, true) : d.getUint8(1)) || null;
}

export interface HeartRateMonitor {
  connect(): Promise<void>;
  onReceive(f: (ppm: number | null) => void): void;
  onDrop(f: () => void): void;
  disconnect(): Promise<void>;
}

/** Heart rate strap: optional. It drops and comes back without affecting the trainer. */
export class Strip {
  state: 'without' | 'searching' | 'items' | 'dropout' | 'error' = 'without';
  notice = '';
  private value: number | null = null;
  private seen = -Infinity;
  private tryCount = 0;
  private busy = false;
  constructor(
    private p: HeartRateMonitor,
    private clock: () => number = () => performance.now(),
  ) {
    p.onReceive((v) => {
      this.value = v;
      this.seen = this.clock();
    });
    p.onDrop(() => {
      if (this.state === 'items') {
        this.state = 'dropout';
        this.tryCount = this.clock();
        this.value = null;
      }
    });
  }
  get ppm(): number | undefined {
    return this.value !== null && this.clock() - this.seen <= VALIDITY ? this.value : undefined;
  }

  async connect(): Promise<void> {
    this.state = 'searching';
    this.notice = '';
    try {
      await this.p.connect();
      this.state = 'items';
    } catch {
      this.state = 'error';
      this.notice = t('trainer.strapAbsent');
    }
  }
  async tick(): Promise<void> {
    if (this.state !== 'dropout' || this.busy || this.clock() - this.tryCount < RETRY) return;
    this.busy = true;
    this.tryCount = this.clock();
    try {
      await this.p.connect();
      this.state = 'items';
    } catch {
      /* still down: another attempt in 5 s */
    } finally {
      this.busy = false;
    }
  }
  async closeUp(): Promise<void> {
    this.state = 'without';
    await this.p.disconnect().catch(() => {});
  }
}

export class SimulatedHeartRate implements HeartRateMonitor {
  absent = false;
  tries = 0;
  private receive: (v: number | null) => void = () => {};
  private dropout: () => void = () => {};
  private heartRate: ReturnType<typeof setInterval> | undefined;
  constructor(private automatic = false) {}
  async connect(): Promise<void> {
    this.tries++;
    if (this.absent) throw new Error('absent');
    if (this.automatic) {
      clearInterval(this.heartRate);
      this.heartRate = setInterval(() => this.emit(138 + Math.round(6 * Math.sin(Date.now() / 9000))), 1000);
    }
  }
  emit(v: number | null): void {
    this.receive(v);
  }
  fall(): void {
    this.dropout();
  }
  onReceive(f: (v: number | null) => void): void {
    this.receive = f;
  }
  onDrop(f: () => void): void {
    this.dropout = f;
  }
  async disconnect(): Promise<void> {
    clearInterval(this.heartRate);
  }
}
