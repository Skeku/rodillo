import { beforeEach, expect, test } from 'vitest';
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
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
/** One app second: 30 frames and then the tick. */
const seg = async (n = 1, until: () => boolean = () => false) => {
  for (let i = 0; i < n && !until(); i++) {
    for (let k = 0; k < 30; k++) x.onFrame(1 / 30);
    t += 1000;
    await s.tick();
    await idle();
    const { watts = null, rpm = null } = s.data;
    await x.tick({ watts, rpm, ppm: 140 });
    await idle();
  }
};
const mount = async (mode: Mode = ERG, start = 0, rt = route()) => {
  t = 0;
  r = new Simulated(() => t);
  s = new Session(r, () => t);
  await s.connect();
  x = new Journey(rt, s, mode, A, start, () => t);
};
const sentItems = () => r.sentCommands.filter((o) => o[0] === 5).map((o) => o[1]! | (o[2]! << 8));
beforeEach(() => mount());

test('starts just by pedalling for two seconds, with no countdown', async () => {
  r.pedaling = false;
  await seg(5);
  expect(x.state).toBe('awaiting');
  expect(x.m).toBe(0);
  r.pedaling = true;
  await seg(2);
  expect(x.state).toBe('awaiting');
  await seg(1);
  expect(x.state).toBe('rolling');
  await seg(20);
  expect(x.kmh).toBeGreaterThan(10);
  expect(x.m).toBeGreaterThan(40);
});
test('in ERG, when you stop pedaling it stops within 10 s and then stays paused', async () => {
  await seg(30);
  r.pedaling = false;
  await seg(10);
  expect(x.kmh).toBe(0);
  await seg(2);
  expect(x.state).toBe('pause');
  expect(x.reason).toBe('halt');
  const m = x.m,
    q = x.seconds;
  await seg(20);
  expect(x.m).toBe(m);
  expect(x.seconds).toBe(q);
  expect(s.confirmed).toEqual({ kind: 'gradient', value: 0 });
  r.pedaling = true;
  r.sentCommands.length = 0;
  await seg(3);
  expect(x.state).toBe('count');
  expect(x.count).toBe(3);
  await seg(3);
  expect(x.state).toBe('rolling');
  expect(sentItems()[0]).toBe(100);
});
test('in ERG, on a descent where you did not pedal on the road, you can stop pedaling without it stopping', async () => {
  const descends = () => {
    const q = route({
        extent: 4000,
        segments: [
          { start: 0, until: 3000, watts: 5 },
          { start: 3000, until: 4000, watts: 150 },
        ],
      }),
      centerline = new Float32Array(
        Array.from({ length: 2001 }, (_, i) => [i * 2, 400 - Math.min(i * 2, 3000) * 0.06, 0, i * 2 < 3000 ? -6 : 0, 6]).flat(),
      );
    return { ...q, centerline };
  };
  await mount(ERG, 0, descends());
  await seg(20);
  r.pedaling = false;
  await seg(60);
  expect(x.state).toBe('rolling');
  expect(x.kmh).toBeGreaterThan(30);
  expect(x.m).toBeGreaterThan(500);
  await seg(400, () => x.state === 'pause');
  expect(x.reason).toBe('halt');
  expect(x.m).toBeGreaterThan(2990); // on the flat, without pedaling, it stops as usual
});
test('on real slope it rolls downhill without pedalling, and on the flat it pauses on stopping', async () => {
  const below = route();
  for (let i = 3; i < below.centerline.length; i += 5) below.centerline[i] = -4;
  await mount({ kind: 'gradient', scale: 100 }, 0, below);
  await seg(6);
  r.pedaling = false;
  await seg(25);
  expect(x.state).toBe('rolling');
  expect(x.kmh).toBeGreaterThan(15);
  const flatGround = route({ extent: 1000 });
  for (let i = 3; i < flatGround.centerline.length; i += 5) flatGround.centerline[i] = 0;
  await mount({ kind: 'gradient', scale: 100 }, 0, flatGround);
  await seg(6);
  r.pedaling = false;
  await seg(8);
  expect(x.state).toBe('rolling');
  await seg(200, () => x.state === 'pause');
  expect(x.reason).toBe('halt');
  expect(x.kmh).toBe(0);
});
test('a brief data dropout does not stop the bike, and after 5 s it brakes', async () => {
  await seg(40);
  const v = x.kmh;
  r.muted = true;
  await seg(4);
  expect(x.kmh).toBeGreaterThan(v * 0.9);
  expect(x.samples.at(-1)!.w).not.toBeNull();
  await seg(4);
  expect(x.samples.at(-1)!.w).toBeNull();
  expect(x.kmh).toBeLessThan(v * 0.9);
});
test('if the trainer drops it pauses, and on return resumes from 100 W', async () => {
  await seg(30, () => false);
  r.fall();
  await seg(1);
  expect(x).toMatchObject({ state: 'pause', reason: 'trainer' });
  r.sentCommands.length = 0;
  await seg(10);
  expect(x.state).toBe('rolling');
  expect(sentItems()[0]).toBe(100);
});
test('if it drops during the countdown too', async () => {
  await seg(20);
  x.pauseNow('button');
  x.resumeRide();
  expect(x.state).toBe('count');
  r.absent = true;
  r.fall();
  await seg(1);
  expect(x).toMatchObject({ state: 'pause', reason: 'trainer' });
  await seg(8);
  expect(x.state).toBe('pause');
  r.absent = false;
  await seg(9);
  expect(x.state).toBe('rolling');
});
test('whatever happens with the app in the background does not count', async () => {
  await seg(20);
  x.pauseNow('background');
  const m = x.m,
    q = x.seconds;
  t += 40_000;
  await seg(1);
  expect(x.m).toBe(m);
  expect(x.seconds).toBe(q);
  expect(x.state).toBe('pause');
});
test('a clock jump with no warning does not add time either', async () => {
  await seg(20);
  const q = x.seconds;
  t += 40_000;
  await seg(1);
  expect(x.seconds).toBe(q);
  expect(x.reason).toBe('background');
});
test('a pause from the button is not lifted by pedalling', async () => {
  await seg(20);
  x.pauseNow('button');
  await seg(10);
  expect(x.state).toBe('pause');
  x.resumeRide();
  await seg(4);
  expect(x.state).toBe('rolling');
});
test('on changing segment a ramp is sent and then only the same command is repeated', async () => {
  await mount(ERG, 380);
  await seg(60, () => x.m > 495);
  await seg(14);
  r.sentCommands.length = 0;
  await seg(1);
  await seg(200, () => s.confirmed?.value === 200);
  expect(x.m).toBeGreaterThan(500);
  expect(r.sentCommands.length).toBeLessThanOrEqual(10);
  r.sentCommands.length = 0;
  await seg(6);
  expect(sentItems()).toEqual([200, 200, 200]);
});
test('on reaching the end it finishes once, with the exact distance and the trainer released', async () => {
  await mount(ERG, 700);
  await seg(300, () => x.state === 'ended');
  expect(x.m).toBeCloseTo(1000);
  expect(x.done).toBeCloseTo(300, 3);
  await seg(3);
  expect(s.confirmed).toEqual({ kind: 'gradient', value: 0 });
  const n = x.samples.length;
  x.end();
  x.resumeRide();
  await seg(5);
  expect(x.state).toBe('ended');
  expect(x.samples).toHaveLength(n);
});
test('changing intensity while riding is noticed at once', async () => {
  await seg(30);
  x.mode = { kind: 'erg', intensity: 120 };
  await seg(12);
  expect(s.confirmed!.value).toBe(144);
});
test('with cadence collapsed it eases off sharply', async () => {
  await seg(40);
  const w = s.confirmed!.value,
    l = r.heartbeat.bind(r);
  r.heartbeat = () => {
    l();
    (r as unknown as { receive(d: object): void }).receive({ rpm: 40 });
  };
  await seg(3);
  expect(s.confirmed!.value).toBe(w);
  await seg(1);
  expect(s.confirmed!.value).toBe(Math.round(w * 0.6));
  expect(x.isProtected).toBe(true);
});
test('going to the background releases the trainer without waiting for the next second', async () => {
  await seg(20);
  x.markAbsent();
  await idle();
  expect(s.confirmed).toEqual({ kind: 'gradient', value: 0 });
  expect(x.reason).toBe('background');
  await seg(8);
  expect(x.state).toBe('rolling');
  expect(s.confirmed!.kind).toBe('watts');
});
test('a command the trainer does not answer does not stop the seconds', async () => {
  await seg(20);
  r.transmit = () => new Promise(() => {});
  x.mode = { kind: 'erg', intensity: 120 };
  const t0 = t;
  await x.tick({ watts: 120, rpm: 86, ppm: null });
  expect(t).toBe(t0);
  expect(x.state).toBe('rolling');
});
test('from ERG to free and back: the slope and the watts ramp in', async () => {
  await mount();
  await seg(20);
  x.mode = { kind: 'gradient', scale: 100 };
  await seg(1);
  expect(s.confirmed).toEqual({ kind: 'gradient', value: 0 });
  expect(x.target).toBeNull();
  await seg(15);
  r.sentCommands.length = 0;
  x.mode = ERG;
  await seg(1);
  expect(sentItems()[0]).toBeLessThanOrEqual(100);
  expect(x.target).not.toBeNull();
});
test("others' commands belong to this ride, and are kept on resume", async () => {
  await mount();
  await seg(5);
  r.foreign(97);
  await idle();
  expect(x.foreignCommands).toEqual([{ t: 5, kind: 'watts', value: 97 }]);
  t += 1000;
  const another = new Journey(route(), s, ERG, A, 0, () => t);
  expect(another.foreignCommands).toEqual([]);
  const goesOn = new Journey(route(), s, ERG, A, 0, () => t, {
    m: 0,
    seconds: 5,
    done: 0,
    climbed: 0,
    samples: [],
    jumpList: [],
    foreignCommands: x.foreignCommands,
    other: { kind: 'fixed', watts: 150 },
  });
  expect(goesOn.foreignCommands).toHaveLength(1);
  expect(goesOn.other).toEqual({ kind: 'fixed', watts: 150 });
  t += 40_000;
  r.foreign(97);
  await idle();
  expect(goesOn.foreignCommands.at(-1)!.t).toBeGreaterThanOrEqual(45);
});
test('while protected for low cadence, if the data is lost but there are watts, it recovers all the same', async () => {
  await seg(20);
  const give = async (n: number, rpm: number | null) => {
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 30; k++) x.onFrame(1 / 30);
      t += 1000;
      await s.tick();
      await idle();
      await x.tick({ watts: 110, rpm, ppm: 140 });
      await idle();
    }
  };
  await give(5, 42);
  expect(x.isProtected).toBe(true);
  await give(16, null);
  expect(x.isProtected).toBe(false);
});
