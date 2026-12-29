import { afterEach, expect, test } from 'vitest';
import { setLang } from '../src/i18n';
import { Meter, verdict, type Block } from '../src/metrics/meter';

afterEach(() => setLang('en'));

const extra = { thermal: 'nominal', battery: 0.8, scale: 1.25 };
const block = (minute: number, p95 = 34, dropped = 0): Block => ({ minute, n: 1800, p50: 33.4, p95, dropped, ...extra });
const hours = (n: number) => Array.from({ length: n }, (_, i) => block(i + 1));

test('90 stable minutes pass', () => {
  expect(verdict(hours(90), 90)).toEqual({ passes: true, reasons: [] });
});
test('a high p95 in the last 10 minutes fails and says which', () => {
  const b = hours(90);
  b[87] = block(88, 37);
  const v = verdict(b, 90);
  expect(v.passes).toBe(false);
  expect(v.reasons).toEqual(['Minute 88: 95% of frames take up to 37.0 ms']);
  setLang('es');
  expect(verdict(b, 90).reasons).toEqual(['Minuto 88: el 95 % de las imágenes tarda hasta 37,0 ms']);
});
test('one bad minute at the start does not cause a failure', () => {
  const b = hours(90);
  b[19] = block(20, 40);
  expect(verdict(b, 90).passes).toBe(true);
});
test('losing 1 % of frames at the end fails', () => {
  const b = hours(90);
  for (let i = 80; i < 90; i++) b[i] = block(i + 1, 34, 18);
  expect(verdict(b, 90).reasons).toEqual(['1.0% of frames are dropped at the end']);
  setLang('es');
  expect(verdict(b, 90).reasons).toEqual(['Se pierde el 1,0 % de las imágenes al final']);
});
test('a short benchmark fails', () => {
  expect(verdict(hours(70), 70).reasons).toEqual(['The test ended before 90 minutes']);
});
test('each minute summarises its frames', () => {
  const m = new Meter();
  for (let i = 0; i < 95; i++) m.videoFrame(33);
  for (let i = 0; i < 5; i++) m.videoFrame(50);
  expect(m.closeMinute(extra)).toEqual({ minute: 1, n: 100, p50: 33, p95: 50, dropped: 5, ...extra });
  m.videoFrame(33);
  expect(m.closeMinute(extra)).toMatchObject({ minute: 2, n: 1, dropped: 0 });
});
test('time in the background does not count as a slow frame and is logged', () => {
  const m = new Meter();
  m.videoFrame(33);
  m.gap('background');
  m.videoFrame(40000);
  m.videoFrame(33);
  expect(m.closeMinute(extra)).toMatchObject({ n: 2, p95: 33, dropped: 0 });
  expect(m.gaps).toEqual([{ minute: 1, reason: 'background' }]);
});
test('a minute with no frames does not break the summary', () => {
  expect(new Meter().closeMinute(extra)).toMatchObject({ n: 0, p50: 0, p95: 0 });
});
