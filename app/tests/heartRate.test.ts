import { beforeEach, expect, test } from 'vitest';
import { Strip, readHeartRate, SimulatedHeartRate } from '../src/trainer/heartRate';
import { Session } from '../src/trainer/trainer';
import { Simulated } from '../src/trainer/simulated';
import { Guided } from '../src/trainer/guided';

const dv = (b: number[]) => new DataView(Uint8Array.from(b).buffer);
let t = 0,
  p: SimulatedHeartRate,
  b: Strip;
const ticks = async (n: number) => {
  for (let i = 0; i < n; i++) {
    t += 1000;
    await b.tick();
  }
};
beforeEach(() => {
  t = 0;
  p = new SimulatedHeartRate();
  b = new Strip(p, () => t);
});

test('reads heart rate in 8 and 16 bits', () => {
  expect(readHeartRate(dv([0x00, 146]))).toBe(146);
  expect(readHeartRate(dv([0x01, 0x92, 0x00]))).toBe(146);
  expect(readHeartRate(dv([0x10, 146, 0x20, 0x03]))).toBe(146); // with intervals between beats
});
test('with no skin contact, at zero or with a short frame there is no heart rate', () => {
  expect(readHeartRate(dv([0x04, 90]))).toBeNull(); // detects contact and there is none
  expect(readHeartRate(dv([0x06, 90]))).toBe(90); // there is contact
  expect(readHeartRate(dv([0x00, 0]))).toBeNull();
  expect(readHeartRate(dv([0x01, 146]))).toBeNull();
  expect(readHeartRate(dv([]))).toBeNull();
});
test('when connected, gives the latest heart rate', async () => {
  await b.connect();
  p.emit(146);
  expect(b.state).toBe('items');
  expect(b.ppm).toBe(146);
});
test('if data stops for 5 s, heart rate goes empty', async () => {
  await b.connect();
  p.emit(146);
  await ticks(4);
  expect(b.ppm).toBe(146);
  await ticks(2);
  expect(b.ppm).toBeUndefined();
});
test('if it drops, it retries on its own every 5 s', async () => {
  await b.connect();
  p.absent = true;
  p.fall();
  p.tries = 0;
  await ticks(10);
  expect(p.tries).toBe(2);
  expect(b.state).toBe('dropout');
  p.absent = false;
  await ticks(5);
  expect(b.state).toBe('items');
});
test('with no strap nearby it explains', async () => {
  p.absent = true;
  await b.connect();
  expect(b.state).toBe('error');
  expect(b.notice).toBe("Can't find the strap. Wet the electrodes and fit it snugly around your chest");
});
test('the guided test carries on without the strap and records it when there is one', async () => {
  const r = new Simulated(() => t);
  const s = new Session(r, () => t);
  await s.connect();
  const g = new Guided(s);
  const step = async (n: number, ppm?: number) => {
    for (let i = 0; i < n; i++) {
      t += 1000;
      s.heartRate = ppm;
      await s.tick();
      await g.tick();
    }
  };
  await step(61);
  expect(g.step.id).toBe('w100');
  await step(30, 120);
  await step(30, 150);
  await step(20);
  expect(g.report().heartRate).toEqual({ seconds: 60, min: 120, max: 150 });
  expect(s.exportTo().trim().split('\n').at(-30)).toMatch(/,150$/);
});
