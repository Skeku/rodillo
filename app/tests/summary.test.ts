import { expect, test } from 'vitest';
import { fitCrc, writeFit } from '../src/workout/fit';
import type { SavedSession } from '../src/workout/saved';
import { summarize } from '../src/workout/summary';
import { climbsDone } from '../src/workout/climbs';

const m = (t: number, w: number | null, obj: number | null = 160, ppm: number | null = 140) => ({
  t,
  m: t * 7,
  done: t * 7,
  w,
  obj,
  rpm: 88,
  ppm,
  kmh: 25.2,
});
const g = (samples: SavedSession['samples'], c: Partial<SavedSession> = {}): SavedSession => ({
  version: 1,
  id: 'session-x',
  route: 'abc123',
  name: 'Test',
  startPoint: '2026-12-25T10:00:00.000Z',
  mode: { kind: 'erg', intensity: 100 },
  settings: { weight: 75, bike: 9, minimum: 90, adjustment: 0, ftp: 200, maxHeartRate: 190 },
  m: 0,
  seconds: samples.at(-1)?.t ?? 0,
  done: samples.at(-1)?.done ?? 0,
  climbed: 12,
  samples,
  jumpList: [],
  closedShut: true,
  ...c,
});
const seg = (n: number, f: (t: number) => ReturnType<typeof m>) => Array.from({ length: n }, (_, i) => f(i + 1));
test('averages, work, zones and compliance', () => {
  const r = summarize(g(seg(100, (t) => m(t, t <= 50 ? 160 : 200, t <= 50 ? 160 : 170))));
  expect(r).toMatchObject({
    watts: 180,
    maxWatts: 200,
    kj: 18,
    heartRate: 140,
    maxHr: 140,
    cadence: 88,
    distance: 700,
    kmh: expect.closeTo(25.2),
  });
  expect(r.zones).toEqual([0, 0, 50, 50, 0, 0, 0]);
  expect(r.compliance).toBeCloseTo(0.5, 1);
});
test('without heart rate, without a target or with 0 seconds it invents no figures', () => {
  expect(summarize(g(seg(20, (t) => m(t, 150, null, null))))).toMatchObject({ heartRate: null, maxHr: null, compliance: null });
  const r = summarize(g([]));
  expect(r).toMatchObject({ watts: null, kmh: 0, kj: 0, compliance: null });
  expect(JSON.stringify(r)).not.toContain('NaN');
});

/** Minimal reader: messages by global number with their raw fields. */
function read(b: Uint8Array) {
  const d = new DataView(b.buffer),
    n = d.getUint32(4, true),
    defs = new Map<number, [number, [number, number][]]>(),
    out: { g: number; c: Record<number, number> }[] = [];
  let i = 14;
  while (i < 14 + n) {
    const h = b[i++]!;
    if (h & 0x40) {
      const k = b[i + 4]!;
      defs.set(h & 15, [d.getUint16(i + 2, true), Array.from({ length: k }, (_, j) => [b[i + 5 + j * 3]!, b[i + 6 + j * 3]!])]);
      i += 5 + k * 3;
      continue;
    }
    const [gl, cs] = defs.get(h & 15)!,
      c: Record<number, number> = {};
    for (const [num, size] of cs) {
      const v = size === 4 ? d.getUint32(i, true) : size === 2 ? d.getUint16(i, true) : b[i]!;
      if (v !== [0, 0xff, 0xffff, 0, 0xffffffff][size]) c[num] = v;
      i += size;
    }
    out.push({ g: gl, c });
  }
  return out;
}
test('the FIT is valid, virtual cycling, with no coordinates and with the stops inside', () => {
  const x = g(
      seg(30, (t) => ({ ...m(t, t === 5 ? null : 150 + t), done: t === 20 ? 10 : t * 7 })),
      { stops: [{ t: 10, duration: 60 }] },
    ),
    b = writeFit(x);
  expect(fitCrc(b)).toBe(0);
  expect(fitCrc(b.subarray(0, 14))).toBe(0);
  const l = read(b),
    from = (k: number) => l.filter((q) => q.g === k).map((q) => q.c),
    r = from(20);
  expect(r).toHaveLength(30);
  expect(r.map((q) => q[7])).toEqual(x.samples.map((q) => q.w ?? undefined));
  expect(r.every((q, i) => !i || (q[5]! >= r[i - 1]![5]! && q[253]! > r[i - 1]![253]!))).toBe(true);
  expect(r.some((q) => 0 in q || 1 in q)).toBe(false);
  expect(r[10]![253]! - r[9]![253]!).toBe(61);
  expect(from(18)).toEqual([expect.objectContaining({ 5: 2, 6: 58, 7: 90_000, 8: 30_000, 9: 21_000, 22: 12 })]);
  expect(from(21).map((q) => q[1])).toEqual([0, 4, 0, 4]);
  expect(from(0)[0]![4]! + 631065600).toBe(Date.parse(x.startPoint) / 1000);
  expect(from(34)).toHaveLength(1);
});
test('coming back from a pause does not count as a failure, and a still cool-down does not lower the average', () => {
  const f = seg(120, (t) => m(t, t > 60 && t < 70 ? 100 : 160));
  expect(summarize(g(f)).compliance).toBeLessThan(0.9);
  expect(summarize(g(f, { stops: [{ t: 60, duration: 30 }] })).compliance).toBe(1);
  expect(summarize(g([...seg(100, (t) => m(t, 160)), ...seg(300, (t) => ({ ...m(100 + t, 90), done: 700, kmh: 0 }))])).kmh).toBeCloseTo(
    25.2,
  );
});
test('each climb done in full shows its time, its watts and what you gain on your best', () => {
  const slopes = [
      { start: 1000, until: 2400, climbGain: 84, average: 6 },
      { start: 5000, until: 6000, climbGain: 50, average: 5 },
    ],
    a = (v: number, w: number, until: number) =>
      g(Array.from({ length: Math.floor(until / v) }, (_, i) => ({ ...m(i + 1, w), m: (i + 1) * v, done: (i + 1) * v })));
  const [q, ...plusSign] = climbsDone(slopes, a(4, 210, 3000), [a(3.5, 190, 3000), a(3.8, 200, 2000)]);
  expect(plusSign).toEqual([]); // the second one was never completed, and the one left halfway doesn't count as best either
  expect(q!.seconds).toBeCloseTo(350, -1);
  expect(q!.watts).toBe(210);
  expect(q!.metersPerHour).toBeCloseTo((84 / 350) * 3600, -2);
  expect(q!.wins).toBeCloseTo(50, -1);
  expect(climbsDone(slopes, a(4, 210, 3000), [])[0]!.wins).toBeNull();
  const jumps = a(4, 210, 3000);
  jumps.jumpList = [{ t: 300, from: 1200, to: 2000 }];
  expect(climbsDone(slopes, { ...jumps, samples: jumps.samples.filter((x) => x.m < 1200 || x.m > 2000) }, [])).toEqual([]); // the one that was partly skipped, no
});
test('a climb done twice counts the better one, even if reached by a jump or ending at the finish', () => {
  const q = [{ start: 1000, until: 2400, climbGain: 84, average: 6 }],
    from = (a: number, b: number, v: number, t0: number) =>
      Array.from({ length: Math.floor((b - a) / v) }, (_, i) => ({ ...m(t0 + i + 1, 200), m: a + (i + 1) * v }));
  const single = from(10000, 10200, 4, 0),
    two = [...single, ...from(900, 2600, 4, 60)];
  expect(climbsDone(q, g(two), [])[0]!.seconds).toBeCloseTo(350, -1);
  const three = [...two, ...from(900, 2600, 5, 900)];
  expect(climbsDone(q, g(three), [])[0]!.seconds).toBeCloseTo(280, -1);
  expect(climbsDone(q, g(from(500, 2396, 4, 0)), [])).toHaveLength(1);
  expect(climbsDone(q, g(from(1300, 2600, 4, 0)), [])).toEqual([]);
});
