import { expect, test } from 'vitest';
import type { Vehicle } from '../src/world/traffic';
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
  overtakes: false,
  greets: false,
  cuts: false,
  waiting: 0,
  ...q,
});
const approach = (r: Radar, q: Partial<Vehicle>, kmh = 25, dt = 0.1) => {
  let n = 0;
  for (let t = 0, m = 1000, s = 870; t < 30; t += dt) {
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
test('warns with margin: before it is within 50 m', () => {
  const r = new Radar();
  let d = 0;
  for (let s = 870; s < 1000 && !d; s += 0.5) if (r.watch([who({ s })], 1000, 25, 0.04)) d = 1000 - s;
  expect(d).toBeGreaterThan(50);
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
test('it does not beep when stopped, nor on setting off for those that had already arrived', () => {
  const r = new Radar();
  expect(r.watch([who({ s: 960 })], 1000, 0, 0.1)).toBe(false);
  expect(r.watch([who({ s: 962 })], 1001, 20, 0.1)).toBe(false);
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
