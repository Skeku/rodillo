export interface Store {
  save(name: string, text: string): Promise<void>;
  read(name: string): Promise<string>;
  names(): Promise<string[]>;
  share(name: string): Promise<void>;
}
export type Kind = 'trainer' | 'valley' | 'session';
export type Card = { name: string; kind: Kind; startPoint: string; minutes: number; closedShut: boolean; damaged: boolean };
const EVERY = 10_000;
/** `goesOn`: continue the file of an interrupted session, without overwriting its last good copy. */
export type LogOptions = { every?: number; prefix?: string; goesOn?: { base: string; startPoint: string; n: number; copy: 0 | 1 } };

/**
 * Saves the benchmark on the iPad every 10 s: if the app closes, what came before is kept.
 * Alternates two copies because the iPad does not write atomically: if it dies mid-write, the other one remains.
 */
export class Log {
  readonly base: string;
  startPoint: string;
  private copy = 0;
  private n = 0;
  private tail: Promise<void> = Promise.resolve();
  private t0: number;
  private last = -Infinity;
  /** The last copy written in full: that is the one exported. */
  name: string;
  constructor(
    private a: Store,
    private kind: Kind,
    private clock: () => number = () => performance.now(),
    now: () => Date = () => new Date(),
    private op: LogOptions = {},
  ) {
    this.startPoint = now().toISOString();
    this.t0 = clock();
    this.base = `${op.prefix ?? `trial-${kind}`}-${this.startPoint.slice(0, 19).replace(/:/g, '-')}`;
    if (op.goesOn) {
      this.startPoint = op.goesOn.startPoint;
      this.base = op.goesOn.base;
      this.n = op.goesOn.n;
      this.copy = 1 - op.goesOn.copy;
    }
    this.name = this.route();
  }
  private route(): string {
    return `${this.base}-${'ab'[this.copy]}.json`;
  }
  get touches(): boolean {
    return this.clock() - this.last >= (this.op.every ?? EVERY);
  }
  async tick(content: unknown): Promise<void> {
    if (!this.touches) return;
    await this.write(content, false);
  }
  async save(content: unknown): Promise<void> {
    await this.write(content, false);
  }
  async closeUp(content: unknown): Promise<void> {
    await this.write(content, true);
  }
  private write(content: unknown, closedShut: boolean): Promise<void> {
    this.last = this.clock();
    const minutes = Math.floor((this.clock() - this.t0) / 60_000);
    const text = JSON.stringify({ version: 1, kind: this.kind, startPoint: this.startPoint, minutes, closedShut, n: ++this.n, content });
    const turnNo = this.tail.then(async () => {
      const route = this.route();
      await this.a.save(route, text); // if it fails, do not switch copies: the good one is left alone
      this.name = route;
      this.copy = 1 - this.copy;
    });
    this.tail = turnNo.catch(() => {});
    return turnNo;
  }
}
export async function listItems(a: Store): Promise<Card[]> {
  const bests = new Map<string, Card & { n: number }>();
  for (const name of (await a.names()).filter((x) => x.startsWith('trial-'))) {
    const base = name.replace(/(-[ab])?\.json$/, '');
    const day = /^trial-(trainer|valley)-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)$/.exec(base);
    let f: Card & { n: number } = {
      name,
      kind: (day?.[1] as Kind) ?? 'valley',
      startPoint: day ? `${day[2]}T${day[3]}:${day[4]}:${day[5]}Z` : '',
      minutes: 0,
      closedShut: false,
      damaged: true,
      n: -1,
    };
    try {
      const { kind, startPoint, minutes, closedShut, n = 0 } = JSON.parse(await a.read(name));
      f = { name, kind, startPoint, minutes, closedShut, damaged: false, n };
    } catch {
      /* half written: the other copy will do and, if there is none, it is shown as corrupt */
    }
    if (f.n >= (bests.get(base)?.n ?? -1)) bests.set(base, f);
  }
  return [...bests.values()].map(({ n: _, ...f }) => f).sort((x, y) => y.startPoint.localeCompare(x.startPoint));
}
