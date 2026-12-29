import { expect, test } from 'vitest';
import { mountRoute } from '../src/route/route';
import { Traffic, type Vehicle } from '../src/world/traffic';
import { meta, real } from './madeUp';
import { Horn, withRadar, saveRadar, radarBeep, Radar } from '../src/valley/radar';

const who = (q: Partial<Vehicle>): Vehicle => ({
  id: 1,
  kind: 'car',
  dir: 1,
  s: 0,
  v: 14,
  wants: 14,
  taste: 14,
  lat: 1.5,
  vlat: 0,
  overtakes: true,
  greets: false,
  cuts: false,
  waiting: 0,
  ...q,
});
const approach = (r: Radar, q: Partial<Vehicle>, kmh = 25, dt = 0.1) => {
  let n = 0;
  for (let t = 0, m = 1000, s = 870; t < 60; t += dt) {
    m += (kmh / 3.6) * dt;
    s += (q.v ?? 14) * dt;
    if (r.watch([who({ ...q, s: q.dir === -1 ? 2 * m - s : s })], m, kmh, dt)) n++;
  }
  return n;
};

test('beeps once for each one approaching from behind, whether car, motorbike or bike', () => {
  const r = new Radar();
  expect([approach(r, { id: 1 }), approach(r, { id: 2, kind: 'motorbike' }), approach(r, { id: 3, kind: 'bike', v: 10 })]).toEqual([
    1, 1, 1,
  ]);
});
test('warns between two and six seconds before being alongside', () => {
  const r = new Radar();
  let d = 0;
  for (let s = 870; s < 1000 && !d; s += 0.5) if (r.watch([who({ s })], 1000, 25, 0.04)) d = 1000 - s;
  const seconds = d / (14 - 25 / 3.6);
  expect(seconds).toBeGreaterThan(2);
  expect(seconds).toBeLessThanOrEqual(6);
});
test('whoever waits behind is not announced until pulling out to overtake', () => {
  const r = new Radar(),
    behind = { s: 986, v: 25 / 3.6, overtakes: false };
  for (let t = 0; t < 20; t += 0.1) expect(r.watch([who(behind)], 1000, 25, 0.1)).toBe(false);
  expect(r.watch([who({ ...behind, v: 10, overtakes: true })], 1000, 25, 0.1)).toBe(true);
});
test('in real traffic, a beep means that somebody passes you, and nobody passes unannounced', () => {
  const r = mountRoute(meta({ extent: 12000 }), new Float32Array(Array.from({ length: 6001 }, (_, i) => [i * 2, 0, 0, 0, 7]).flat()), real());
  let a = 7,
    m = 200,
    clock = 0;
  const t = new Traffic(r, 'normal', () => (a = (a * 16807) % 2147483647) / 2147483647),
    radar = new Radar(),
    beeps: number[] = [],
    passes: number[] = [],
    before = new Map<number, number>();
  while (m < r.extent - 200) {
    m += (25 / 3.6) * 0.05;
    clock += 0.05;
    const v = t.move(m, 25, 0.05);
    if (radar.watch(v, m, 25, 0.05)) beeps.push(clock);
    for (const q of v) {
      if (q.dir > 0 && (before.get(q.id) ?? 1) < 0 && q.s >= m) passes.push(clock);
      before.set(q.id, q.s - m);
    }
  }
  expect(passes.length).toBeGreaterThan(8);
  const useless = beeps.filter((b) => b < clock - 12 && !passes.some((p) => p > b && p < b + 12));
  expect(useless.length).toBeLessThanOrEqual(beeps.length * 0.05); // now and then one pulls out and thinks better of it
  expect(passes.filter((p) => !beeps.some((b) => b < p && p - b < 12))).toEqual([]);
});
test('oncoming, slower or already-ahead traffic does not beep', () => {
  const r = new Radar();
  expect(approach(r, { dir: -1 })).toBe(0);
  expect(approach(r, { id: 2, v: 5 })).toBe(0);
  expect(r.watch([who({ id: 3, s: 1030 })], 1000, 25, 0.1)).toBe(false);
});
test('a queue arriving together beeps once, not a burst', () => {
  const r = new Radar();
  let n = 0;
  for (let t = 0, m = 1000; t < 12; t += 0.1) {
    m += 0.69;
    if (
      r.watch(
        [0, 1, 2].map((i) => who({ id: i + 1, s: 900 - i * 9 + 14 * t })),
        m,
        25,
        0.1,
      )
    )
      n++;
  }
  expect(n).toBe(1);
});
test('it does not beep when stopped', () => {
  const r = new Radar();
  for (let s = 870; s < 1000; s += 0.5) expect(r.watch([who({ s })], 1000, 0, 0.04)).toBe(false);
});
test('it is on by default and can be turned off', () => {
  const m = new Map<string, string>(),
    bounds = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  expect(withRadar(bounds)).toBe(true);
  saveRadar(false, bounds);
  expect(withRadar(bounds)).toBe(false);
});
test('the beep is two short notes, with no click or clipping', () => {
  const d = radarBeep(48000);
  expect(d.length / 48000).toBeLessThan(0.4);
  expect(Math.max(...d.map(Math.abs))).toBeLessThan(0.5);
  expect(Math.max(...d.map(Math.abs))).toBeGreaterThan(0.1);
  expect(Math.abs(d[0]!)).toBeLessThan(0.01);
  expect(Math.abs(d.at(-1)!)).toBeLessThan(0.01);
});

const stop = (c: Horn, q: Partial<Vehicle>, seconds = 20, kmh = 0) => {
  let n = 0;
  for (let t = 0; t < seconds; t += 0.1) if (c.watch([who({ ...q, s: 1000 - 90 + 6 * t })], 1000, kmh, 0.1)) n++;
  return n;
};
test('stopped on the road, an arriving car honks at you once', () => {
  expect(stop(new Horn(() => 0), {})).toBe(1);
});
test('not motorbikes, not bikes, not oncoming traffic, and not while moving', () => {
  for (const q of [{ kind: 'motorbike' }, { kind: 'bike' }, { dir: -1 }] as Partial<Vehicle>[]) expect(stop(new Horn(() => 0), q)).toBe(0);
  expect(stop(new Horn(() => 0), {}, 20, 20)).toBe(0);
});
test('not all of them honk, and never two in a row', () => {
  expect(stop(new Horn(() => 0.99), {})).toBe(0);
  const c = new Horn(() => 0);
  expect(stop(c, { id: 1 }) + stop(c, { id: 2 }, 12)).toBe(1);
});
test('a momentary stop is not enough', () => {
  const c = new Horn(() => 0);
  expect(c.watch([who({ s: 985 })], 1000, 0, 0.1)).toBe(false);
});
