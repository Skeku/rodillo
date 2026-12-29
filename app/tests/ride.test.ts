import { afterEach, expect, test } from 'vitest';
import { setLang } from '../src/i18n';
import { saveSettings, readSettings } from '../src/workout/settings';
import { advanceBy, durationText } from '../src/workout/physics';
import { needle, wattsMargin, tone } from '../src/workout/target';
import { mountRoute } from '../src/route/route';
import { meta, real } from './madeUp';
import { DATA, saveDashboard, readDashboard, targetText } from '../src/widgets/dashboard';
import { one, whole, subsection, SegmentNotice, Countdown, datum, distance, clock, segmentRemaining } from '../src/widgets/texts';

afterEach(() => setLang('en'));
const T = [
  { start: 0, until: 1800, watts: 160 },
  { start: 1800, until: 3000, watts: 210 },
  { start: 3000, until: 4400, watts: 90 },
];
test('what remains of the segment is shown as time, and as metres if you are barely moving', () => {
  expect(segmentRemaining(T, 0, 36)).toEqual({ remains: '3:00', then_: 'then 210 W', watts: 210 });
  expect(segmentRemaining(T, 1450, 2)).toMatchObject({ remains: '350 m' });
  expect(segmentRemaining(T, 3000, 36)).toEqual({ remains: '2:20', then_: 'then the finish', watts: null });
  expect(segmentRemaining([], 0, 36).remains).toBe('');
});
test('the countdown and the notice say the same seconds', () => {
  for (const m of [1712, 1733, 1777, 1799]) {
    const s = new SegmentNotice().watch(T, m, 33)!.text.match(/\d+/)![0];
    expect(segmentRemaining(T, m, 33).remains).toBe(`0:${s.padStart(2, '0')}`);
  }
});
test('the needle changes colour where the figure does', () => {
  for (const o of [100, 165, 300]) {
    const m = wattsMargin(o);
    for (const v of [o, o + m, o - m, o + m + 1, o - 2 * m, o + 2 * m + 1]) {
      const g = Math.abs(needle(v, o));
      expect(g <= 27.001 ? 'okay' : g <= 54.001 ? 'middle' : 'badly').toBe(tone(v, o - m, o + m, m));
    }
  }
  expect([needle(0, 165), needle(900, 165), needle(165, 165)]).toEqual([-80, 80, 0]);
});
test('data shape and size: by default, large target; damaged data breaks nothing', () => {
  const m = new Map<string, string>(),
    bounds = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  expect(readDashboard(bounds)).toEqual({ shape: 'dial', sizeName: 3, mapView: true });
  saveDashboard({ shape: 'computer', sizeName: 1, mapView: false }, bounds);
  expect(readDashboard(bounds)).toEqual({ shape: 'computer', sizeName: 1, mapView: false });
  m.set('data.mapView', '?');
  m.set('data.sizeName', '9');
  m.set('data.shape', 'x');
  expect(readDashboard(bounds)).toEqual({ shape: 'dial', sizeName: 3, mapView: true });
});
test('the riding figures are written in the language of the moment', () => {
  const texts = () => [`${DATA}`.match(/<small>[^<]+/g)!.map((q) => q.slice(7)), targetText('dial', 165), targetText('computer', null)];
  expect(texts()).toEqual([['W', 'bpm', 'rpm', 'km/h', '%', 'to go', 'time'], 'target 165 W', 'Free Ride']);
  expect(`${DATA}`).toContain('>0.0<');
  setLang('es');
  expect(texts()).toEqual([['W', 'ppm', 'rpm', 'km/h', '%', 'quedan', 'tiempo'], 'objetivo 165 W', 'Libre']);
  expect(`${DATA}`).toContain('>0,0<');
});
test('the notice sounds once per change even if speed varies', () => {
  const a = new SegmentNotice();
  expect(a.watch(T, 1000, 36)).toBeNull();
  expect(a.watch(T, 1705, 36)).toEqual({ text: 'In 10 s, 210 W', isNew: true });
  expect(a.watch(T, 1710, 18)).toMatchObject({ isNew: false });
  expect(a.watch(T, 1790, 36)).toEqual({ text: 'In 1 s, 210 W', isNew: false });
  expect(a.watch(T, 1810, 36)).toBeNull();
  expect(a.watch(T, 2950, 36)).toMatchObject({ isNew: true });
  expect(a.watch(T, 4395, 36)).toBeNull();
  expect(a.watch(T, 1795, 0)).toBeNull();
});
test('with no data you see a gap, not a zero', () => {
  expect([datum(null), datum(undefined), datum(NaN), datum(0), datum(162.6)]).toEqual(['--', '--', '--', '0', '163']);
});
test('formats', () => {
  expect([distance(35900), distance(999), distance(994), distance(4)]).toEqual(['35.9 km', '1.0 km', '990 m', '0 m']);
  expect([one(-0.04), one(-5.3), whole(1248)]).toEqual(['0.0', '-5.3', '1,248']);
  expect([clock(0), clock(2050), clock(5400.9)]).toEqual(['0:00', '34:10', '1:30:00']);
  setLang('es');
  expect([distance(35900), distance(999), distance(994), one(-0.04), one(-5.3), whole(1248)]).toEqual([
    '35,9 km',
    '1,0 km',
    '990 m',
    '0,0',
    '-5,3',
    '1.248',
  ]);
  expect(segmentRemaining(T, 0, 36).then_).toBe('luego 210 W');
});
test('the colour changes past 10 % or 15 W, whichever is greater', () => {
  expect([subsection(114, 100), subsection(116, 100), subsection(84, 100), subsection(275, 300), subsection(269, 300)]).toEqual([
    '',
    'high',
    'lowPart',
    '',
    'lowPart',
  ]);
});
test('settings: saved values win, missing ones come from the ride and nothing goes out of range', () => {
  const m = new Map<string, string>(),
    bounds = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) },
    s = { ride: { date: '', ftp: 231, maxHeartRate: null, weight: 71.4 } };
  expect(readSettings(s, bounds)).toEqual({
    weight: 71,
    bike: 9,
    minimum: 90,
    adjustment: 0,
    ftp: 231,
    maxHeartRate: 185,
    ownItems: false,
  });
  saveSettings({ weight: 900 }, bounds);
  expect(readSettings(s, bounds)).toMatchObject({ weight: 150, ownItems: true });
  m.set('settings', '{broken');
  expect(readSettings(s, bounds).weight).toBe(71);
});
const FLAT_TABLE = (() => {
    const e = new Float32Array(3001 * 5);
    for (let i = 0; i <= 3000; i++) e.set([500, 100, 14000 - i * 2, 0, 6], i * 5);
    return mountRoute(meta({ extent: 6000 }), e, real());
  })(),
  BODY = { mass: 78, dragArea: 0.32 },
  fixed = (kmh: number) => (m: number, _v: number, until: number) => (until - m) / (kmh / 3.6);
test('right from the start it says how long it will take, and counts down second by second even if you speed up', () => {
  const c = new Countdown(),
    takesLong = (m: number, v: number, until: number) => durationText(FLAT_TABLE, () => 160, BODY, { m, v, until });
  let m = 0,
    v = 0,
    t = 0,
    firstOne: [number, number] | null = null,
    before: number | null = null;
  for (; m < 1800; t += 1 / 30) {
    v = advanceBy(v, 160, 0, BODY, 1 / 30);
    m += v / 30;
    const s = c.watch(T, m, v * 3.6, t, takesLong);
    if (s === null || m >= 1800) continue;
    firstOne ??= [t, s];
    const q = Math.round(s);
    if (before !== null) expect(before - q === 0 || before - q === 1, `${before} to ${q}`).toBe(true);
    before = q;
  }
  expect(Math.abs(firstOne![0] + firstOne![1] - t)).toBeLessThan(5);
  expect(before).toBeLessThanOrEqual(1);
});
test('on changing segment the countdown for the next one starts', () => {
  const c = new Countdown();
  c.watch(T, 1799, 24, 0, fixed(24));
  expect(c.watch(T, 1801, 24, 0.5, fixed(24))).toBeCloseTo(180, 0);
});
test('almost stopped, with no watt route or after a jump it does not carry over the old countdown', () => {
  const c = new Countdown();
  expect(c.watch([], 0, 30, 0, fixed(36))).toBeNull();
  c.watch(T, 0, 36, 0, fixed(36));
  expect(c.watch(T, 10, 1, 1, fixed(36))).toBeNull();
  expect(c.watch(T, 1000, 36, 2, fixed(36))).toBeCloseTo(80, 0);
  expect(c.watch(T, 1500, 36, 3, fixed(36))).toBeCloseTo(30, 0);
});
test('if you are slower than expected it corrects without jumps', () => {
  const c = new Countdown();
  let s = 0,
    m = 0;
  for (let i = 0; i < 30 * 170; i++) {
    m += 5 / 30;
    s = c.watch(T, m, 18, i / 30, i ? fixed(18) : fixed(20))!;
  }
  expect(Math.abs(s - (1800 - m) / 5)).toBeLessThan(2);
});
