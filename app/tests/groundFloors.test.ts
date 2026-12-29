import { expect, test } from 'vitest';
import { command } from '../src/valley/backgrounds.json';
import { groundFloors, hangers, depthOf, TRADE, SHOP_CODE, TRADES, grille, distribute } from '../src/world/groundFloors';
import { house, Houses, type Edificio } from '../src/world/houses';
import { rngAt, number_, type Roadway } from '../src/world/build';
import { DECAL, pave } from '../src/world/pavement';

const rng = (n: number) => rngAt(n * 13.7, n * 3.1, 5);
type M = NonNullable<ReturnType<Houses['mesh']>>;
/** Triangles whose face doesn't point where their normal says. */
const reversed = (m: { pos: Float32Array; nor: Float32Array; idx: Uint32Array }) => {
  let badly = 0;
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [...m.pos.slice(m.idx[i + k]! * 3, m.idx[i + k]! * 3 + 3)]) as [number[], number[], number[]],
      u = b.map((v, k) => v - a[k]!),
      w = c.map((v, k) => v - a[k]!),
      n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!],
      o = m.idx[i]! * 3;
    if (Math.hypot(...n) > 1e-5 && n[0]! * m.nor[o]! + n[1]! * m.nor[o + 1]! + n[2]! * m.nor[o + 2]! <= 0) badly++;
  }
  return badly;
};

test('ground floors cover the whole wall, with no gaps or overlaps', () => {
  for (let i = 0; i < 400; i++) {
    const r = rng(i),
      l = 1.8 + r() * 40,
      n = Array.from({ length: Math.floor(r() * 6) }, () => ({ u: r() * l, w: 1.6 + r() * 3.6, g: TRADE[Math.floor(r() * 8)]! as string })),
      h = distribute(l, n, r);
    expect(h[0]!.u0).toBeCloseTo(0, 6);
    expect(h.at(-1)!.u1).toBeCloseTo(l, 6);
    h.forEach((q, k) => {
      expect(q.u1 - q.u0).toBeGreaterThan(0.01);
      if (k) expect(q.u0).toBeCloseTo(h[k - 1]!.u1, 6);
    });
    expect(h.filter((q) => q.g === 'doorway').length).toBeLessThan(2);
  }
});
test('each business has its premises where its sign is, and an unknown trade is a shop', () => {
  const h = distribute(
    20,
    [
      { u: 4, w: 3, g: 'bar' },
      { u: 13, w: 2, g: 'odd' },
    ],
    rng(1),
  );
  expect(h.filter((q) => q.real).map((q) => q.g)).toEqual(['bar', 'shop']);
  expect(h.find((q) => q.g === 'bar')!.u0).toBeLessThan(4);
  expect(h.find((q) => q.g === 'bar')!.u1).toBeGreaterThan(4);
  expect(h.some((q) => q.g === 'doorway')).toBe(true);
});
test('awnings, crosses, window bars and downpipes face outward', () => {
  for (const [a, b] of [
    [
      [0, 0],
      [18, 0],
    ],
    [
      [3, 9],
      [-4, -8],
    ],
  ] as [[number, number], [number, number]][]) {
    const m = new Houses(),
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = 0; i < 25; i++)
      groundFloors(
        m,
        a,
        b,
        98,
        103.4,
        [1, 1, 1],
        0,
        distribute(
          l,
          TRADE.slice(0, 8)
            .slice(i % 8)
            .map((g, k) => ({ u: 3 + k * 4.4, w: 3, g })),
          rng(i),
        ),
        () => 100,
      );
    hangers(m, a, b, 103.4, 112, 4, 2.9, 3, rng(3), () => 100);
    grille(m, a, b, 1, 3.5, 104, 0.9, 1);
    expect(reversed(m.mesh()!)).toBe(0);
  }
});
test('a house without detail does not change; with detail it gets its premises and weighs almost the same from far away', () => {
  const base: Edificio = {
      id: 'x',
      house: 5,
      footprint: [
        [0, 0],
        [14, 0],
        [14, 10],
        [0, 10],
      ],
      sides: 'clll',
      n: 4,
      usage: 'dwelling',
      year: 1970,
      elevation: 100,
      wall: 'r',
      color: 'dddddd',
      traits: 'bt',
    },
    make = (e: Partial<Edificio>) => {
      const m = new Houses();
      house(m, { ...base, ...e }, 4, 0, 0, () => 100, 5);
      return m.mesh() as M;
    },
    codes = (m: M) => new Set([...m.facadeData!].filter((_, i) => i % 4 === 3).map((v) => Math.floor(v)));
  expect(Math.max(...codes(make({})))).toBeLessThan(SHOP_CODE);
  const d = make({
    detailed: 1,
    shopUnits: [
      { p: [5, -0.13], w: 3, g: 'bar' },
      { p: [5, 40], w: 3, g: 'bank' },
    ],
  });
  expect(codes(d).has(SHOP_CODE + TRADE.indexOf('bar'))).toBe(true);
  expect(codes(d).has(SHOP_CODE + TRADE.indexOf('bank'))).toBe(false); // the other wall's one, no
  expect(
    codes(make({ sides: 'clll', detailed: 1, shopUnits: [{ p: [14.13, 5], w: 3, g: 'bank' }] })).has(SHOP_CODE + TRADE.indexOf('bank')),
  ).toBe(true); // on one side, if it has a sign
  expect(d.basic! - make({}).basic!).toBeLessThan(60);
  expect(reversed(d)).toBe(0);
  expect(make({ detailed: 1 })).toEqual(make({ detailed: 1 }));
});
test('detailed ground sits flush with the street, faces up and stays within its segment', () => {
  const n = 60,
    p = Array.from({ length: n }, (_, i) => [i * 5, 100 + i * 0.2, 40] as [number, number, number]),
    c: Roadway = {
      id: 'a',
      kind: 'tertiary',
      width: 6,
      bridge: false,
      tunnel: false,
      s: 0,
      points: p,
      right: '3'.repeat(n),
      left: '7'.repeat(n),
      detailed: '1'.repeat(30) + '0'.repeat(30),
    },
    m = pave([{ c, p }], [[20, 45]], rngAt)!;
  const category = new Set([...m.house!].filter((_, i) => i % 4 === 0));
  for (const k of Object.values(DECAL)) expect(category.has(k)).toBe(true);
  expect(reversed(m)).toBe(0);
  for (let i = 0; i < m.pos.length; i += 3) {
    const s = m.pos[i + 1]! - 100 - m.pos[i]! * 0.04;
    expect(s).toBeGreaterThan(0.005);
    expect(s).toBeLessThan(0.18);
    expect(m.pos[i]!).toBeLessThan(29 * 5 + 0.01);
  }
  const without = pave([{ c, p, sidewalk: { 1: Array(n).fill(false) as boolean[], [-1]: Array(n).fill(false) as boolean[] } }], [], rngAt)!,
    what = new Set([...without.house!].filter((_, i) => i % 4 === 0));
  expect(what.has(DECAL.cover)).toBe(true);
  for (const k of [DECAL.manhole, DECAL.leaves, DECAL.drain]) expect(what.has(k)).toBe(false); // where the sidewalk isn't drawn, no sidewalk at all
  expect(pave([{ c: { ...c, detailed: undefined as unknown as string }, p }], [], rngAt)).toBeUndefined();
});
test('each trade has its backdrops, contiguous in the texture, and none is left over', () => {
  const used = new Set<string>();
  for (const [k, { backgrounds }] of Object.entries(TRADES)) {
    backgrounds.forEach((f, i) => {
      expect(command).toContain(f);
      expect(command.indexOf(f)).toBe(command.indexOf(backgrounds[0]!) + i);
      used.add(f);
    });
    expect(depthOf(k) >> 5).toBe(backgrounds.length);
    if (backgrounds.length) expect(command[depthOf(k) & 31]).toBe(backgrounds[0]);
  }
  expect([...used].sort()).toEqual([...command].sort());
  expect(command.length).toBeLessThanOrEqual(32);
  expect(depthOf('odd')).toBe(depthOf('shop'));
  expect(depthOf('bank')).toBe(0);
});
test('the Catastro doorway goes in its place, with its number, and no second one is invented on the same house', () => {
  const e: Edificio = {
      id: 'x',
      house: 5,
      footprint: [
        [0, 0],
        [14, 0],
        [14, 10],
        [0, 10],
      ],
      sides: 'cccl',
      n: 4,
      usage: 'dwelling',
      year: 1970,
      elevation: 100,
      wall: 'r',
      traits: 't',
      detailed: 1,
      shopUnits: [{ p: [9, 0], w: 1.5, g: 'doorway', n: '12' }],
    },
    m = new Houses();
  house(m, e, 4, 0, 0, () => 100, 5);
  expect(m.plates).toHaveLength(1);
  const [q] = m.plates;
  expect(q!.num).toBe(12);
  expect(Math.abs(q!.p[0] - 9)).toBeLessThan(1.1);
  expect(q!.p[2]).toBeCloseTo(-0.02, 5);
  expect(q!.n[1]).toBeCloseTo(-1, 5);
  const v = m.mesh()!,
    doorways = new Set<string>();
  v.facadeData!.forEach((_, i) => {
    if (i % 4 === 3 && Math.floor(v.facadeData![i]!) === SHOP_CODE + TRADE.indexOf('doorway')) doorways.add(String(v.facadeData![i]));
  });
  expect(doorways.size).toBe(1);
  const n = number_(m.plates)!;
  expect(reversed({ pos: n.pos, nor: n.nor, idx: n.idx })).toBe(0);
  expect(n.uv![0]).toBeCloseTo(12 / 16, 6); // head-on, the first corner is the left one
  expect(n.pos[0]!).toBeGreaterThan(n.pos[3]!); // the facade faces -z: the viewer's left is +x
  const cottage = new Houses();
  house(cottage, { ...e, n: 2, traits: 'w', shopUnits: [{ p: [9, 0], w: 1.5, g: 'doorway', n: '300' }] }, 2, 0, 0, () => 100, 5);
  expect(cottage.plates).toHaveLength(0);
});
