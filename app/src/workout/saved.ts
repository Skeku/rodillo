import { t } from '../i18n';
import type { Rival } from './ghost';
import { Log, type Store } from '../metrics/log';
import type { Foreign, Session } from '../trainer/trainer';
import type { Route } from '../route/route';
import type { Settings, Mode } from './target';
import { named } from './workout';
import { Journey, type PhaseState, type Sample, type Stop, type Jump } from './journey';

export type SavedSession = {
  version: 1;
  id: string;
  route: string;
  name: string;
  startPoint: string;
  mode: Mode;
  settings: Settings;
  m: number;
  seconds: number;
  done: number;
  climbed: number;
  samples: Sample[];
  jumpList: Jump[];
  stops?: Stop[];
  phases?: PhaseState;
  /** Commands from another device, with seconds since the session was opened. */ foreignCommands?: Foreign[];
  /** The other mode used, if you switched to free riding or back. */ other?: Mode | null;
  /** Workout seconds done. */ tWorkout?: number;
  written?: string;
  /** With a simulated trainer: not usable as a rival and not exported. */ simulatedOne?: boolean;
  rival?: { which: Rival; offset: number } | null;
  closedShut: boolean;
};
/** The mode most of it was done in: with a watt target or without. */
export function mainMode(g: Pick<SavedSession, 'mode' | 'other' | 'samples'>): Mode {
  if (!g.other || (g.other.kind === 'gradient') === (g.mode.kind === 'gradient')) return g.mode;
  const guided = g.samples.filter((q) => q.obj !== null).length * 2 >= g.samples.length;
  return (g.mode.kind !== 'gradient') === guided ? g.mode : g.other;
}
export const noRoom = (): string => t('workout.noRoom');
const PREFIX = 'session',
  FIELDS = ['t', 'm', 'done', 'w', 'obj', 'rpm', 'ppm', 'kmh'] as const;
type Parsed = SavedSession & { n: number; copy: 0 | 1 };

/** Saves the whole session every 5 s to two alternating copies. If the iPad refuses to write, it warns and keeps trying. */
export class SavedState {
  notice = '';
  private r: Log;
  simulatedOne = false;
  rival: () => SavedSession['rival'] = () => null;
  private dated = false;
  private now: () => Date;
  constructor(
    a: Store,
    private route: { id: string; name: string },
    private settings: Settings,
    clock?: () => number,
    now?: () => Date,
    preview?: SavedSession,
  ) {
    const p = preview as Parsed | undefined;
    this.dated = !!p;
    this.simulatedOne = !!p?.simulatedOne;
    this.now = now ?? (() => new Date());
    this.r = new Log(a, 'session', clock, now, {
      every: 5000,
      prefix: PREFIX,
      ...(p ? { goesOn: { base: p.id, startPoint: p.startPoint, n: p.n, copy: p.copy } } : {}),
    });
  }
  get id(): string {
    return this.r.base;
  }
  /** Samples go in rows without names: 90 minutes fit in under 400 KB. */
  private content(x: Journey) {
    this.stampDate(x);
    return {
      written: this.now().toISOString(),
      simulatedOne: this.simulatedOne,
      rival: this.rival(),
      route: this.route.id,
      name: this.route.name,
      mode: x.mode,
      settings: this.settings,
      m: x.m,
      seconds: x.seconds,
      done: x.done,
      climbed: x.climbed,
      jumpList: x.jumpList,
      stops: x.stops,
      phases: x.phases,
      foreignCommands: x.foreignCommands,
      other: x.other,
      tWorkout: x.tWorkout,
      samples: x.samples.map((f) => FIELDS.map((c) => f[c])),
    };
  }
  /** Starts with the first pedal stroke, not when the screen opens. */
  private stampDate(x: Journey): void {
    if (this.dated || !x.samples.length) return;
    this.dated = true;
    this.r.startPoint = new Date(this.now().getTime() - x.seconds * 1000).toISOString();
  }
  /** The session as it stands now, for the summary. */
  photo(x: Journey): SavedSession {
    this.stampDate(x);
    return {
      simulatedOne: this.simulatedOne,
      version: 1,
      id: this.r.base,
      route: this.route.id,
      name: this.route.name,
      startPoint: this.r.startPoint,
      mode: x.mode,
      settings: this.settings,
      m: x.m,
      seconds: x.seconds,
      done: x.done,
      climbed: x.climbed,
      samples: x.samples,
      jumpList: x.jumpList,
      stops: x.stops,
      phases: x.phases,
      other: x.other,
      tWorkout: x.tWorkout,
      closedShut: x.state === 'ended',
    };
  }
  private async tryOut(f: Promise<void>): Promise<void> {
    try {
      await f;
      this.notice = '';
    } catch {
      this.notice = noRoom();
    }
  }
  tick(x: Journey): Promise<void> {
    return this.r.touches ? this.tryOut(this.r.tick(this.content(x))) : Promise.resolve();
  }
  save(x: Journey): Promise<void> {
    return this.tryOut(this.r.save(this.content(x)));
  }
  closeUp(x: Journey): Promise<void> {
    return this.tryOut(this.r.closeUp(this.content(x)));
  }
}

/** What the start of the file says, without opening it all: at 90 minutes it weighs almost half a megabyte. Null if it cannot be parsed. */
function header(t: string): { closedShut: boolean; n: number; route: string } | null {
  const q = /^\{"version":1,"kind":"[^"]*","startPoint":"[^"]*","minutes":[^,]*,"closedShut":(true|false),"n":(\d+),"content":\{/.exec(t),
    r = /"route":"([^"\\]*)"/.exec(t.slice(0, 2000));
  return q && r ? { closedShut: q[1] === 'true', n: Number(q[2]), route: r[1]! } : null;
}
/** A workout saved inside a session shows its name in today's language. */
const renamed = <M extends Mode | null | undefined>(m: M): M => (m?.kind === 'workout' ? { ...m, workout: named(m.workout) } : m);
function open(t: string, id: string, copy: 0 | 1): Parsed | null {
  try {
    const { startPoint, closedShut, n, content: c } = JSON.parse(t);
    return {
      ...c,
      mode: renamed(c.mode as Mode),
      ...(c.other ? { other: renamed(c.other as Mode) } : {}),
      version: 1,
      id,
      startPoint,
      closedShut,
      n,
      copy,
      samples: (c.samples as (number | null)[][]).map((f) => Object.fromEntries(FIELDS.map((k, i) => [k, f[i]])) as Sample),
    };
  } catch {
    return null; /* half written: the other copy will do */
  }
}
/** Sessions on the iPad, newest first. For each, its newest readable copy; those not requested are not opened. */
export async function sessions(a: Store, route?: string, openOnly = false): Promise<SavedSession[]> {
  const ids = new Set<string>(),
    exists = new Set(await a.names()),
    out: Parsed[] = [];
  for (const k of exists) {
    const q = /^(session-.+)-[ab]\.json$/.exec(k);
    if (q) ids.add(q[1]!);
  }
  for (const id of ids) {
    const copies: { t: string; copy: 0 | 1; c: ReturnType<typeof header> }[] = [];
    for (const [i, l] of ['a', 'b'].entries())
      if (exists.has(`${id}-${l}.json`)) {
        const t = await a.read(`${id}-${l}.json`).catch(() => '');
        if (t.trimEnd().endsWith('}}')) copies.push({ t, copy: i as 0 | 1, c: header(t) }); /* cut off halfway: the other one will do */
      }
    let g: Parsed | null = null;
    const goodOnes = copies.filter((q) => q.c).sort((x, y) => y.c!.n - x.c!.n);
    if (!copies.length) continue;
    if (goodOnes.length === copies.length) {
      const c = goodOnes[0]!.c!;
      if ((route && c.route !== route) || (openOnly && c.closedShut)) continue;
      for (const q of goodOnes) if ((g = open(q.t, id, q.copy))) break;
    } else
      for (const q of copies) {
        const o = open(q.t, id, q.copy);
        if (o && o.n > (g?.n ?? -1)) g = o;
      }
    if (g && (!route || g.route === route) && !(openOnly && g.closedShut)) out.push(g);
  }
  return out.sort((x, y) => y.startPoint.localeCompare(x.startPoint));
}
export async function unclosed(a: Store): Promise<SavedSession | null> {
  return (await sessions(a, undefined, true))[0] ?? null;
}
/** Marks an interrupted session as finished. It does not need the route: it may be gone. */
export async function closeInterrupted(a: Store, g: SavedSession): Promise<void> {
  await new SavedState(a, { id: g.route, name: g.name }, g.settings, undefined, undefined, g).closeUp(g as unknown as Journey);
}
export const resume = (g: SavedSession, r: Route, s: Session, clock?: () => number): Journey =>
  new Journey(r, s, g.mode, g.settings, g.m, clock, g);
