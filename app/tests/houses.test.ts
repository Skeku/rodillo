import { expect, test } from 'vitest';
import { roofHeight, house, Houses, WALL, roofPlanes, fly, type Edificio } from '../src/world/houses';

const L: [number, number][] = [
  [0, 0],
  [16, 0],
  [16, 8],
  [8, 8],
  [8, 16],
  [0, 16],
];
const base: Edificio = {
  id: 'house-1',
  house: 1,
  footprint: [
    [0, 0],
    [12, 0],
    [12, 10],
    [0, 10],
  ],
  sides: 'clll',
  n: 3,
  usage: 'dwelling',
  year: 1950,
  elevation: 100,
};
const make = (c: Partial<Edificio> = {}, far = 0, floors = c.n ?? 3) => {
  const m = new Houses();
  house(m, { ...base, ...c }, floors, 0, 0, () => 100, far);
  return m.mesh()!;
};
const face = (m: ReturnType<typeof make>, i: number) => {
  const v = [0, 1, 2].map((k) => {
      const o = m.idx[i + k]! * 3;
      return [m.pos[o]!, m.pos[o + 1]!, m.pos[o + 2]!] as const;
    }),
    [a, b, c] = v as [(typeof v)[0], (typeof v)[0], (typeof v)[0]],
    u = b.map((x, k) => x - a[k]!),
    w = c.map((x, k) => x - a[k]!);
  return [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
};

test('every face points where its normal says', () => {
  for (const footprint of [base.footprint, L, [...L].reverse()])
    for (const houseN of [1, 2, 3, 4, 5, 6, 7, 8])
      for (const n of [1, 3, 6]) {
        const m = make({ footprint, sides: 'c'.repeat(footprint.length), house: houseN * 977, n, year: 1975 });
        for (let i = 0; i < m.idx.length; i += 3) {
          const c = face(m, i),
            o = m.idx[i]! * 3,
            d = c[0]! * m.nor[o]! + c[1]! * m.nor[o + 1]! + c[2]! * m.nor[o + 2]!;
          if (Math.hypot(...(c as [number, number, number])) > 1e-3) expect(d).toBeGreaterThan(0);
        }
      }
});
test('the roof covers the whole footprint, L-shaped ones too', () => {
  const m = make({ footprint: L, sides: 'llllll' }, 1000),
    kind = m.house!;
  let area = 0;
  for (let i = 0; i < m.idx.length; i += 3) if (kind[m.idx[i]! * 4 + 3]! >= WALL.roofTile) area += face(m, i)[1]! / 2;
  expect(area).toBeCloseTo(192, 1);
});
test('the ridge follows the street when there are party walls', () => {
  const p: [number, number][] = [
      [0, 0],
      [6, 0],
      [6, 12],
      [0, 12],
    ],
    t = roofPlanes(p, 'cmlm', 0.4, false);
  expect(roofHeight(t, 3, 0)).toBeCloseTo(0);
  expect(roofHeight(t, 0, 6)).toBeCloseTo(2.4);
  expect(roofHeight(t, 3, 12)).toBeCloseTo(0);
});
test('a party wall has no windows or eaves', () => {
  const m = make({ sides: 'cmll' }),
    kind = m.house!;
  let blindOnes = 0;
  for (let i = 0; i < m.pos.length / 3; i++)
    if (m.nor[i * 3]! > 0.99 && m.pos[i * 3] === 12 && kind[i * 4 + 3]! < 4) {
      expect(m.facadeData![i * 4]).toBe(0);
      blindOnes++;
    }
  expect(blindOnes).toBeGreaterThan(3);
  expect(Math.max(...m.pos.filter((_, i) => i % 3 === 0))).toBeLessThan(12.01);
});
test('a wall hidden by a taller volume is not drawn, and over a lower one it starts at its roof', () => {
  const east = (l: string) => {
    const m = make({ sides: l }, 1000),
      y: number[] = [];
    for (let i = 0; i < m.pos.length; i += 3) if (m.nor[i]! > 0.99) y.push(m.pos[i + 1]!);
    return y;
  };
  expect(east('c5ll')).toHaveLength(0);
  expect(Math.min(...east('c1ll'))).toBeGreaterThan(102);
  expect(Math.min(...east('clll'))).toBeLessThan(100);
});
test('the eaves overhang as requested and respect party walls', () => {
  const { p } = fly(
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    [0.5, 0, 0.5, 0.5],
  );
  expect(p).toEqual([
    [-0.5, -0.5],
    [10, -0.5],
    [10, 10.5],
    [-0.5, 10.5],
  ]);
});
test('absurd floor counts do not hang the app', () => {
  for (const n of [1e9, NaN, -3]) expect(make({ n }, 0, 3).idx.length).toBeLessThan(20000);
});
test('from far away it weighs less and the same house always comes out identical', () => {
  const c = {
    n: 5,
    year: 1975,
    footprint: [
      [0, 0],
      [24, 0],
      [24, 11],
      [0, 11],
    ] as [number, number][],
  };
  expect(make(c, 1000).idx.length).toBeLessThan(make(c, 0).idx.length);
  expect(make(c)).toEqual(make(c));
});
test('on footprints with recesses the roof does not spill into the street', () => {
  const U: [number, number][] = [
      [0, 0],
      [20, 0],
      [20, 14],
      [15, 14],
      [15, 4],
      [6, 4],
      [6, 11],
      [0, 11],
    ],
    m = make({ footprint: U, sides: 'l'.repeat(8), n: 5 }, 1000),
    kind = m.house!;
  let area = 0;
  for (let i = 0; i < m.idx.length; i += 3) if (kind[m.idx[i]! * 4 + 3]! >= WALL.roofTile) area += face(m, i)[1]! / 2;
  expect(area).toBeCloseTo(172, 1);
});
test('the measured height stretches the house by no more than a quarter, and leaves what is below ground alone', () => {
  const high = (q?: number) => {
    const g = make({ n: 4, ...(q === undefined ? {} : { q }) }, 500),
      y = [...g.pos].filter((_, i) => i % 3 === 1);
    return [Math.max(...y) - 100, Math.min(...y)] as const;
  };
  expect(high(1.1)[0]).toBeCloseTo(high()[0] * 1.1, 3);
  expect(high(1.1)[1]).toBe(high()[1]);
  expect(high(9)[0]).toBeCloseTo(high()[0] * 1.25, 3);
  for (const q of [NaN, 0, -1]) expect(high(q)).toEqual(high());
});
test('the facade photo rules: material, colour, different-coloured ground floor and gallery', () => {
  const wall = (g: ReturnType<typeof make>) => new Set([...g.house!].filter((_, i) => i % 4 === 3)),
    photo = { n: 4, color: 'ffffff', year: 1970 };
  expect(wall(make({ ...photo, wall: 'p' }, 500)).has(WALL.stone)).toBe(true);
  expect(wall(make({ ...photo, wall: 'l' }, 500)).has(WALL.brick)).toBe(true);
  const smoothOne = make({ ...photo, wall: 'r' }, 300),
    two = make({ ...photo, wall: 'r', lowPart: '000000' }, 300);
  const blacks = (g: typeof smoothOne) => {
    let c = 0;
    for (let i = 0; i < g.facadeData!.length; i += 4)
      if (g.facadeData![i]! > 0 && g.house![i]! + g.house![i + 1]! + g.house![i + 2]! < 0.001) c++;
    return c;
  };
  expect(blacks(two)).toBeGreaterThan(3);
  expect(blacks(smoothOne)).toBe(0);
  expect(Math.max(...two.pos.filter((_, i) => i % 3 === 1))).toBe(Math.max(...smoothOne.pos.filter((_, i) => i % 3 === 1)));
  expect(make({ ...photo, wall: 'r', traits: 'g' }, 0).idx.length).toBeGreaterThan(make({ ...photo, wall: 'r' }, 0).idx.length);
  expect(make({ ...photo, wall: 'odd' }, 300).pos.length).toBeGreaterThan(0);
});
/** True elevation of the ground line (v = 0) that the shader sees on the street wall, and height left for the groundFloor. */
const support = (g: ReturnType<typeof make>) => {
  const out: { y: number; high: number }[] = [];
  for (let i = 0; i < g.idx.length; i += 3) {
    const v = [0, 1, 2].map((k) => g.idx[i + k]!),
      z = v.map((k) => g.pos[k * 3 + 2]!);
    if (g.nor[v[0]! * 3 + 2]! > -0.99 || z.some((q) => Math.abs(q) > 0.001) || !g.facadeData![v[0]! * 4]) continue;
    const a = v.map((k) => [g.pos[k * 3 + 1]!, g.uv![k * 2 + 1]!] as const).sort((p, q) => p[0] - q[0]),
      [y0, v0] = a[0]!,
      [y1, v1] = a[2]!;
    if (v0 < 0 && v1 > 0) out.push({ y: y0 + ((0 - v0) * (y1 - y0)) / (v1 - v0), high: g.facadeData![v[0]! * 4 + 1]! });
  }
  return out;
};
test('the door sits level with the street in front of it, whether the house is stretched or not and on any slope', () => {
  for (const q of [undefined, 0.85, 1.2])
    for (const n of [2, 4, 7])
      for (const street of [-7, -3, -1.4, -0.5, 0, 0.4, 0.9, 2.2])
        for (const c of [
          {},
          { wall: 'r', lowPart: '884422' },
          { wall: 'r', traits: 't' },
          { wall: 'l', traits: 't', detailed: 1 as const },
        ]) {
          const m = new Houses();
          house(m, { ...base, year: 1970, ...c, n, ...(q ? { q } : {}) }, n, 0, 0, (_x, z) => (z < 1 ? 100 + street : 100), 20);
          const a = support(m.mesh()!);
          expect(a.length).toBeGreaterThan(0);
          for (const s of a) {
            expect(Math.abs(s.y - 100 - street)).toBeLessThan(0.06);
            expect(s.high).toBeGreaterThan(2.25);
            expect(s.high).toBeLessThan(7);
          }
        }
});
test('a single-storey house does not lose its door however much the street rises', () => {
  const m = new Houses();
  house(m, { ...base, n: 1 }, 1, 0, 0, (_x, z) => (z < 1 ? 103 : 100), 20);
  for (const s of support(m.mesh()!)) expect(s.high).toBeGreaterThan(2.25);
});
