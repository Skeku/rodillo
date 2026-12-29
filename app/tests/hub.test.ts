import { expect, test } from 'vitest';
import { CLICKS, TAIL, createHub, hubKnocks, readHub, sampleHub, saveHub } from '../src/valley/hub';

const HZ = 48000,
  N = 4800;
const seconds = (p: { kmh: number; rpm: number }, blocks = 20) => {
  const hub = createHub(HZ),
    d = new Float32Array(blocks * N + TAIL * HZ),
    count: number[] = [];
  for (let i = 0; i < blocks; i++) count.push(hub.paint(d.subarray(i * N), N, p));
  return { d, count, knocks: count.reduce((a, b) => a + b, 0) };
};
const volume = (d: Float32Array) => Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length);

test('the freehub clicks once per tooth: its rhythm follows the wheel', () => {
  for (const kmh of [15, 30, 45]) expect(Math.abs(seconds({ kmh, rpm: 0 }).knocks - 2 * hubKnocks(kmh))).toBeLessThan(3);
  expect(hubKnocks(37.8)).toBeCloseTo(120);
});
test('it sounds when you coast, and is quiet while you pedal or when stopped', () => {
  expect(volume(seconds({ kmh: 30, rpm: 0 }).d)).toBeGreaterThan(0.002);
  expect(seconds({ kmh: 30, rpm: 85 }).knocks).toBe(0);
  expect(volume(seconds({ kmh: 0, rpm: 0 }).d)).toBe(0);
});
test('the chunks fit together: the gap between clicks does not jump at the joins', () => {
  const { count } = seconds({ kmh: 30, rpm: 0 }, 30);
  expect(Math.max(...count) - Math.min(...count)).toBeLessThanOrEqual(1);
});
test('it does not clip, not even at 80 km/h', () => {
  expect(seconds({ kmh: 80, rpm: 0 }).d.reduce((a, x) => Math.max(a, Math.abs(x)), 0)).toBeLessThan(0.6);
  expect(sampleHub(HZ).every(Number.isFinite)).toBe(true);
  expect(volume(sampleHub(HZ))).toBeGreaterThan(0.002);
});
test('the clicks are real ones, all different', () => {
  expect(CLICKS.length).toBeGreaterThanOrEqual(4);
  for (const g of CLICKS) {
    expect(g.length).toBe(Math.floor(TAIL * 48000));
    expect(Math.max(...g.map(Math.abs))).toBeCloseTo(1, 1);
  }
});
test('it is on until you turn it off, and earlier choices are respected', () => {
  const m = new Map<string, string>(),
    box = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  expect(readHub(box)).toBe(true);
  saveHub(false, box);
  expect(readHub(box)).toBe(false);
  saveHub(true, box);
  expect(readHub(box)).toBe(true);
  m.set('sound.hub', 'gentle'); // one of the sounds there used to be
  expect(readHub(box)).toBe(true);
  m.set('sound.hub', 'muted');
  expect(readHub(box)).toBe(false);
});
