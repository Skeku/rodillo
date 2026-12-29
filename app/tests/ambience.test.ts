import { expect, test } from 'vitest';
import { LOOPS, which, mix, gust, tone } from '../src/valley/ambience';

test('wind grows with speed, and the wheel makes no sound', () => {
  const slow = mix({ kmh: 10, river: 200, woodland: 0 }),
    fast = mix({ kmh: 45, river: 200, woodland: 0 });
  expect(fast.wind).toBeGreaterThan(slow.wind * 2);
  expect(fast).not.toHaveProperty('rolling');
});
test('when stopped only the valley remains', () => {
  const m = mix({ kmh: 0, river: 20, woodland: 1 });
  expect(m.wind).toBe(0);
  expect(m.river).toBeGreaterThan(0);
  expect(m.leaves).toBeGreaterThan(0);
});
test('the river is heard up close and fades out at 150 m', () => {
  const n = (river: number) => mix({ kmh: 25, river, woodland: 0 }).river;
  expect(n(15)).toBeGreaterThan(n(60));
  expect(n(150)).toBe(0);
});
test('at a normal pace the wind is discreet and when slow it is almost absent', () => {
  const m = mix({ kmh: 25, river: 400, woodland: 0.6 }),
    slow = mix({ kmh: 10, river: 400, woodland: 0.6 });
  expect(m.wind).toBeLessThan(0.008);
  expect(m.wind).toBeGreaterThan(0.004);
  expect(slow.wind).toBeLessThan(m.wind * 0.2);
});
test('the river accompanies without dominating: on the bank you hear more than the wind, and at 90 m it is gone', () => {
  const m = mix({ kmh: 25, river: 3, woodland: 0 });
  expect(m.river).toBeLessThan(0.04);
  expect(m.river).toBeGreaterThan(m.wind);
  expect(mix({ kmh: 25, river: 90, woodland: 0 }).river).toBe(0);
});
test('leaves never rise above a background: they used to be a constant hiss', () => {
  const m = mix({ kmh: 25, river: 400, woodland: 0 });
  expect(m.leaves).toBeLessThan(0.01);
});
test('wind comes in gusts: it rises and falls, and never spikes', () => {
  const v = Array.from({ length: 1200 }, (_, i) => gust(i / 2));
  expect(Math.min(...v)).toBeGreaterThanOrEqual(0.25);
  expect(Math.max(...v)).toBeLessThanOrEqual(1.35);
  expect(Math.max(...v) / Math.min(...v)).toBeGreaterThan(3);
  for (let i = 0; i + 40 < v.length; i += 40) {
    const q = v.slice(i, i + 40);
    expect(Math.max(...q) / Math.min(...q)).toBeGreaterThan(1.25);
  } // noticeable in 20 s
});
test('a car and the train are heard when passing close and fade in the distance', () => {
  const c = (d: number) => mix({ kmh: 25, river: 400, woodland: 0, car: { d, side: 0, force: 1 } }).car,
    t = (d: number) => mix({ kmh: 25, river: 400, woodland: 0, train: d }).train;
  expect(c(3)).toBeGreaterThan(c(40) * 3);
  expect(c(200)).toBe(0);
  expect(c(Infinity)).toBe(0);
  expect(t(30)).toBeGreaterThan(t(200) * 3);
  expect(t(Infinity)).toBe(0);
  expect(mix({ kmh: 25, river: 400, woodland: 0 }).car).toBe(0);
});
test('each vehicle has its own sound', () => {
  expect([which({ kind: 'car' }), which({ kind: 'motorbike' })]).toEqual(['car', 'motorbike']);
  expect(Object.keys(LOOPS).sort()).toEqual(['car', 'freight', 'motorbike', 'passengers']);
  for (const b of Object.values(LOOPS)) expect(b.duration).toBeGreaterThan(2);
});
test('it sounds higher approaching than receding, and a jump in distance does not trigger it', () => {
  expect(tone(1, 12)).toBeGreaterThan(tone(1, 0));
  expect(tone(1, -12)).toBeLessThan(tone(1, 0));
  expect(tone(1, 5000)).toBeLessThan(1.2);
  expect(tone(0.3, 0)).toBeLessThan(tone(1, 0));
});
