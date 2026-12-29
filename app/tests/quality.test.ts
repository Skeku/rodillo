import { beforeEach, expect, test } from 'vitest';
import { Quality, STAIRS, preference } from '../src/metrics/quality';
let t = 0,
  c: Quality;
beforeEach(() => {
  t = 0;
  c = new Quality('auto', () => t);
  t = 10_000;
});
const rollOn = (s: number, ms: (i: number) => number) => {
  let n = 0;
  for (let i = 0; i < s * 30; i++) {
    t += 33;
    if (c.image(ms(i))) n++;
  }
  return n;
};
test('a single jerk changes nothing', () => {
  expect(rollOn(60, (i) => (i % 40 ? 33 : 200))).toBe(0);
});
test('if it runs slow persistently it steps down, and if that does not help it undoes it', () => {
  let worst = 0;
  for (let i = 0; i < 3000; i++) {
    t += 50;
    c.image(50);
    worst = Math.max(worst, c.stair);
  }
  expect(worst).toBe(1);
  expect(c.stair).toBe(0);
});
test('if stepping down helps, it stays down', () => {
  for (let i = 0; i < 6000; i++) {
    t += 33;
    c.image(c.stair ? 33 : 50);
  }
  expect(c.stair).toBe(1);
});
test('with heat or low battery it drops one level at a time', () => {
  expect(c.environment('serious', 0.8)).toBe(true);
  expect(c.environment('serious', 0.8)).toBe(false);
  t += 61_000;
  expect(c.environment('nominal', 0.1)).toBe(true);
  expect(c.stair).toBe(2);
});
test('it does not step up until 5 minutes after cooling down', () => {
  c.environment('serious', 0.8);
  t += 1000;
  for (let i = 0; i < 9; i++) {
    t += 30_000;
    expect(c.environment('nominal', 0.8)).toBe(false);
  }
  t += 60_000;
  expect(c.environment('nominal', 0.8)).toBe(true);
  expect(c.stair).toBe(0);
});
test('set by hand it does not act', () => {
  for (const m of ['raised', 'descends'] as const) {
    c = new Quality(m, () => t);
    const e = c.stair;
    expect(rollOn(60, () => 80)).toBe(0);
    expect(c.environment('critical', 0.01)).toBe(false);
    expect(c.stair).toBe(e);
  }
  expect(c.current.sharpness).toBe(0.85);
});
test('what was lowered for slowness does not come back up on its own every 5 minutes', () => {
  for (let i = 0; i < 3000; i++) {
    t += 33;
    c.image(c.stair ? 33 : 50);
  }
  expect(c.stair).toBe(1);
  for (let i = 0; i < 40; i++) {
    t += 30_000;
    expect(c.environment('nominal', 0.9)).toBe(false);
  }
  expect(c.stair).toBe(1);
});
test('Ultra only if chosen; with heat it drops to Alta and comes back when it cools down', () => {
  expect(new Quality('auto', () => t).current.ultra).toBe(false);
  expect(new Quality('raised', () => t).current.ultra).toBe(false);
  c = new Quality('ultra', () => t);
  expect(c.current.ultra).toBe(true);
  t += 61_000;
  expect(c.environment('serious', 0.8)).toBe(true);
  expect(c.current).toBe(STAIRS[0]);
  t += 1000;
  c.environment('nominal', 0.8);
  t += 301_000;
  expect(c.environment('nominal', 0.8)).toBe(true);
  expect(c.current.ultra).toBe(true);
});
test('a saved quality that does not exist means automatic', () => {
  expect(preference({ getItem: () => 'x' })).toBe('auto');
  expect(preference({ getItem: () => 'ultra' })).toBe('ultra');
});
