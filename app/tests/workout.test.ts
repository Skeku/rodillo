// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { setLang } from '../src/i18n';
import {
  short,
  STOCK,
  fromRecipe,
  expectedMean,
  recipeName,
  otherTime,
  stepAt,
  RECIPE,
  total,
  stepWatts,
  workoutName,
  type Workout,
} from '../src/workout/workout';
import { Workouts } from '../src/workout/workouts';
import { ZWO_NOTICE, readZwo } from '../src/workout/zwo';

afterEach(() => setLang('en'));
const A = { ftp: 200, minimum: 90, adjustment: 0 },
  zwo = (body: string, head = '<name>Test</name><sportType>bike</sportType>') =>
    `<workout_file>${head}<workout>${body}</workout></workout_file>`;
test('the built-in ones last as long as they say and no block asks for anything absurd', () => {
  expect(STOCK.map((e) => total(e) / 60)).toEqual([40, 60, 59, 56, 42, 39]);
  expect(new Set(STOCK.map((e) => e.id)).size).toBe(6);
  for (const e of STOCK)
    for (const p of e.steps) {
      expect(p.duration).toBeGreaterThanOrEqual(30);
      expect(p.from!).toBeGreaterThanOrEqual(0.45);
      expect(p.to!).toBeLessThanOrEqual(1.25);
    }
});
test('which block is up, including its boundaries', () => {
  const e = {
    steps: [
      { duration: 60, from: 0.5, to: 1 },
      { duration: 30, from: 1.2, to: 1.2 },
    ],
  };
  expect(stepAt(e, 0)).toMatchObject({ i: 0, remaining: 60, next: e.steps[1] });
  expect(stepAt(e, 59.9)!.i).toBe(0);
  expect(stepAt(e, 60)).toMatchObject({ i: 1, goes: 0, next: null });
  expect(stepAt(e, 90)).toBeNull();
  expect(stepAt({ steps: [] }, 0)).toBeNull();
});
test('watts: ramp, intensity, minimum, adjustment and 700 cap', () => {
  const r = { duration: 60, from: 0.5, to: 1 };
  expect([0, 0.5, 1].map((k) => stepWatts(r, k, 100, A))).toEqual([100, 150, 200]);
  expect(stepWatts(r, 1, 110, A)).toBe(220);
  expect(stepWatts(r, 0, 50, A)).toBe(90);
  expect(stepWatts(r, 1, 100, { ...A, adjustment: 5 })).toBe(210);
  expect(stepWatts({ duration: 5, from: 3, to: 3 }, 0, 100, A)).toBe(600);
  expect(stepWatts({ duration: 5, from: 9, to: 9 }, 0, 100, A)).toBe(700);
  expect(stepWatts({ duration: 5, from: 250, to: 250, w: true }, 0, 100, A)).toBe(250);
  expect(stepWatts({ duration: 5, from: null, to: null }, 0, 100, A)).toBeNull();
  expect(
    expectedMean(
      {
        steps: [
          { duration: 60, from: 1, to: 1 },
          { duration: 60, from: null, to: null },
        ],
      },
      100,
      A,
    ),
  ).toBe(160);
});
test('the recipe gives a warm-up, intervals with no final rest and a cool-down', () => {
  const p = fromRecipe(RECIPE);
  expect(p).toHaveLength(1 + 4 + 3 + 1);
  expect(total({ steps: p })).toBe(600 + 4 * 480 + 3 * 180 + 300);
  expect(recipeName(RECIPE)).toBe('4 x 8 min at 100%');
  setLang('es');
  expect(recipeName(RECIPE)).toBe('4 x 8 min al 100 %');
  expect(fromRecipe({ ...RECIPE, warm: 0, calm: 0, timesCount: 1 })).toEqual([{ duration: 480, from: 1, to: 1 }]);
  expect(fromRecipe({ ...RECIPE, rest: 0 })).toHaveLength(6);
  expect([short(30), short(90), short(720)]).toEqual(['30 s', '1:30', '12 min']);
  expect([otherTime(60, 1), otherTime(60, -1), otherTime(10, -1, 10), otherTime(3600, 1), otherTime(100, 1)]).toEqual([
    75, 45, 10, 3600, 120,
  ]);
});
test('built-in and automatic names follow the language; typed ones do not change', async () => {
  const own = (name: string): Workout => ({ id: 'p1', name, steps: fromRecipe(RECIPE), recipe: RECIPE }),
    saved = JSON.parse(JSON.stringify(STOCK[1])) as Workout;
  expect([saved.name, workoutName(own('4 x 8 min al 100 %')), workoutName(own('Fondo'))]).toEqual([
    'Endurance',
    '4 x 8 min at 100%',
    'Fondo',
  ]);
  setLang('es');
  expect([workoutName(saved), workoutName(own('4 x 8 min at 100%')), workoutName(own('Fondo'))]).toEqual([
    'Fondo',
    '4 x 8 min al 100 %',
    'Fondo',
  ]);
  const c = bounds(),
    e = new Workouts(c);
  await e.importFile(zwo('<SteadyState Duration="60" Power="1"/>', ''), '');
  expect((await e.listItems())[0]!.name).toBe('Entreno');
  setLang('en');
  await e.save(own('Tuesday'));
  expect((await e.listItems()).map((q) => q.name)).toEqual(['Tuesday', 'Workout']);
});
test('.zwo: every block type', () => {
  const e = readZwo(
    zwo(
      '<Warmup Duration="600" PowerLow="0.25" PowerHigh="0.75"/><SteadyState Duration="60" Power="0.9" Cadence="95"><textevent timeoffset="5" message="Come on"/></SteadyState><IntervalsT Repeat="2" OnDuration="30" OffDuration="15" OnPower="1.2" OffPower=".5" Cadence="100" CadenceResting="85"/><FreeRide Duration="120" FlatRoad="1"/><MaxEffort Duration="10"/><Cooldown Duration="300" PowerLow="0.7" PowerHigh="0.3"/><textevent message="x"/>',
    ),
    'a.zwo',
  );
  expect(e.name).toBe('Test');
  expect(e.steps).toEqual([
    { duration: 600, from: 0.25, to: 0.75 },
    { duration: 60, from: 0.9, to: 0.9, rpm: 95 },
    { duration: 30, from: 1.2, to: 1.2, rpm: 100 },
    { duration: 15, from: 0.5, to: 0.5, rpm: 85 },
    { duration: 30, from: 1.2, to: 1.2, rpm: 100 },
    { duration: 15, from: 0.5, to: 0.5, rpm: 85 },
    { duration: 120, from: null, to: null },
    { duration: 10, from: null, to: null },
    { duration: 300, from: 0.7, to: 0.3 },
  ]);
});
test('.zwo: standalone watts, own FTP, zones, old formats and sloppy files', () => {
  expect(readZwo(zwo('<SteadyState Duration="30" Power="200"/>')).steps).toEqual([{ duration: 30, from: 200, to: 200, w: true }]);
  expect(readZwo(zwo('<SteadyState Duration="30" Power="1.5"/>', '<ftpOverride>100</ftpOverride>')).steps[0]).toEqual({
    duration: 30,
    from: 150,
    to: 150,
    w: true,
  });
  expect(readZwo(zwo('<SteadyState Duration="30" Zone="2"/>')).steps[0]!.from).toBe(0.65);
  expect(
    readZwo(
      zwo(
        '<IntervalsT Repeat="1" OnDuration="60" OffDuration="60" PowerOnLow="1" PowerOnHigh="1.2" PowerOffLow="0.4" PowerOffHigh="0.6"/>',
      ),
    ).steps.map((p) => p.from),
  ).toEqual([1.1, 0.5]);
  const s = readZwo(`\uFEFF<?xml version="1.0"?>\n${zwo('<SteadyState Duration="30,4" Power="0,8"/>', '<name>Intervals &  more</name>')}`);
  expect(s.name).toBe('Intervals & more');
  expect(s.steps).toEqual([{ duration: 30, from: 0.8, to: 0.8 }]);
  expect(readZwo(zwo('<SteadyState Duration="30" Power="0.8"/>', ''), 'My intervals.zwo').name).toBe('My intervals');
});
test('an invalid .zwo: it says so and does not hang', () => {
  const badly = (t: string) => {
    try {
      readZwo(t);
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  };
  expect(badly('hello')).toBe(ZWO_NOTICE.broken);
  expect(badly('')).toBe(ZWO_NOTICE.broken);
  expect(badly('<other/>')).toBe(ZWO_NOTICE.broken);
  expect(badly(zwo(''))).toBe(ZWO_NOTICE.empty);
  expect(badly(zwo('<SteadyState Duration="0" Power="1"/>'))).toBe(ZWO_NOTICE.empty);
  expect(badly(zwo('<SteadyState Duration="60" Power="1"/>', '<sportType>run</sportType>'))).toBe(ZWO_NOTICE.runOn);
  expect(badly(zwo('<IntervalsT Repeat="999999999" OnDuration="30" OffDuration="30" OnPower="1" OffPower="1"/>'))).toBe(ZWO_NOTICE.extent);
  expect(badly(zwo('<IntervalsT Repeat="999999999" OnPower="1"/>'))).toBe(ZWO_NOTICE.empty);
  expect(badly(zwo('<SteadyState Duration="99999" Power="1"/>'))).toBe(ZWO_NOTICE.extent);
});
const bounds = () => {
    const m = new Map<string, string>();
    return {
      m,
      save: async (n: string, t: string) => void m.set(n, t),
      read: async (n: string) => {
        if (!m.has(n)) throw new Error('missing');
        return m.get(n)!;
      },
      names: async () => [...m.keys()],
      erase: async (n: string) => void m.delete(n),
    };
  },
  one = (id: string): Workout => ({ id, name: id, steps: [{ duration: 60, from: 1, to: 1 }] });
test('save, change, delete, and a corrupt copy loses nothing', async () => {
  const c = bounds(),
    e = new Workouts(c);
  expect(await e.listItems()).toEqual([]);
  await Promise.all([e.save(one('a')), e.save(one('b'))]);
  expect((await e.listItems()).map((q) => q.id)).toEqual(['b', 'a']);
  await e.save({ ...one('a'), name: 'other' });
  expect((await e.listItems())[0]!.name).toBe('other');
  c.m.set('workouts.json', '[{"id');
  expect(await e.listItems()).toHaveLength(2);
  await e.erase('a');
  expect((await e.listItems()).map((q) => q.id)).toEqual(['b']);
  c.m.set('workouts.json', '[');
  c.m.set('workouts-copy.json', '[');
  await expect(e.save(one('z'))).rejects.toThrow();
  expect(c.m.get('workouts.json')).toBe('['); // never overwrite what could not be read
});
test('.zwo files dropped in the folder are imported automatically; one that cannot be parsed stays there', async () => {
  const c = bounds(),
    e = new Workouts(c);
  c.m.set('Good.ZWO', zwo('<SteadyState Duration="60" Power="1"/>'));
  c.m.set('bad.zwo', 'x');
  c.m.set('session-1-a.json', '{}');
  const badly = await e.pickUp();
  expect(badly).toEqual([`bad.zwo: ${ZWO_NOTICE.broken}`]);
  expect((await e.listItems()).map((q) => q.name)).toEqual(['Test']);
  expect([...c.m.keys()]).not.toContain('Good.ZWO');
  expect([...c.m.keys()]).toContain('bad.zwo');
  c.m.set('repeat.zwo', zwo('<SteadyState Duration="60" Power="1"/>'));
  await e.pickUp();
  expect(await e.listItems()).toHaveLength(1);
});
test('collecting twice at once does not raise a false error', async () => {
  const c = bounds(),
    e = new Workouts(c);
  c.m.set('a.zwo', zwo('<SteadyState Duration="60" Power="1"/>'));
  expect(await Promise.all([e.pickUp(), e.pickUp()])).toEqual([[], []]);
  expect(await e.listItems()).toHaveLength(1);
});
