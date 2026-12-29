import { expect, test } from 'vitest';
import { tilt, Posture, type Effort } from '../src/valley/posture';
import { force } from '../src/valley/wind';

const base: Effort = { kmh: 26, watts: 150, rpm: 85, gradient: 1, ftp: 212 },
  runOn = (p: Posture, s: number, e: Partial<Effort>) => {
    let u = { foot: 0, aero: 0 },
      changeSet = 0,
      before = -1;
    for (let i = 0; i < s * 10; i++) {
      u = p.watch({ ...base, ...e }, 0.1);
      if (before >= 0 && u.foot !== before) changeSet++;
      before = u.foot;
    }
    return { ...u, changeSet };
  };
test('riding normally the rider stays seated', () => {
  expect(runOn(new Posture(), 300, {})).toEqual({ foot: 0, aero: 0, changeSet: 0 });
});
test('on a hard slope the rider stands up, and stays standing no more than 25 s', () => {
  const p = new Posture(),
    duration = { gradient: 8, watts: 260, kmh: 13, rpm: 65 };
  expect(runOn(p, 10, duration).foot).toBe(1);
  expect(runOn(p, 20, duration).foot).toBe(0);
  expect(runOn(p, 25, duration).foot).toBe(1);
});
test('a watt spike does not make the rider stand, a surge does, for at least 8 s', () => {
  const p = new Posture();
  runOn(p, 20, {});
  expect(runOn(p, 1, { watts: 500 }).foot).toBe(0);
  runOn(p, 10, {});
  expect(runOn(p, 6, { watts: 420 }).foot).toBe(1);
  expect(runOn(p, 1, {}).foot).toBe(1);
  expect(runOn(p, 12, {}).foot).toBe(0);
});
test('with jittery watts the rider does not keep bobbing up and down', () => {
  const p = new Posture();
  let n = 0,
    before = 0;
  for (let i = 0; i < 6000; i++) {
    const u = p.watch({ ...base, gradient: 6, kmh: 14, watts: 190 + 60 * Math.sin(i / 7) }, 0.1);
    if (u.foot !== before) n++;
    before = u.foot;
  }
  expect(n).toBeLessThan(32);
});
test('at good speed the rider tucks, without flickering at the threshold', () => {
  const p = new Posture();
  expect(runOn(p, 5, { kmh: 40 }).aero).toBe(1);
  expect(runOn(p, 10, { kmh: 34 }).aero).toBe(1);
  expect(runOn(p, 10, { kmh: 27 }).aero).toBe(0);
  expect(runOn(new Posture(), 5, { kmh: 45, rpm: 0, watts: 0 })).toMatchObject({ aero: 1, foot: 0 });
});
test('leans into the curve, without overdoing it', () => {
  expect(tilt(30, 0)).toBe(0);
  expect(tilt(30, 0.02)).toBeCloseTo(0.14, 1);
  expect(tilt(30, -0.02)).toBeLessThan(0);
  expect(tilt(80, 0.1)).toBe(0.32);
});
test('wind appears from 34 km/h', () => {
  expect(force(30)).toBe(0);
  expect(force(43)).toBeCloseTo(0.5);
  expect(force(70)).toBe(1);
});
test('after a pause the rider starts seated, even after stopping while standing', () => {
  const p = new Posture();
  expect(runOn(p, 6, { gradient: 8, watts: 260, kmh: 13, rpm: 65 }).foot).toBe(1);
  expect(p.release()).toEqual({ foot: 0, aero: 0 });
  expect(runOn(p, 10, { kmh: 6, watts: 60, rpm: 60 })).toEqual({ foot: 0, aero: 0, changeSet: 0 });
});
