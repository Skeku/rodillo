import { Mesh, Scene, Vector3, InstancedMesh } from 'three';
import { expect, test } from 'vitest';
import { onTheWay, formUp, keepGoing, Train } from '../src/world/train';
import { createMotorbike } from '../src/valley/motorbike';
import type { Commons } from '../src/valley/light';

type P3 = [number, number, number];
const line = (x0: number, z0: number, x1: number, z1: number, n = 20): { points: P3[] } => ({
  points: Array.from({ length: n + 1 }, (_, i): P3 => [x0 + ((x1 - x0) * i) / n, 50, z0 + ((z1 - z0) * i) / n]),
});
const shared = {
  uBackground: { value: 0 },
  uNoise: { value: null },
  uShade: { value: null },
  uSide: { value: null },
  uTime: { value: 0 },
} as unknown as Commons;

test('joins the pieces even if they come reversed, and at a junction goes straight on', () => {
  const v = [line(0, 0, 0, 500), line(0, 1000, 0, 500), line(0, 1000, 0, 1500), line(0, 1000, 400, 1200)],
    c = keepGoing(v, 20, 250, 200)!;
  expect(c.extent).toBeCloseTo(1500, 0);
  expect(c.p.every(([x]) => Math.abs(x) < 0.01)).toBe(true);
  for (let i = 1; i < c.s.length; i++) expect(c.s[i]!).toBeGreaterThan(c.s[i - 1]!);
  expect(keepGoing(v, 5000, 0, 200)).toBeNull();
  expect(keepGoing([], 0, 0, 200)).toBeNull();
});
test('a track closed in a loop is not walked forever', () => {
  const v = [line(0, 0, 100, 0), line(100, 0, 100, 5), line(100, 5, 0, 5), line(0, 5, 0, 0)];
  expect(keepGoing(v, 0, 0, 50)!.extent).toBeLessThan(230);
});
test('beyond the ends it continues straight', () => {
  const c = keepGoing([line(0, 0, 0, 500)], 0, 0, 50)!,
    a = onTheWay(c, -10, new Vector3()),
    b = onTheWay(c, 510, new Vector3());
  expect(Math.abs(a.z - b.z)).toBeCloseTo(520, 3);
});
test('the carriages are coupled, without overlapping', () => {
  for (const travels of [true, false]) {
    const f = formUp(travels, () => 0.8);
    for (let i = 1; i < f.parts.length; i++) expect(f.parts[i]!.en - f.parts[i - 1]!.en).toBeGreaterThan(12);
    expect(f.extent).toBeGreaterThan(100);
    expect(f.parts.length).toBeLessThanOrEqual(14);
  }
});
test('goes past in full, appears gradually and then leaves', () => {
  const t = new Train(
    shared,
    () => [line(0, 0, 0, 1500, 300)],
    () => 0.3,
  );
  new Scene().add(t.group);
  let near = Infinity,
    steps = 0,
    seen = false;
  for (let i = 0; i < 4000; i++) {
    t.move(new Vector3(30, 50, 700), { x: 30, z: 700 }, 0.05);
    if (t.happening) {
      steps++;
      near = Math.min(near, t.near);
      for (const o of t.group.children as InstancedMesh[])
        if (o.visible) {
          seen = true;
          expect(o.count).toBeLessThanOrEqual(14);
          expect(Array.from(o.instanceMatrix.array).every(Number.isFinite)).toBe(true);
        }
    } else if (seen) break;
  }
  expect(seen).toBe(true);
  expect(near).toBeLessThan(31);
  expect(steps * 0.05).toBeGreaterThan(50);
  expect(t.happening).toBe(false);
  expect(t.group.visible).toBe(false);
  t.closeUp();
});
test('with no track nearby there is no train', () => {
  const t = new Train(
    shared,
    () => [],
    () => 0.3,
  );
  for (let i = 0; i < 2000; i++) t.move(new Vector3(), { x: 0, z: 0 }, 0.05);
  expect(t.happening).toBe(false);
});
test('the train and motorbike parts have no impossible faces and are not too heavy', () => {
  const t = new Train(
      shared,
      () => [line(0, 0, 0, 1500, 300)],
      () => 0.9,
    ),
    g = [new Mesh(createMotorbike(0xff0000, 0xffffff)).geometry];
  for (let i = 0; i < 9000; i++) t.move(new Vector3(), { x: 0, z: 700 }, 0.05);
  for (const o of t.group.children as InstancedMesh[]) g.push(o.geometry);
  expect(g.length).toBeGreaterThan(3);
  for (const q of g) {
    const p = q.getAttribute('position'),
      n = q.getAttribute('normal');
    expect((q.index?.count ?? p.count) / 3).toBeLessThan(16000);
    for (let i = 0; i < n.count; i++) {
      const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      if (!(l > 0.9 && l < 1.1)) throw new Error(`normal ${l}`);
    }
  }
});
