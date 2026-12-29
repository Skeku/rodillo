import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../src/i18n';
import { STOCK } from '../src/workout/workout';
import { mainMode, closeInterrupted, SavedState, resume, sessions, unclosed, noRoom, type SavedSession } from '../src/workout/saved';
import type { Settings } from '../src/workout/target';
import { Journey, type Sample } from '../src/workout/journey';
import type { Store } from '../src/metrics/log';
import { listItems } from '../src/metrics/log';
import { Session } from '../src/trainer/trainer';
import { Simulated } from '../src/trainer/simulated';
import { route } from './madeUp';

afterEach(() => setLang('en'));
const A: Settings = { weight: 75, bike: 9, minimum: 90, adjustment: 0, ftp: 200, maxHeartRate: 190 };
const memory = () => {
  const m = new Map<string, string>(),
    a = {
      m,
      full: false,
      save: async (n: string, t: string) => {
        if (a.full) throw new Error('no space');
        m.set(n, t);
      },
      read: async (n: string) => m.get(n) ?? '',
      names: async () => [...m.keys()],
      share: async () => {},
    };
  return a satisfies Store & { full: boolean; m: Map<string, string> };
};
const sample = (t: number): Sample => ({ t, m: 12345.6 + t, done: 12345.6 + t, w: 163, obj: 160, rpm: 88, ppm: 146, kmh: 26.4 });
const journey = (n = 0) => {
  const x = new Journey(route(), new Session(new Simulated()), { kind: 'erg', intensity: 95 }, A, 100);
  for (let i = 0; i < n; i++) x.samples.push(sample(i));
  return x;
};
const isNew = (a: Store, clock = () => 0, preview?: SavedSession) =>
  new SavedState(a, { id: 'abc123', name: 'Test' }, A, clock, () => new Date(0), preview);

test('saves every 5 seconds', async () => {
  let t = 0,
    n = 0;
  const a = memory(),
    g = isNew(
      {
        ...a,
        save: async (k, v) => {
          n++;
          await a.save(k, v);
        },
      },
      () => t,
    );
  for (; t <= 20_000; t += 1000) await g.tick(journey());
  expect(n).toBe(5);
});
test('resuming keeps time, metres, samples and jumps, and continues in the same file', async () => {
  let t = 0;
  const a = memory(),
    g = isNew(a, () => t),
    x = journey(40);
  x.m = 700;
  x.seconds = 41;
  x.done = 600;
  x.climbed = 9;
  x.jumpList.push({ t: 5, from: 10, to: 90 });
  await g.tick(x);
  t = 6000;
  await g.tick(x);
  const p = (await unclosed(a))!;
  expect(p).toMatchObject({ route: 'abc123', name: 'Test', closedShut: false, id: g.id });
  const y = resume(p, route(), new Session(new Simulated()));
  expect(y).toMatchObject({ state: 'pause', m: 700, seconds: 41, done: 600, climbed: 9, mode: { kind: 'erg', intensity: 95 } });
  expect(y.samples).toEqual(x.samples);
  expect(y.jumpList).toEqual(x.jumpList);
  y.seconds = 99;
  await isNew(a, () => t, p).closeUp(y);
  expect(await sessions(a)).toHaveLength(1);
  expect((await sessions(a))[0]).toMatchObject({ closedShut: true, seconds: 99 });
  expect(await unclosed(a)).toBeNull();
  expect(a.m.size).toBe(2);
});
test('a half-written copy does not spoil the other', async () => {
  let t = 0;
  const a = memory(),
    g = isNew(a, () => t),
    x = journey(3);
  x.seconds = 1;
  await g.tick(x);
  t = 6000;
  x.seconds = 7;
  await g.tick(x);
  const [k] = [...a.m].find(([, v]) => JSON.parse(v).content.seconds === 7)!;
  a.m.set(k, '{"version":1,"ti');
  expect((await unclosed(a))!.seconds).toBe(1);
});
test('with no space it warns, carries on and retries', async () => {
  let t = 0;
  const a = memory(),
    g = isNew(a, () => t);
  a.full = true;
  await g.tick(journey());
  expect(g.notice).toBe(noRoom());
  a.full = false;
  t = 6000;
  await g.tick(journey());
  expect(g.notice).toBe('');
  expect(await unclosed(a)).not.toBeNull();
});
test('a built-in workout saved in one language is shown in the current one', async () => {
  const a = memory(),
    x = new Journey(route(), new Session(new Simulated()), { kind: 'workout', intensity: 100, scale: 100, workout: STOCK[1]! }, A);
  x.samples.push(sample(0));
  setLang('es');
  await isNew(a).tick(x);
  expect([...a.m.values()][0]).toContain('"name":"Fondo"');
  setLang('en');
  expect((await unclosed(a))!.mode).toMatchObject({ workout: { id: 'background', name: 'Endurance', steps: STOCK[1]!.steps } });
});
test('an interrupted session is closed even if its route is gone', async () => {
  const a = memory();
  await isNew(a).tick(journey(10));
  await closeInterrupted(a, (await unclosed(a))!);
  expect((await sessions(a, 'abc123'))[0]).toMatchObject({ closedShut: true });
  expect((await sessions(a))[0]!.samples).toHaveLength(10);
  expect(await sessions(a, 'another')).toEqual([]);
});
test('90 minutes take up under 400 KB and do not appear among the benchmarks', async () => {
  const a = memory();
  await isNew(a).tick(journey(5400));
  expect([...a.m.values()][0]!.length).toBeLessThan(400_000);
  expect(await listItems(a)).toEqual([]);
});
test('the history names the mode used for most of the session', () => {
  const m = (withIt: number, without: number) => [...Array(withIt).fill({ obj: 150 }), ...Array(without).fill({ obj: null })] as never,
    erg = { kind: 'erg', intensity: 100 } as const,
    free = { kind: 'gradient', scale: 100 } as const;
  expect(mainMode({ mode: free, other: erg, samples: m(2400, 120) })).toEqual(erg);
  expect(mainMode({ mode: erg, other: free, samples: m(60, 900) })).toEqual(free);
  expect(mainMode({ mode: free, other: null, samples: m(300, 10) })).toEqual(free);
});
test('for listing only the good copy is opened in full, and none for other routes', async () => {
  const f = (n: number, route: string, closedShut: boolean, m: number) =>
    JSON.stringify({
      version: 1,
      kind: 'session',
      startPoint: `2026-12-2${route === 'r1' ? 1 : 2}T10:00:00.000Z`,
      minutes: 5,
      closedShut,
      n,
      content: {
        written: 'x',
        simulatedOne: false,
        rival: null,
        route,
        name: 'One "odd" {',
        mode: { kind: 'erg', intensity: 100 },
        settings: {},
        m,
        seconds: 60,
        done: m,
        climbed: 0,
        jumpList: [],
        samples: [[1, 5, 5, 150, 150, 80, 120, 20]],
      },
    });
  const d: Record<string, string> = {
      'session-1-a.json': f(4, 'r1', false, 40),
      'session-1-b.json': f(5, 'r1', true, 50),
      'session-2-a.json': f(9, 'r2', false, 90),
      'session-2-b.json': f(8, 'r2', false, 80).slice(0, 60),
      'session-3-b.json': 'trash',
    },
    a = { names: async () => Object.keys(d), read: async (k: string) => d[k]!, save: async () => {}, share: async () => {} };
  const opens = vi.spyOn(JSON, 'parse');
  const single = await sessions(a, 'r1');
  expect(opens.mock.calls.filter(([t]) => String(t).includes('samples')).length).toBe(1);
  opens.mockRestore();
  expect(single.map((q) => [q.id, q.m, q.closedShut, q.samples[0]!.w])).toEqual([['session-1', 50, true, 150]]);
  expect((await sessions(a)).map((q) => q.m)).toEqual([90, 50]);
  expect((await unclosed(a))!.m).toBe(90);
});
