import { beforeEach, expect, test } from 'vitest';
import { Strip, SimulatedHeartRate } from '../src/trainer/heartRate';
import { Session } from '../src/trainer/trainer';
import { Sensors } from '../src/trainer/sensors';
import { Simulated } from '../src/trainer/simulated';

let t = 0,
  s: Sensors;
beforeEach(() => {
  t = 0;
  s = new Sensors(() => t);
});
const seg = async (n = 1) => {
  for (let i = 0; i < n; i++) {
    t += 1000;
    await s.tick();
  }
};

test('with nothing connected it gives sample data and says so', async () => {
  await seg(3);
  const l = s.readings();
  expect(l.sample).toBe(true);
  expect(l.watts).toBeGreaterThan(80);
  expect(l.rpm).toBeGreaterThan(60);
  expect(l.ppm).toBeGreaterThan(80);
});
test('with the trainer connected only its own data comes out: with no strap, heart rate stays empty', async () => {
  s.session = new Session(new Simulated(() => t), () => t);
  await s.session.connect();
  await s.session.send({ kind: 'watts', value: 100 });
  await seg(12);
  const l = s.readings();
  expect(l.sample).toBe(false);
  expect(Math.abs(l.watts! - 100)).toBeLessThan(4);
  expect(l.rpm).toBe(86);
  expect(l.ppm).toBeNull();
});
test('if the trainer drops, the data goes empty and the sample data does not come back', async () => {
  const r = new Simulated(() => t);
  s.session = new Session(r, () => t);
  await s.session.connect();
  await seg(2);
  r.absent = true;
  r.fall();
  expect(s.readings()).toEqual({ watts: null, rpm: null, ppm: null, sample: false });
});
test('the strap reaches the session and the readings', async () => {
  const p = new SimulatedHeartRate();
  s.session = new Session(new Simulated(() => t), () => t);
  s.strip = new Strip(p, () => t);
  await s.session.connect();
  await s.strip.connect();
  p.emit(151);
  await seg();
  expect(s.readings().ppm).toBe(151);
  expect(s.session.heartRate).toBe(151);
});

test('a strap slow to reconnect does not hold back the trainer', async () => {
  const p = new SimulatedHeartRate();
  s.session = new Session(new Simulated(() => t), () => t);
  s.strip = new Strip(p, () => t);
  await s.session.connect();
  await s.strip.connect();
  p.fall();
  p.connect = () => new Promise(() => {});
  await seg(8);
  expect(s.session.exportTo().trim().split('\n')).toHaveLength(9);
});
test('with the simulated trainer the data is marked as sample data', async () => {
  s.simulatedOnes = true;
  s.session = new Session(new Simulated(() => t), () => t);
  await s.session.connect();
  await seg(2);
  expect(s.readings().sample).toBe(true);
});
test("the trainer's fake cadence does not reach the readings", async () => {
  const r = new Simulated(() => t);
  let give: (d: { rpm?: number; watts?: number }) => void = () => {};
  r.onReceive = (f) => {
    give = f;
  };
  s.session = new Session(r, () => t);
  await s.session.connect();
  give({ rpm: 81, watts: 90 });
  t += 1000;
  give({ rpm: 121, watts: 90 });
  expect(s.readings().rpm).toBe(81);
});
test('on leaving the session it keeps trying until the trainer releases, without duplicating the screen heartbeat', async () => {
  const r = new Simulated(() => t);
  s.session = new Session(r, () => t);
  await s.session.connect();
  await s.session.send({ kind: 'watts', value: 150 });
  await seg(10);
  expect(s.session.confirmed!.value).toBe(150);
  const transmit = r.transmit.bind(r);
  r.transmit = () => Promise.reject(new Error('no response'));
  await s.session.send({ kind: 'gradient', value: 0 });
  r.transmit = transmit;
  expect(s.session.confirmed!.kind).toBe('watts');
  for (let i = 0; i < 14; i++) {
    t += 1000;
    await s.fallbackPoll();
  }
  expect(s.session.confirmed).toEqual({ kind: 'gradient', value: 0 }); // in the menu nobody ticks
  let n = 0;
  const tick = s.session.tick.bind(s.session);
  s.session.tick = () => {
    n++;
    return tick();
  };
  for (let i = 0; i < 10; i++) {
    t += 1000;
    await s.tick();
    await s.fallbackPoll();
  }
  expect(n).toBe(10);
});
test('a trainer that does not answer does not stop the seconds', async () => {
  const r = new Simulated(() => t);
  s.session = new Session(r, () => t);
  await s.session.connect();
  await s.session.send({ kind: 'watts', value: 100 });
  await seg(3);
  await s.session.send({ kind: 'watts', value: 200 });
  r.transmit = () => new Promise(() => {}); // with the ramp halfway

  let arrives = 0;
  for (let i = 0; i < 5; i++) {
    t += 1000;
    void s.tick().then(() => {
      arrives++;
    });
    for (let k = 0; k < 20; k++) await Promise.resolve();
  }
  expect(arrives).toBe(5);
});
