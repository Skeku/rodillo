import { readResponse, type Reply } from './ftms';

type Pending = { command: number; ok: (r: Reply) => void; badly: (e: Error) => void };

/** The FTMS control point accepts one order at a time: here they are queued and each waits for its response. */
export class Channel {
  private tail: Promise<unknown> = Promise.resolve();
  private waiting: Pending | null = null;
  private lap = 0;
  constructor(
    private write: (b: Uint8Array) => Promise<void>,
    private deadline = 3000,
  ) {}

  transmit(command: Uint8Array, deadline = this.deadline): Promise<Reply> {
    const lap = this.lap;
    const turnNo = this.tail.then(() => {
      if (lap !== this.lap) throw new Error('disconnected');
      return this.single(command, deadline);
    });
    this.tail = turnNo.catch(() => {});
    return turnNo;
  }
  private single(command: Uint8Array, deadline: number): Promise<Reply> {
    return new Promise<Reply>((ok, badly) => {
      const clock = setTimeout(() => this.waiting?.badly(new Error('no response')), deadline);
      const finale = () => {
        clearTimeout(clock);
        this.waiting = null;
      };
      const mine: Pending = {
        command: command[0]!,
        ok: (r) => {
          finale();
          ok(r);
        },
        badly: (e) => {
          finale();
          badly(e);
        },
      };
      this.waiting = mine;
      this.write(command).catch((e: unknown) => {
        if (this.waiting === mine) mine.badly(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }
  arrival(d: DataView): void {
    const r = readResponse(d);
    if (r && this.waiting?.command === r.command) this.waiting.ok(r);
  }
  cutAt(): void {
    this.lap++;
    this.waiting?.badly(new Error('disconnected'));
  }
}
