import { expect, test } from 'vitest';
import { Houses } from '../src/world/houses';
import { thing } from '../src/world/props';

const TYPES = [
  'signal',
  'streetLamp',
  'post',
  'tower',
  'cable',
  'trafficLight',
  'halt',
  'bank',
  'litterBin',
  'bins',
  'source',
  'smokestack',
  'pylon',
  'belfry',
];
const make = (t: string, r = 0, k: string | number = 5) => {
  const m = new Houses();
  thing(m, { t, p: [10, 100, 10], r, k, b: [40, 101, 25] }, 0, 0, 10);
  return m.mesh();
};
test.each(TYPES)('%s: resting on the ground, no NaN and all faces pointing away from its centre', (t) => {
  for (const k of t === 'signal' ? ['stop', 'yield', 'step', 'bus'] : [0, 3, 5]) {
    const g =
      make(t, 37, k) ??
      (() => {
        throw new Error('empty');
      })();
    expect([...g.pos, ...g.nor].every(Number.isFinite)).toBe(true);
    const y = [...g.pos].filter((_, i) => i % 3 === 1);
    if (t !== 'cable') {
      expect(Math.min(...y)).toBeLessThan(100.35);
      expect(Math.min(...y)).toBeGreaterThan(98.9);
    }
    for (let i = 0; i < g.idx.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((q) => g.pos[g.idx[i + j]! * 3 + q]!)) as [number[], number[], number[]],
        u = b.map((v, q) => v - a[q]!),
        v = c.map((w, q) => w - a[q]!),
        n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!],
        m = [0, 1, 2].map((q) => g.nor[g.idx[i]! * 3 + q]!);
      if (Math.hypot(...n) > 1e-7) expect(n[0]! * m[0]! + n[1]! * m[1]! + n[2]! * m[2]!).toBeGreaterThan(0);
    }
  }
});
test('something the app does not know breaks nothing', () => {
  expect(make('saucer')).toBeUndefined();
});
test('the bell tower roof faces outward and up', () => {
  const g = make('belfry', 20, 5)!;
  let n = 0;
  for (let i = 0; i < g.pos.length; i += 3)
    if (g.nor[i + 1]! > 0.3 && g.nor[i + 1]! < 0.95) {
      n++;
      expect((g.pos[i]! - 10) * g.nor[i]! + (g.pos[i + 2]! - 10) * g.nor[i + 2]!).toBeGreaterThan(-0.01);
    }
  expect(n).toBe(12);
});
test('the crossing sign has a pedestrian with two separate legs, not a bar that looks like an exclamation mark', () => {
  const g = make('signal', 0, 'step')!,
    x: number[] = [];
  for (let i = 0; i < g.pos.length; i += 3)
    if (Math.abs(10 - g.pos[i + 2]! - 0.062) < 1e-3 && g.pos[i + 1]! < 102.36 && g.pos[i + 1]! > 102.32) x.push(g.pos[i]! - 10); // at foot level
  expect(Math.min(...x)).toBeLessThan(-0.04);
  expect(Math.max(...x)).toBeGreaterThan(0.04);
});
