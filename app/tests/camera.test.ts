import { expect, test } from 'vitest';
import { HEIGHTS, behind, clearUp, Drone, saveView, readView, levelOut, otherHeight, next } from '../src/valley/camera';

const bounds = (o: Record<string, string> = {}) => {
  const m = new Map(Object.entries(o));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const free = () => -Infinity,
  P = { x: 0, y: 100, z: 0, heading: 0 };
const passBy = (d: Drone, s: number, p = P, h: number | null = 15, f: (x: number, z: number) => number = free) => {
  let r = d.move(p, h, 1 / 30, f);
  for (let i = 1; i < s * 30; i++) r = d.move(p, h, 1 / 30, f);
  return r;
};

test('the view button cycles round and remembers the last one, including one saved earlier', () => {
  expect(next(next(next('after')))).toBe('after');
  expect([15, 35, 60, 110].map(otherHeight)).toEqual([35, 60, 110, 15]);
  expect(readView(bounds())).toEqual({ view: 'after', height: 15 });
  expect(readView(bounds({ 'valley.firstOne': 'true' })).view).toBe('firstOne');
  expect(readView(bounds({ 'valley.view': 'another', 'valley.height': '7' }))).toEqual({ view: 'after', height: 15 });
  const c = bounds({ 'valley.firstOne': 'true' });
  saveView({ view: 'drone', height: 60 }, c);
  expect(readView(c)).toEqual({ view: 'drone', height: 60 });
});
test('rises to each height, from behind, and comes back down', () => {
  for (const h of HEIGHTS) {
    const d = new Drone(),
      { eye } = passBy(d, 5, P, h);
    expect(eye.y).toBeCloseTo(100 + h, 0);
    expect(eye.z).toBeCloseTo(behind(h), 0);
    expect(d.outside).toBe(false);
    passBy(d, 5, P, null);
    expect(d.outside).toBe(true);
  }
});
test('in a hairpin it turns gradually, and after a jump it does not carry the turn over', () => {
  const d = new Drone();
  let a = passBy(d, 4).eye;
  for (let i = 0; i < 90; i++) {
    const b = d.move({ ...P, heading: Math.PI * 0.95 }, 15, 1 / 30, free).eye;
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(2);
    a = b;
  }
  const b = d.move({ ...P, x: 5000, heading: Math.PI / 2 }, 15, 1 / 30, free).eye;
  expect(b.x).toBeLessThan(5000 - 20);
  expect(Math.abs(b.z)).toBeLessThan(1);
});
test('rises to see the bike over a house, with a cap', () => {
  const house = (h: number) => (_x: number, z: number) => (z > 9 && z < 16 ? 100 + h : 100),
    y = (h: number) => passBy(new Drone(), 6, P, 15, (x, z) => clearUp(P, { x, z }, house(h))).eye.y;
  expect(y(3)).toBeCloseTo(115, 0);
  expect(y(12)).toBeGreaterThan(122);
  expect(y(80)).toBeLessThan(146);
});
test('on a slope the camera stays almost level, with a cap on steep ones', () => {
  const remains = (pct: number, firstOne = false) => pct - (100 * levelOut((pct / 100) * 14.6, 14.6, firstOne)) / 14.6; // % the camera follows
  expect(remains(0)).toBe(0);
  expect(Math.abs(remains(4))).toBeLessThan(0.4);
  expect(remains(8)).toBeLessThan(2.2);
  expect(remains(-8)).toBeCloseTo(-remains(8), 6);
  expect(remains(-16)).toBeLessThan(-7); // otherwise the bike drops down to the figures
  expect(remains(-10, true)).toBeLessThan(-5);
  expect(Math.abs(remains(3, true))).toBeLessThan(0.5); // without losing the handlebar
  for (let g = -20; g < 20; g++) expect(remains(g + 1)).toBeGreaterThanOrEqual(remains(g)); // a steeper climb never tilts less
});
