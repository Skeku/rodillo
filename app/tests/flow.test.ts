import { expect, test } from 'vitest';
import { MARGIN, NODES, SIDE, STEP } from '../src/world/build';
import { along, refine, ribbonFlow, sheetFlow, shoreline } from '../src/world/flow';

/** A straight river 40 m wide that crosses two chunks from west to east and drops 1 %, except for a flat pool from `pool` on. */
const pool = 700,
  level = (x: number) => 200 - 0.01 * Math.min(x, pool);
function chunk(x0: number) {
  const v: number[] = [],
    i: number[] = [],
    n = SIDE / 4;
  for (let k = 0; k <= n; k++) for (const z of [230, 270]) v.push(k * 4, level(x0 + k * 4), z);
  for (let k = 0; k < n; k++) i.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  const heights = new Uint16Array(NODES * NODES);
  for (let f = 0; f < NODES; f++)
    for (let c = 0; c < NODES; c++) {
      const x = x0 + (c - MARGIN) * STEP,
        z = (f - MARGIN) * STEP,
        hollow = x > 300 && x < 330 ? 1.5 : 0;
      heights[f * NODES + c] = Math.round((Math.abs(z - 250) <= 20 ? level(x) - 0.7 - hollow : level(x) + 1.5) * 100 - 18000);
    }
  const shore = shoreline(v, i),
    sheet = refine(v, i, shore);
  return { v, i, shore, sheet, flow: sheetFlow(sheet.v, shore, { heights, base: 180 }) };
}
const area = (v: number[], i: number[]) => {
  let a = 0;
  for (let k = 0; k < i.length; k += 3) {
    const [p, q, r] = [i[k]! * 3, i[k + 1]! * 3, i[k + 2]! * 3];
    a += ((v[q + 2]! - v[p + 2]!) * (v[r]! - v[p]!) - (v[q]! - v[p]!) * (v[r + 2]! - v[p + 2]!)) / 2;
  }
  return a;
};

test('the sheet gains points in the middle, covers the same and opens no crack', () => {
  const { v, i, shore, sheet } = chunk(0);
  expect(area(sheet.v, sheet.i)).toBeCloseTo(area(v, i), 3);
  expect(shoreline(sheet.v, sheet.i)).toHaveLength(shore.length);
  let middle = 0;
  for (let k = 0; k < sheet.v.length; k += 3) if (Math.abs(sheet.v[k + 2]! - 250) < 1) middle++;
  expect(middle).toBeGreaterThan(80);
  expect(sheet.i.length).toBeLessThan(i.length * 8);
});

test('the water runs downhill along its banks, a hollow in the bed does not turn it, and the pool follows', () => {
  for (const x0 of [0, SIDE]) {
    const { sheet, flow } = chunk(x0);
    for (let k = 0; k < flow.length; k += 3) {
      const x = sheet.v[k]!;
      if (x < 26 || x > SIDE - 26) continue;
      expect(flow[k]!).toBeGreaterThan(0.2);
      expect(Math.abs(flow[k + 1]!)).toBeLessThan(0.1 * flow[k]!);
      if (x0 + x < pool - 50) expect(flow[k]!).toBeCloseTo(1.4, 1);
      if (x0 + x > pool + 50) expect(flow[k]!).toBeLessThan(0.6);
    }
  }
});

test('both sides of a seam get the same water', () => {
  const [a, b] = [chunk(0), chunk(SIDE)],
    at = ({ sheet, flow }: typeof a, x: number) =>
      new Map(flow.flatMap((_, k) => (k % 3 || sheet.v[k] !== x ? [] : [[sheet.v[k + 2]!, flow.slice(k, k + 3)] as const]))),
    left = at(a, SIDE),
    right = at(b, 0);
  let seen = 0;
  for (const [z, f] of left) {
    const g = right.get(z);
    if (!g) continue;
    seen++;
    f.forEach((q, k) => expect(g[k]).toBeCloseTo(q, 6));
  }
  expect(seen).toBeGreaterThan(1);
});

test('the shore distance grows from the waterline to the middle', () => {
  const { sheet, flow } = chunk(0);
  for (let k = 0; k < flow.length; k += 3) {
    if (sheet.v[k]! < 25 || sheet.v[k]! > SIDE - 25) continue;
    expect(flow[k + 2]!).toBeCloseTo(20 - Math.abs(sheet.v[k + 2]! - 250) - 5.8, 3);
  }
});

test('opposite banks agree on their direction, and a ribbon runs along its line', () => {
  const [x, z] = along([[0, 0, 100, 100], [140, 100, 40, 0]], 60, 45);
  expect(Math.abs(x - z)).toBeLessThan(0.01);
  const f = ribbonFlow([[0, 10, 0], [0, 9.5, 10], [0, 9, 20]], 6);
  expect(f).toHaveLength(3 * 3 * 3);
  expect(f[0]).toBeCloseTo(0);
  expect(f[1]).toBeGreaterThan(1);
  expect(f[5]).toBeGreaterThan(f[2]!);
});
