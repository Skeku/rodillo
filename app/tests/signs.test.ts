import { expect, test } from 'vitest';
import { corners } from '../src/valley/signs';

test('the sign faces its heading and reads from left to right', () => {
  for (const [r, n] of [
    [0, [0, -1]],
    [90, [1, 0]],
    [180, [0, 1]],
    [37, [Math.sin(0.6458), -Math.cos(0.6458)]],
  ] as [number, [number, number]][]) {
    const e = corners({ txt: 'Bar', p: [100, 5, 100], r, w: 2 }, 0, 0),
      a = e.slice(0, 3),
      b = e.slice(3, 6),
      c = e.slice(6, 9),
      u = b.map((v, i) => v - a[i]!),
      v = c.map((w, i) => w - a[i]!),
      x = u[1]! * v[2]! - u[2]! * v[1]!,
      z = u[0]! * v[1]! - u[1]! * v[0]!,
      l = Math.hypot(x, z);
    expect(x / l).toBeCloseTo(n[0], 3);
    expect(z / l).toBeCloseTo(n[1], 3);
    expect(c[1]! - b[1]!).toBeCloseTo(0.52);
    expect(Math.hypot(u[0]!, u[2]!)).toBeCloseTo(2);
  }
});
