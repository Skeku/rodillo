import { expect, test } from 'vitest';
import { Loader, GAPS, plan } from '../src/world/loader';
import { corner, SIDE } from '../src/world/build';
import { FIELDS, mountRoute, type Route } from '../src/route/route';
import { meta } from './madeUp';

/** 12 km diagonally across a 12 km frame, there and back, and all the chunks of the area. */
function longOne(): Route {
  const n = 6001,
    e = new Float32Array(n * FIELDS),
    chunks: string[] = [];
  for (let i = 0; i < n; i++) {
    const m = i * 2,
      k = m < 6000 ? m : 12000 - m;
    e.set([2000 + k * 0.8, 100, 2000 + k * 0.6 + 300 * Math.sin(k / 400), 0, 6], i * FIELDS);
  }
  for (let c = 0; c < 24; c++) for (let f = 0; f < 24; f++) chunks.push(`${c}_${f}`);
  return mountRoute(meta({ extent: 12000, chunks, frame: { width: 12000, high: 12000, side: 500 } }), e, null);
}
const idle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

test('there are never two chunks in the same window slot', async () => {
  const r = longOne(),
    spots = new Set<string>(),
    c = new Loader(r, async (k) => k, {
      put(k) {
        const h = (q: string) => {
          const [x, z] = corner(q);
          return `${(x / SIDE) % GAPS},${(z / SIDE) % GAPS}`;
        };
        for (const o of spots) expect(h(o)).not.toBe(h(k));
        spots.add(k);
      },
      remove(k) {
        spots.delete(k);
      },
    });
  await c.goTo(0);
  for (let m = 0; m <= 12000; m += 20) {
    c.advanceBy(m);
    await idle();
  }
  expect(c.lateCount).toBe(0);
  expect(spots.size).toBeLessThanOrEqual(64);
  c.closeUp();
  expect(spots.size).toBe(0);
});
test('nearby first and then what lies ahead', () => {
  const { load } = plan(longOne(), 1000, new Set()),
    side = (k: string) => {
      const [x, z] = corner(k);
      return x + z;
    };
  const firsts = load.slice(0, 9).map(side),
    lastOnes = load.slice(-9).map(side),
    average = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  expect(average(firsts)).toBeGreaterThan(average(lastOnes)); // the ride heads southeast
});
test('a chunk that fails is requested again and afterwards does not stop the ride', async () => {
  const r = longOne(),
    requests: string[] = [],
    c = new Loader(
      r,
      async (k) => {
        requests.push(k);
        if (k === '4_4') throw new Error('broken');
        return k;
      },
      { put() {}, remove() {} },
    );
  await c.goTo(0);
  for (let i = 0; i < 40; i++) {
    c.advanceBy(0);
    await idle();
  }
  expect(requests.filter((k) => k === '4_4')).toHaveLength(2);
  expect(c.pending).toBe(0);
});
test('whatever arrives once it is already behind is discarded', async () => {
  const r = longOne(),
    releases: (() => void)[] = [],
    spots: string[] = [],
    c = new Loader(r, (k) => new Promise<string>((ok) => releases.push(() => ok(k))), {
      put(k) {
        spots.push(k);
      },
      remove() {},
    });
  void c.goTo(0);
  c.advanceBy(5500);
  releases.splice(0, 3).forEach((f) => f());
  await idle();
  expect(spots).toEqual([]);
});
test('counts the ones that arrive late, once each', async () => {
  const c = new Loader(longOne(), () => new Promise<string>(() => {}), { put() {}, remove() {} });
  c.advanceBy(0);
  const n = c.lateCount;
  expect(n).toBeGreaterThan(0);
  c.advanceBy(1);
  expect(c.lateCount).toBe(n);
});
