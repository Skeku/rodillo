import { expect, test } from 'vitest';
import { lane, mountRoute, trainerGradient, pointAt } from '../src/route/route';
import { centerline, meta, route } from './madeUp';

test('advances without jumps and is clamped at the ends', () => {
  const r = route();
  let a = pointAt(r, 0, 0);
  for (let m = 0.5; m <= 1000; m += 0.5) {
    const b = pointAt(r, m);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.51);
    a = b;
  }
  expect(pointAt(r, -50)).toEqual(pointAt(r, 0));
  expect(pointAt(r, 5000)).toEqual(pointAt(r, 1000));
});
test('on the way back it uses the other side, always keeping to its right', () => {
  const r = route(),
    outbound = pointAt(r, 200, lane(r, 200)),
    lap = pointAt(r, 800, lane(r, 800));
  expect(outbound.z).toBeGreaterThan(751);
  expect(lap.z).toBeLessThan(749);
  expect(outbound.x).toBeCloseTo(lap.x, 1);
});
test('when turning round the heading makes no impossible jump', () => {
  const r = route();
  expect(Number.isFinite(pointAt(r, 500).heading)).toBe(true);
  expect(pointAt(r, 200).heading).toBeCloseTo(Math.PI / 2);
  expect(pointAt(r, 800).heading).toBeCloseTo(-Math.PI / 2);
});
test("the slope is the trainer's", () => {
  const r = route();
  expect(trainerGradient(r, 100)).toBeCloseTo(2);
  expect(trainerGradient(r, 900)).toBeCloseTo(-2);
});
test('a centerline that is incomplete or has no chunks does not open', () => {
  expect(() => mountRoute(meta(), centerline().slice(0, 7), null)).toThrow('damaged');
  expect(() => mountRoute(meta({ chunks: [] }), centerline(), null)).toThrow('damaged');
});
