import { expect, test } from 'vitest';
import { GROUND } from '../src/world/build';
import { EVERY_HERD, herd, type Meadow } from '../src/world/herd';
import { pointAt } from '../src/route/route';
import { cow } from '../src/valley/cows';
import { readJersey, JERSEYS } from '../src/valley/jerseys';
import { Achievements } from '../src/valley/posture';
import { route } from './madeUp';

const r = route(),
  N = Math.floor(r.extent / EVERY_HERD),
  all = (p: Meadow) => Array.from({ length: N }, (_, k) => herd(r, k, p)),
  green: Meadow = { ground: () => GROUND.meadow, height: () => 100 };
test('in a valley with meadows there are herds of two to six, always the same ones, and never on the road', () => {
  const l = all(green),
    withIt = l.filter((q) => q.length);
  expect(withIt.length).toBeGreaterThan(0);
  expect(all(green)).toEqual(l);
  for (const q of withIt) {
    expect(q.length).toBeGreaterThanOrEqual(2);
    expect(q.length).toBeLessThanOrEqual(6);
    for (const a of q) {
      for (let s = 0; s <= r.extent; s += 4) {
        const e = pointAt(r, s);
        expect(Math.hypot(e.x - a.x, e.z - a.z)).toBeGreaterThan(9);
      }
      for (const b of q) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3.3);
    }
  }
});
test('nor in woodland, nor on a hillside, nor without terrain', () => {
  for (const p of [
    { ...green, ground: () => GROUND.woodland },
    { ...green, height: (x: number) => x * 0.6 },
    { ...green, height: () => -Infinity },
  ] as Meadow[])
    expect(all(p).flat()).toHaveLength(0);
});
test('the cow stands on the ground, is the right size and is lightweight', () => {
  for (const k of ['foliageMass', 'looks', 'lying'] as const) {
    const g = cow(k);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.min.y).toBeGreaterThan(-0.12);
    expect(b.min.y).toBeLessThan(0.06);
    expect(b.max.y).toBeGreaterThan(k === 'lying' ? 0.7 : 1.3);
    expect(b.max.y).toBeLessThan(1.9);
    expect(b.max.z - b.min.z).toBeLessThan(2.9);
    expect(g.index!.count / 3).toBeLessThan(3200);
    expect([...g.getAttribute('normal').array].every(Number.isFinite)).toBe(true);
  }
});
test('an unknown jersey means the default one', () => {
  expect(readJersey({ getItem: () => 'odd' })).toBe('olive');
  expect(readJersey({ getItem: () => 'toString' })).toBe('olive');
  expect(readJersey({ getItem: () => 'blue' })).toBe('blue');
  expect(Object.keys(JERSEYS)).toHaveLength(5);
});
test('raises a fist at the summit and on passing the ghost, once and never after a jump', () => {
  const l = new Achievements([500]);
  let n = 0;
  for (let m = 480; m < 560; m += 0.5) if (l.watch(m, 18, null, 0.1)) n++;
  expect(n).toBeGreaterThan(20);
  expect(n).toBeLessThan(30);
  n = 0;
  for (let m = 480; m < 560; m += 0.5) if (l.watch(m, 18, null, 0.1)) n++;
  expect(n).toBe(0); // on passing again, no
});
test('a jump past the summit is not celebrated, but leaving the ghost behind is', () => {
  const l = new Achievements([500]);
  l.watch(100, 20, null, 0.1);
  expect(l.watch(900, 20, null, 0.1)).toBe(false);
  expect(l.watch(901, 20, 30, 0.1)).toBe(false);
  expect(l.watch(902, 20, 5, 0.1)).toBe(false);
  expect(l.watch(903, 20, -6, 0.1)).toBe(true);
  for (let i = 0; i < 40; i++) l.watch(904 + i, 20, -6, 0.1);
  expect(l.watch(945, 20, 3, 0.1)).toBe(false);
  expect(l.watch(946, 20, -6, 0.1)).toBe(false);
});
