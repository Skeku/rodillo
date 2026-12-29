import { expect, test } from 'vitest';
import { phaseWatts, type Extras } from '../src/workout/phases';
import type { Settings, Mode } from '../src/workout/target';
import { Journey } from '../src/workout/journey';
import { Session } from '../src/trainer/trainer';
import { Simulated } from '../src/trainer/simulated';
import { route } from './madeUp';

const A: Settings = { weight: 75, bike: 9, minimum: 90, adjustment: 0, ftp: 200, maxHeartRate: 190 },
  ERG: Mode = { kind: 'erg', intensity: 100 };
let t = 0,
  r: Simulated,
  s: Session,
  x: Journey;
const idle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const seg = async (n = 1, until: () => boolean = () => false) => {
  for (let i = 0; i < n && !until(); i++) {
    for (let k = 0; k < 10; k++) x.onFrame(0.1);
    t += 1000;
    await s.tick();
    await idle();
    const { watts = null, rpm = null } = s.data;
    await x.tick({ watts, rpm, ppm: 140 });
    await idle();
  }
};
/** 1 km stretched to 20 so the phases fit. */
const longOne = () => {
  const q = route({
    extent: 20000,
    step: 40,
    segments: [
      { start: 0, until: 1000, watts: 150 },
      { start: 1000, until: 20000, watts: 210 },
    ],
  });
  for (let i = 3; i < q.centerline.length; i += 5) q.centerline[i] = 0;
  return { ...q, real: null };
};
const mount = async (extras: Extras, mode: Mode = ERG, start = 0) => {
  t = 0;
  r = new Simulated(() => t);
  s = new Session(r, () => t);
  await s.connect();
  x = new Journey(longOne(), s, mode, A, start, () => t, undefined, extras);
};

test('warm-up rises steadily and cool-down drops to 90', () => {
  expect([0, 150, 300, 900].map((q) => phaseWatts('warm', q, 210))).toEqual([90, 150, 210, 210]);
  expect([0, 150, 300].map((q) => phaseWatts('calm', q, 210))).toEqual([210, 150, 90]);
  expect(phaseWatts('warm', 0, 60)).toBe(60);
});
test('warms up for 5 minutes even if the segment changes halfway, and then follows the route', async () => {
  await mount({ warm: true, calm: false });
  await seg(4);
  expect(x.phase).toBe('warm');
  expect(s.confirmed!.value).toBeLessThan(95);
  await seg(150);
  expect(x.m).toBeGreaterThan(400);
  const a = s.confirmed!.value;
  await seg(120);
  const b = s.confirmed!.value;
  expect(b).toBeGreaterThan(a);
  await seg(60);
  expect(x.phase).toBe('route');
  expect(x.routeStart).toBeCloseTo(300, -1);
  await seg(12);
  expect(s.confirmed!.value).toBe(210);
});
test('pauses and dropouts do not use up a phase', async () => {
  await mount({ warm: true, calm: false });
  await seg(100);
  const q = x.phaseRemaining;
  x.pauseNow('button');
  await seg(60);
  expect(x.phaseRemaining).toBe(q);
  x.resumeRide();
  await seg(5);
  r.fall();
  await seg(10);
  expect(x.phase).toBe('warm');
  expect(x.state).toBe('rolling');
  expect(x.phaseRemaining).toBeLessThan(q);
  expect(x.phaseRemaining).toBeGreaterThan(q - 20);
});
test('on reaching the end during a cool-down, the bike stays still and the session continues for 5 minutes', async () => {
  await mount({ warm: false, calm: true }, ERG, 19900);
  await seg(40);
  expect(x.phase).toBe('calm');
  expect(x.m).toBeCloseTo(20000);
  expect(x.kmh).toBe(0);
  expect(x.state).toBe('rolling');
  const h = x.done;
  await seg(150);
  expect(s.confirmed!.value).toBeLessThan(170);
  await seg(150);
  expect(x.state).toBe('ended');
  expect(x.done).toBe(h);
});
test('on real slope the phases run in watts and then the slope takes over', async () => {
  await mount({ warm: true, calm: true }, { kind: 'gradient', scale: 100 });
  await seg(20);
  expect(s.confirmed!.kind).toBe('watts');
  x.skipPhase();
  await seg(2);
  expect(s.confirmed!.kind).toBe('gradient');
  x.coolDown();
  await seg(2);
  expect(s.confirmed!.kind).toBe('watts');
  expect(x.skipPhase()).toBe(true);
});
test('skipping: adds nothing, is clamped and only continues with Resume', async () => {
  await mount({ warm: false, calm: false });
  await seg(60);
  const q = [x.done, x.climbed, x.seconds];
  x.skip(5000);
  expect(x.jumpList).toEqual([]);
  x.pauseNow('halt');
  const from = x.m;
  x.skip(5000);
  x.skip(6000);
  expect([x.done, x.climbed, x.seconds]).toEqual(q);
  expect(x.jumpList).toEqual([{ t: 60 - 2, from, to: 6000 }].map((k) => ({ ...k, t: x.jumpList[0]!.t })));
  await seg(8);
  expect(x.state).toBe('pause');
  x.resumeRide();
  r.sentCommands.length = 0;
  await seg(4);
  expect(x.state).toBe('rolling');
  const w = r.sentCommands.filter((o) => o[0] === 5).map((o) => o[1]!);
  expect(w[0]).toBe(100);
  await seg(20);
  expect(s.confirmed!.value).toBe(210);
  expect(x.done).toBeGreaterThan(q[0]!);
  x.pauseNow('button');
  x.skip(9e9);
  expect(x.m).toBe(19950);
  x.skip(-5);
  expect(x.m).toBe(0);
  x.skip(NaN);
  expect(x.m).toBe(0);
});
test('while another point is loading it does not start', async () => {
  await mount({ warm: false, calm: false });
  await seg(10);
  x.pauseNow('halt');
  x.held = true;
  await seg(6);
  x.resumeRide();
  expect(x.state).toBe('pause');
  x.held = false;
  await seg(3);
  expect(x.state).toBe('count');
});
test('stops are recorded with how long they lasted', async () => {
  await mount({ warm: false, calm: false });
  await seg(20);
  x.pauseNow('button');
  await seg(30);
  x.resumeRide();
  await seg(4);
  expect(x.stops).toHaveLength(1);
  expect(x.stops[0]!.duration).toBeGreaterThanOrEqual(32);
  expect(x.stops[0]!.duration).toBeLessThanOrEqual(35);
});
test('a cool-down requested by hand also continues at the end', async () => {
  await mount({ warm: false, calm: false }, ERG, 19900);
  await seg(5);
  x.coolDown();
  await seg(60);
  expect(x.m).toBeCloseTo(20000);
  expect(x.state).toBe('rolling');
});
test('going back from the cool-down means returning to the route', async () => {
  await mount({ warm: false, calm: true }, ERG, 19900);
  await seg(60);
  expect(x.phase).toBe('calm');
  x.pauseNow('button');
  x.skip(8000);
  expect(x.phase).toBe('route');
  x.resumeRide();
  await seg(320);
  expect(x.state).toBe('rolling');
  expect(s.confirmed!.value).toBe(210);
});
test('on resume, the time it was closed counts as a stop', async () => {
  await mount({ warm: false, calm: false });
  const p = {
    m: 500,
    seconds: 60,
    done: 500,
    climbed: 0,
    samples: [],
    jumpList: [],
    written: new Date(Date.now() - 3600_000).toISOString(),
  };
  x = new Journey(longOne(), s, ERG, A, 0, () => t, p);
  x.resumeRide();
  await seg(4);
  expect(Math.abs(x.stops[0]!.duration - 3603)).toBeLessThan(3);
});
test('the fine clock advances between seconds', async () => {
  await mount({ warm: false, calm: false });
  await seg(10);
  const a = x.fineSeconds;
  t += 500;
  expect(x.fineSeconds - a).toBeCloseTo(0.5);
});
