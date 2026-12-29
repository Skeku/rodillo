import { t } from '../i18n';
import { named, type Workout } from './workout';
import { readZwo } from './zwo';

type Box = {
  save(n: string, t: string): Promise<void>;
  read(n: string): Promise<string>;
  names(): Promise<string[]>;
  erase(n: string): Promise<void>;
};
const FILE = 'workouts.json',
  COPY = 'workouts-copy.json';
const valid = (e: unknown): e is Workout => {
  const q = e as Workout;
  return (
    !!q &&
    typeof q.id === 'string' &&
    typeof q.name === 'string' &&
    Array.isArray(q.steps) &&
    q.steps.length > 0 &&
    q.steps.every((p) => p.duration > 0 && (p.from === null) === (p.to === null))
  );
};
/** Own and imported workouts, newest first. Kept in two copies: the iPad does not write atomically. */
export class Workouts {
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private c: Box) {}
  async listItems(): Promise<Workout[]> {
    return (await this.stored()).map(named);
  }
  /** As they are on disk: names that follow the language are not written back. */
  private async stored(): Promise<Workout[]> {
    const exists = await this.c.names();
    if (!exists.includes(FILE) && !exists.includes(COPY)) return [];
    for (const f of [FILE, COPY])
      if (exists.includes(f))
        try {
          const v = JSON.parse(await this.c.read(f)) as unknown[];
          if (Array.isArray(v)) return v.filter(valid);
        } catch {
          /* half written: the other one will do */
        }
    throw new Error(t('workout.listUnreadable'));
  }
  /** One at a time: two concurrent changes do not clobber each other. */
  private change(f: (v: Workout[]) => Workout[]): Promise<void> {
    const q = this.tail.then(async () => {
      const text = JSON.stringify(f(await this.stored()));
      await this.c.save(FILE, text);
      await this.c.save(COPY, text);
    });
    this.tail = q.catch(() => {});
    return q;
  }
  save(e: Workout): Promise<void> {
    return this.change((v) => [e, ...v.filter((q) => q.id !== e.id)]);
  }
  erase(id: string): Promise<void> {
    return this.change((v) => v.filter((q) => q.id !== id));
  }
  async importFile(text: string, fileName: string): Promise<Workout> {
    const e = readZwo(text, fileName);
    await this.save(e);
    return named(e);
  }
  /** `.zwo` files left in the app folder are imported automatically and removed. Any that cannot be parsed stays put. Returns what failed. */
  pickUp(): Promise<string[]> {
    return (this.pickingUp ??= this.fetchIt().finally(() => {
      this.pickingUp = null;
    }));
  }
  private pickingUp: Promise<string[]> | null = null;
  private async fetchIt(): Promise<string[]> {
    const badly: string[] = [];
    for (const f of (await this.c.names()).filter((n) => /\.zwo$/i.test(n)))
      try {
        await this.importFile(await this.c.read(f), f);
        await this.c.erase(f);
      } catch (e) {
        badly.push(`${f}: ${e instanceof Error ? e.message : t('workout.fileUnreadable')}`);
      }
    return badly;
  }
}
