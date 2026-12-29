import { afterEach, expect, test } from 'vitest';
import { setLang } from '../src/i18n';
import { selectable, pick, Ghost, ghostText } from '../src/workout/ghost';
import type { SavedSession } from '../src/workout/saved';
import { atFoot, climbNotice, locale, upcoming, climbList } from '../src/workout/climbs';
import { route } from './madeUp';

afterEach(() => setLang('en'));
const g = (v: number, c: Partial<SavedSession> = {}): SavedSession => ({
  version: 1,
  id: 's',
  route: 'abc123',
  name: '',
  startPoint: '2026-12-01',
  mode: { kind: 'erg', intensity: 100 },
  settings: { weight: 75, bike: 9, minimum: 90, adjustment: 0, ftp: 200, maxHeartRate: 190 },
  m: 1000,
  seconds: 1000 / v,
  done: 1000,
  climbed: 0,
  jumpList: [],
  closedShut: true,
  samples: Array.from({ length: Math.ceil(1000 / v) + 1 }, (_, t) => ({
    t,
    m: Math.min(1000, t * v),
    done: 0,
    w: 1,
    obj: 1,
    rpm: 1,
    ppm: 1,
    kmh: 1,
  })),
  ...c,
});
test('goes where the other session went and draws level after a jump', () => {
  const f = new Ghost(pick(route(), [g(5)], 'latest')!, 1000);
  expect(f.meterAt(20)).toBeCloseTo(100, 0);
  expect(f.difference(150, 20)).toEqual({ seconds: expect.closeTo(10), meters: expect.closeTo(50, 0) });
  expect(f.difference(50, 20).seconds).toBeCloseTo(-10);
  f.align(600, 20);
  expect(f.difference(600, 20).seconds).toBeCloseTo(0);
  expect(f.meterAt(30)).toBeCloseTo(650, 0);
  expect(f.meterAt(9999)).toBeCloseTo(1000, 0);
});
test('best and last come only from complete sessions of this route', () => {
  const r = route(),
    badOne = [
      g(9, { closedShut: false }),
      g(9, { route: 'another' }),
      g(9, { simulatedOne: true }),
      g(9, { done: 500 }),
      g(9, { jumpList: [{ t: 1, from: 0, to: 9 }] }),
    ];
  expect(selectable(r, badOne)).toEqual(['ride']);
  expect(selectable({ ...r, real: null }, [])).toEqual([]);
  const v = [g(6, { startPoint: '2026-12-02' }), g(4, { startPoint: '2026-12-03' }), ...badOne];
  expect(selectable(r, v)).toEqual(['ride', 'latest', 'best']);
  expect(new Ghost(pick(r, v, 'best')!, 1000).meterAt(50)).toBeCloseTo(300, 0);
  expect(new Ghost(pick(r, v, 'latest')!, 1000).meterAt(50)).toBeCloseTo(200, 0);
});
test('gap texts', () => {
  expect(ghostText({ seconds: 12.2, meters: 85 })).toBe('12 s ahead, 85 m');
  expect(ghostText({ seconds: -75, meters: -1240 })).toBe('1:15 behind, 1.2 km');
  expect(ghostText({ seconds: 0.2, meters: 1 })).toBe('Level');
  setLang('es');
  expect(ghostText({ seconds: 12.2, meters: 85 })).toBe('12 s por delante, 85 m');
  expect(ghostText({ seconds: -75, meters: -1240 })).toBe('1:15 por detrás, 1,2 km');
  expect(ghostText({ seconds: 0.2, meters: 1 })).toBe('A la par');
});
const profile = (y: (m: number) => number, extent = 6000) => {
  const r = route({ extent, step: 10 }),
    centerline = new Float32Array((extent / 10 + 1) * 5);
  for (let i = 0; i * 10 <= extent; i++) centerline.set([i * 10, y(i * 10), 0, 0, 6], i * 5);
  return { ...r, centerline };
};
test('only climbs of 500 m at 3 % count, and near-consecutive ones are merged', () => {
  const ramp = (a: number, b: number, p: number) => (m: number) => (Math.min(b, Math.max(a, m)) - a) * p;
  expect(climbList(profile(ramp(1000, 1400, 0.06)))).toEqual([]);
  expect(climbList(profile(ramp(1000, 3000, 0.022)))).toEqual([]);
  const single = climbList(profile(ramp(1000, 2000, 0.05)));
  expect(single).toHaveLength(1);
  expect(single[0]).toMatchObject({ start: 1000, until: 2000, average: expect.closeTo(5, 0) });
  const f = ramp(1000, 1500, 0.06),
    h = ramp(1650, 2300, 0.06);
  expect(climbList(profile((m) => f(m) + h(m)))).toHaveLength(1);
  const k = ramp(1900, 2600, 0.06);
  expect(climbList(profile((m) => f(m) + k(m)))).toHaveLength(2);
});
test('the next village is the one coming up in the direction of travel', () => {
  const r = route({
    references: [
      { m: 0, kind: 'village', name: 'Upper Village' },
      { m: 300, kind: 'milestone', name: '9' },
      { m: 400, kind: 'village', name: 'Lower Village' },
      { m: 800, kind: 'village', name: 'Upper Village' },
    ],
  });
  expect(upcoming(r, 100)!.name).toBe('Lower Village');
  expect(upcoming(r, 500)!.name).toBe('Upper Village');
  expect(upcoming(r, 900)).toBeNull();
  expect(locale(r, 500)).toBe('Lower Village');
});
test('warns about the climb a kilometre ahead, and stays quiet at the start', () => {
  const s = [{ start: 3000, until: 9200, climbGain: 310, average: 5 }];
  expect(climbNotice(s, 1500)).toBe('');
  expect(climbNotice(s, 2200)).toBe('Climb in 800 m: 6.2 km at 5.0%');
  setLang('es');
  expect(climbNotice(s, 2200)).toBe('Subida en 800 m: 6,2 km al 5,0 %');
  expect(climbNotice(s, 2975)).toBe('');
  expect(climbNotice(s, 9500)).toBe('');
});
test('at the foot of the big climbs: two at most, in route order and with 200 m to get going', () => {
  const q = (start: number, extent: number, average: number) => ({
    start,
    until: start + extent,
    average,
    climbGain: (extent * average) / 100,
  });
  expect(atFoot([q(1000, 900, 5), q(8000, 2000, 5), q(15000, 6000, 6), q(30000, 4000, 7)]).map((x) => x.m)).toEqual([14800, 29800]);
  expect(atFoot([q(1000, 900, 5)])).toEqual([]);
  expect(atFoot([q(100, 5000, 6)])).toEqual([]); // starts uphill: you already set off from there
});
test('a long climb with a short flat is a single one', () => {
  const ramp = (a: number, b: number, p: number) => (m: number) => (Math.min(b, Math.max(a, m)) - a) * p,
    a = ramp(1000, 7500, 0.06),
    b = ramp(7850, 9300, 0.06),
    u = climbList(profile((m) => a(m) + b(m), 10000));
  expect(u).toHaveLength(1);
  expect(u[0]!.until).toBeGreaterThan(9200);
  const descends = ramp(7500, 7850, -0.08);
  expect(climbList(profile((m) => a(m) + descends(m) + b(m), 10000))).toHaveLength(2); // if it really goes down, there are two
});
