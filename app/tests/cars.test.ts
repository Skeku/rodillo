import { readFileSync } from 'node:fs';
import { Box3, InstancedMesh, Matrix4, Texture, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { openMeshes, Cars, pick, recessed, type Card } from '../src/world/cars';

const from = (f: string) => new URL(`../public/cars/${f}`, import.meta.url),
  cards = JSON.parse(new TextDecoder().decode(readFileSync(from('cars.json')))) as Card[],
  raw = readFileSync(from('cars.bin')),
  meshes = openMeshes(cards, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);

test('every car is the size of a real one and sits on the ground, at all three levels', () => {
  meshes.forEach((n, i) =>
    n.forEach((g, k) => {
      const c = new Box3().setFromBufferAttribute(g.getAttribute('position') as never),
        t = c.getSize(new Vector3()),
        name = `${cards[i]!.name} ${k}`;
      expect(t.z, name).toBeGreaterThan(3.4);
      expect(t.z, name).toBeLessThan(6.1);
      expect(t.x, name).toBeGreaterThan(1.5);
      expect(t.x, name).toBeLessThan(2.2);
      expect(Math.abs(c.min.y), name).toBeLessThan(0.12);
      expect(Math.abs(c.min.x + c.max.x), name).toBeLessThan(0.12);
    }),
  );
});
test('detail drops with distance: some streets have over a hundred cars', () => {
  for (const [a, b, c] of meshes) {
    const n = [a!, b!, c!].map((g) => g.index!.count / 3);
    expect(n[0]).toBeLessThanOrEqual(7100);
    expect(n[1]).toBeLessThanOrEqual(4900);
    expect(n[2]).toBeLessThanOrEqual(600);
  }
});
test('indices point to vertices that exist and there are four classes', () => {
  for (const g of meshes.flat()) {
    const n = g.getAttribute('position').count;
    expect(Math.max(...g.index!.array)).toBeLessThan(n);
    for (const c of g.getAttribute('aClass').array) expect([0, 1, 2, 3]).toContain(c);
  }
});
test('every model appears and the same car always comes out identical', () => {
  const v = Array.from({ length: 1000 }, (_, k) => pick(cards, k, 9));
  expect(new Set(v.map((x) => x.model)).size).toBe(cards.length);
  expect(pick(cards, 421, 9)).toEqual(pick(cards, 421, 9));
  expect(v.filter((x) => x.color === 0xe4e4e1).length).toBeGreaterThan(200);
});
test('the large van only goes where it fits', () => {
  const f = cards.findIndex((x) => x.name === 'van');
  for (let k = 0; k < 1000; k++) expect(pick(cards, k, 5).model).not.toBe(f);
});
test('a car inside a house is not drawn; one close to the wall is', () => {
  const house = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ] as [number, number][];
  expect(recessed({ p: [-1.5, 0, 5], r: 90 }, [house])).toBe(true);
  expect(recessed({ p: [-1.5, 0, 5], r: 0 }, [house])).toBe(false);
  expect(recessed({ p: [-3, 0, 5], r: 90 }, [house])).toBe(false);
});
const mount = () =>
  new Cars(
    { cards, meshes, photos: cards.map(() => new Texture()), far: new Texture() },
    {
      uBackground: { value: 0 },
      uNoise: { value: new Texture() },
      uShade: { value: new Texture() },
      uSide: { value: null as never },
      uTime: { value: 0 },
    },
    null,
  );
const spots = (c: Cars) => c.group.children.filter((o) => o.name === 'cars' && o.visible).map((o) => o as InstancedMesh);
test('a car faces its heading and follows the slope of the street', () => {
  const c = mount();
  c.put(
    '0_0',
    [
      { t: 'car', p: [100, 5, 100], r: 90, k: 3 },
      { t: 'streetLamp', p: [0, 0, 0], r: 0 },
    ],
    (x) => x * 0.1,
  );
  c.refresh(new Vector3(90, 7, 100), new Vector3(110, 6, 100));
  const v = spots(c);
  expect(v.length).toBe(1);
  expect(v[0]!.count).toBe(1);
  const m = new Matrix4();
  v[0]!.getMatrixAt(0, m);
  const d = new Vector3(0, 0, -1).transformDirection(m);
  expect(d.x).toBeGreaterThan(0.98);
  expect(d.y).toBeCloseTo(0.0995, 2);
  c.remove('0_0');
  c.refresh(new Vector3(90, 7, 100), new Vector3(110, 6, 100));
  expect(spots(c).length).toBe(0);
});
test('a 400-car parking lot fits, and the distant ones have less detail', () => {
  const c = mount();
  c.put(
    '0_0',
    Array.from({ length: 400 }, (_, i) => ({
      t: 'car',
      p: [(i % 20) * 6, 0, -Math.floor(i / 20) * 6] as [number, number, number],
      r: 0,
      k: i * 7,
    })),
    () => 0,
  );
  c.refresh(new Vector3(60, 2, 10), new Vector3(60, 1, -10));
  const v = spots(c);
  expect(v.reduce((s, o) => s + o.count, 0)).toBe(400);
  const tri = v.reduce((s, o) => s + (o.count * o.geometry.index!.count) / 3, 0);
  expect(tri).toBeLessThan(700_000);
});
