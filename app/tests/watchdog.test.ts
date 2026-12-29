import { expect, test } from 'vitest';
import type { Settings } from '../src/workout/target';
import { Journey } from '../src/workout/journey';
import { ValleyTest } from '../src/metrics/trial';
import type { Store } from '../src/metrics/log';
import { measuring, Watchdog, type Second } from '../src/metrics/watchdog';
import { Strip, SimulatedHeartRate } from '../src/trainer/heartRate';
import { Session } from '../src/trainer/trainer';
import { Simulated } from '../src/trainer/simulated';
import { route } from './madeUp';

const S: Second = { rolling: true, trainer: 'ready', strip: 'items', ppm: 140, w: 150, obj: 150, minute: 1 };
test('counts dropouts and how long they take to recover', () => {
  const v = new Watchdog();
  v.watch(S);
  for (let i = 0; i < 4; i++) v.watch({ ...S, rolling: false, trainer: 'fallen', minute: 3 });
  v.watch(S);
  expect(v.dropouts).toEqual([{ what: 'trainer', minute: 3, returns: 4 }]);
  expect(v.report(0, 9).failures).toEqual([]);
  v.watch({ ...S, strip: 'dropout', minute: 5 });
  expect(v.report(0, 9).failures).toEqual([]);
  v.watch({ ...S, trainer: 'fallen', minute: 6 });
  expect(v.report(0, 9).failures).toEqual(['The trainer dropped out and did not reconnect by itself']);
  expect(v.dropouts).toHaveLength(3);
});
test('spots a stuck heart rate, scenery arriving late and watts that are not met', () => {
  const v = new Watchdog();
  for (let i = 0; i < 400; i++) v.watch({ ...S, ppm: i < 130 ? 120 : 130 + (i % 3), w: 120 });
  expect(v.fixedHeartRate).toBe(130);
  v.descend(4, 0.85);
  expect(v.report(2, 50).failures).toEqual([
    '2 pieces of scenery arrived late',
    'Quality dropped by itself at minute 4',
    'Average was 120 W and the target was 150 W',
  ]);
  expect(v.report(0, 1).data).toMatchObject({ heartRateStuck: true, detour: { seconds: 400, watts: 120, target: 150 } });
});
test('a 92-minute session with two pauses and a trainer dropout leaves the full log and its verdict', async () => {
  const m = new Map<string, string>(),
    a: Store = {
      save: async (n, t) => {
        m.set(n, t);
      },
      read: async (n) => m.get(n) ?? '',
      names: async () => [...m.keys()],
      share: async () => {},
    },
    A: Settings = { weight: 75, bike: 9, minimum: 90, adjustment: 0, ftp: 200, maxHeartRate: 190 };
  let t = 0,
    short = true,
    ready = 0;
  const idle = async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    },
    r = new Simulated(() => t),
    s = new Session(r, () => t),
    p = new SimulatedHeartRate(),
    b = new Strip(p, () => t);
  await s.connect();
  await b.connect();
  const x = new Journey(route({ extent: 90_000 }), s, { kind: 'erg', intensity: 100 }, A, 0, () => t),
    v = new Watchdog(),
    q = new ValleyTest(
      a,
      async () => ({ thermal: 'fair', battery: 1 - t / 2e7, scale: 1.25 }),
      () => t,
      undefined,
      () => v.report(0, 60),
    );
  for (let i = 0; i < 6200 && !q.finished; i++) {
    if (i === 1200 || i === 3000) x.pauseNow('button');
    if (i === 1260) {
      x.skip(x.m + 3000);
      x.resumeRide();
    }
    if (i === 3000) {
      r.absent = true;
      r.fall();
    }
    if (i === 3060) r.absent = false;
    if (i === 3090) x.resumeRide();
    for (let k = 0; k < 30; k++) {
      if (x.state === 'rolling') {
        short = false;
        q.videoFrame(1000 / 30, x.m);
      } else if (!short) {
        short = true;
        q.gap('pause');
      }
      x.onFrame(1 / 30);
    }
    t += 1000;
    p.emit(130 + (i % 9));
    await s.tick();
    await b.tick();
    await idle();
    const { watts = null, rpm = null } = s.data;
    await x.tick({ watts, rpm, ppm: b.ppm ?? null });
    await idle();
    ready = x.state === 'rolling' && s.confirmed?.value === x.target ? ready + 1 : 0;
    v.watch({
      rolling: x.state === 'rolling',
      trainer: s.state,
      strip: b.state,
      ppm: b.ppm ?? null,
      w: watts,
      obj: ready >= 8 && s.confirmed?.kind === 'watts' ? s.confirmed.value : null,
      minute: Math.floor(q.minutes) + 1,
    });
    await q.tick();
  }
  expect(q.result).toEqual({ passes: true, reasons: [] });
  const g = JSON.parse(await a.read(q.log.name));
  expect(g.closedShut).toBe(true);
  expect(g.content.blocks).toHaveLength(90);
  expect(g.content.gaps).toHaveLength(2);
  expect(g.content.extra.dropouts).toHaveLength(1);
  expect(g.content.extra.dropouts[0].returns).toBeGreaterThan(55);
  expect(g.content.extra.detour.seconds).toBeGreaterThan(4000);
  expect(x.jumpList).toHaveLength(1);
});
test('only measures if it has been switched on', () => {
  expect([measuring({ getItem: () => null }), measuring({ getItem: () => 'true' })]).toEqual([false, true]);
});
