import { beforeEach, expect, test } from 'vitest';
import { Session } from '../src/trainer/trainer';
import { Simulated } from '../src/trainer/simulated';
import { Guided, STEPS } from '../src/trainer/guided';

let t = 0,
  r: Simulated,
  s: Session,
  g: Guided;
const idle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const ticks = async (n: number) => {
  for (let i = 0; i < n; i++) {
    t += 1000;
    await s.tick();
    await idle();
    await g.tick();
  }
};
beforeEach(async () => {
  t = 0;
  r = new Simulated(() => t);
  s = new Session(r, () => t);
  await s.connect();
  g = new Guided(s);
});
const from = (id: string) => g.report().steps.find((p) => p.id === id)!;

test('the steps run in the expected order', () => {
  expect(STEPS.map((p) => p.id)).toEqual(['warm', 'w100', 'w150', 'w200', 'p0', 'p3', 'p6', 'cut', 'two-apps']);
});
test('measures the average of the last 60 s and how long it takes to settle', async () => {
  await ticks(61 + 121 + 121);
  expect(from('w150')).toMatchObject({ state: 'done', passes: true });
  expect(Math.abs(from('w150').average! - 150)).toBeLessThan(3);
  expect(from('w150').stable!).toBeGreaterThan(3);
  expect(from('w150').stable!).toBeLessThan(25);
});
test('the countdown stops if you are not pedalling', async () => {
  r.pedaling = false;
  await ticks(200);
  expect(g.step.id).toBe('warm');
  expect(g.still).toBe(true);
  r.pedaling = true;
  await ticks(62);
  expect(g.step.id).toBe('w100');
});
test('a rejected step is marked as failed and the test carries on', async () => {
  await ticks(61);
  expect(g.step.id).toBe('w100');
  r.refuse = false;
  await ticks(119);
  r.refuse = true;
  while (g.step.id !== 'w200') await ticks(1);
  r.refuse = false;
  await ticks(5);
  expect(from('w150')).toMatchObject({ state: 'failedStep', passes: false });
  expect(from('w150').reason).toBe('The trainer did not accept the command');
  expect(g.step.id).toBe('w200');
});
test('a step can be skipped', async () => {
  g.skip();
  await ticks(1);
  expect(from('warm').state).toBe('skipped');
  expect(g.step.id).toBe('w100');
});
test('the dropout is considered done once it disconnects and comes back', async () => {
  while (g.step.id !== 'cut') {
    g.skip();
    await ticks(1);
  }
  r.absent = true;
  r.fall();
  await ticks(8);
  expect(g.step.id).toBe('cut');
  r.absent = false;
  await ticks(4);
  expect(from('cut')).toMatchObject({ state: 'done', passes: true });
  expect(g.step.id).toBe('two-apps');
});
test('on finishing it releases the trainer and summarises', async () => {
  while (!g.finished) {
    g.skip();
    await ticks(1);
  }
  expect(s.confirmed).toEqual({ kind: 'gradient', value: 0 });
  expect(g.report().steps).toHaveLength(9);
  expect(g.report().complete).toBe(true);
});

test('a slope step the trainer never answered is not accepted', async () => {
  while (g.step.id !== 'p3') {
    g.skip();
    await ticks(1);
  }
  r.hush = true;
  while (g.step.id === 'p3') await ticks(1);
  expect(from('p3')).toMatchObject({ passes: false, reason: 'The trainer is not responding' });
});
