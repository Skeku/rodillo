import { afterEach, expect, test } from 'vitest';
import { setLang } from '../src/i18n';
import { ValleyTest } from '../src/metrics/trial';
import { listItems, type Store } from '../src/metrics/log';

afterEach(() => setLang('en'));

const memory = () => {
  const m = new Map<string, string>();
  const a: Store = {
    save: async (n, t) => {
      m.set(n, t);
    },
    read: async (n) => m.get(n) ?? '',
    names: async () => [...m.keys()],
    share: async () => {},
  };
  return { a, read: () => JSON.parse([...m.values()][0]!) };
};
const environment = async () => ({ thermal: 'fair', battery: 0.7, scale: 1.25 });
async function rollOn(p: ValleyTest, minutes: number, ms = 1000 / 30, clock?: { t: number }) {
  for (let s = 0; s < minutes * 60; s++) {
    for (let i = 0; i < 30; i++) p.videoFrame(ms);
    if (clock) clock.t += 1000;
    await p.tick();
  }
}

test('at 90 minutes it closes on its own with its verdict', async () => {
  const { a, read } = memory(),
    r = { t: 0 },
    p = new ValleyTest(a, environment, () => r.t);
  await rollOn(p, 89, undefined, r);
  expect(p.finished).toBe(false);
  await rollOn(p, 2, undefined, r);
  expect(p.finished).toBe(true);
  expect(p.result).toEqual({ passes: true, reasons: [] });
  expect(read()).toMatchObject({ closedShut: true, kind: 'valley' });
  expect(read().content.blocks).toHaveLength(90);
  expect(read().content.blocks[0]).toMatchObject({ thermal: 'fair', battery: 0.7 });
});
test('if the app closes at minute 70, what was measured is saved as an interrupted benchmark', async () => {
  const { a, read } = memory(),
    r = { t: 0 };
  await rollOn(new ValleyTest(a, environment, () => r.t), 70.5, undefined, r);
  expect((await listItems(a))[0]).toMatchObject({ closedShut: false, minutes: 70 });
  expect(read().content.blocks).toHaveLength(70);
});
test('time off screen adds no minutes', async () => {
  const { a } = memory(),
    r = { t: 0 },
    p = new ValleyTest(a, environment, () => r.t);
  await rollOn(p, 1, undefined, r);
  p.gap('background');
  r.t += 600_000;
  p.videoFrame(600_000);
  await p.tick();
  await rollOn(p, 1, undefined, r);
  expect(p.minutes).toBeCloseTo(2, 1);
});
test('ending early closes it as not passed', async () => {
  const { a } = memory(),
    r = { t: 0 },
    p = new ValleyTest(a, environment, () => r.t);
  await rollOn(p, 3, undefined, r);
  await p.end();
  expect(p.result!.passes).toBe(false);
  expect((await listItems(a))[0]!.closedShut).toBe(true);
});

test('if the graphics context is lost the benchmark cannot pass', async () => {
  const { a, read } = memory(),
    r = { t: 0 },
    p = new ValleyTest(a, environment, () => r.t);
  await rollOn(p, 5, undefined, r);
  p.failNow('The iPad cut off the graphics');
  await rollOn(p, 86, undefined, r);
  expect(p.result).toEqual({ passes: false, reasons: ['The iPad cut off the graphics'] });
  expect(read().content.result.passes).toBe(false);
});
test('if the final save fails it is retried and not treated as finished', async () => {
  const { a } = memory(),
    r = { t: 0 },
    p = new ValleyTest(a, environment, () => r.t);
  await rollOn(p, 89.5, undefined, r);
  const okay = a.save;
  a.save = async () => {
    throw new Error('full');
  };
  await rollOn(p, 1, undefined, r).catch(() => {});
  expect(p.finished).toBe(false);
  a.save = okay;
  await rollOn(p, 1, undefined, r);
  expect(p.finished).toBe(true);
});
test('the summary says how long it lasted, the worst heat and the battery used', async () => {
  const { a } = memory(),
    r = { t: 0 };
  let m = 0;
  const heat = ['nominal', 'fair', 'serious', 'fair'];
  const p = new ValleyTest(
    a,
    async () => ({ thermal: heat[m]!, battery: 0.9 - 0.02 * m++, scale: 1.25 }),
    () => r.t,
  );
  expect(p.summary()).toBe('');
  await rollOn(p, 4, undefined, r);
  expect(p.summary()).toBe(
    '4 minutes. Battery: from 90% to 84%. Peak heat: high. Dropped frames: 0.0%. 95% of frames took 33.3 ms at most.',
  );
  setLang('es');
  expect(p.summary()).toBe(
    '4 minutos. Batería: del 90 % al 84 %. Calor máximo: alto. Imágenes perdidas: 0,0 %. El 95 % tardó como mucho 33,3 ms.',
  );
});
