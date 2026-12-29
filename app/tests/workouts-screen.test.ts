// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from 'vitest';
import { STOCK, fromRecipe, stepAt, RECIPE, total, type Workout } from '../src/workout/workout';
import { Workouts } from '../src/workout/workouts';
import { chooseWorkout } from '../src/screens/workouts';
import { modeName } from '../src/screens/summary';
import { createStrap } from '../src/widgets/strip';
import { StepNotice, drawIntervals, stepRemaining, workoutSummary, stepText } from '../src/widgets/intervals';
import { setLang } from '../src/i18n';
import { route } from './madeUp';

const A = { weight: 75, bike: 9, minimum: 90, adjustment: 0, ftp: 200, maxHeartRate: 190 },
  then_ = () => new Promise((r) => setTimeout(r, 5));
const bounds = () => {
  const m = new Map<string, string>();
  return {
    m,
    save: async (n: string, t: string) => void m.set(n, t),
    read: async (n: string) => m.get(n)!,
    names: async () => [...m.keys()],
    erase: async (n: string) => void m.delete(n),
  };
};
const button = (t: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent!) === t || b.querySelector('b')?.textContent === t,
  )!;
beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
});
afterEach(() => setLang('en'));

test('picking a built-in one returns it and leaves the screen as it was', async () => {
  const p = chooseWorkout('background', A, new Workouts(bounds()));
  expect(document.getElementById('app')!.inert).toBe(true);
  await then_();
  expect(button('Endurance').getAttribute('aria-pressed')).toBe('true');
  button('Threshold, 4 x 8 min').click();
  expect((await p)!.id).toBe('threshold');
  expect(document.querySelector('.veil')).toBeNull();
  expect(document.getElementById('app')!.inert).toBe(false);
});
test('creating one: plus and minus, automatic name, saved and selected', async () => {
  const c = bounds(),
    e = new Workouts(c),
    p = chooseWorkout('background', A, e);
  await then_();
  button('Create').click();
  button('Repeats, more').click();
  button('Work, less').click();
  expect(document.querySelector('.name')!.getAttribute('placeholder')).toBe('5 x 7 min at 100%');
  button('Save').click();
  const x = (await p)!;
  expect(x.name).toBe('5 x 7 min at 100%');
  expect(x.steps).toEqual(fromRecipe({ ...RECIPE, timesCount: 5, work: 420 }));
  expect((await e.listItems())[0]).toEqual(x);
});
test('editing keeps its position, and deleting asks first', async () => {
  const c = bounds(),
    e = new Workouts(c),
    own: Workout = { id: 'p1', name: 'Tuesday', steps: fromRecipe(RECIPE), recipe: RECIPE };
  await e.save(own);
  const p = chooseWorkout('p1', A, e);
  await then_();
  button('Edit Tuesday').click();
  expect(document.querySelector<HTMLInputElement>('.name')!.value).toBe('Tuesday');
  button('Delete Workout').click();
  expect(await e.listItems()).toHaveLength(1);
  [...document.querySelectorAll<HTMLButtonElement>('[role=alertdialog] button')].at(-1)!.click();
  await then_();
  expect(await e.listItems()).toEqual([]);
  expect(button('Edit Tuesday')).toBeUndefined();
  button('Cancel').click();
  expect(await p).toBeNull();
});
test('a name containing tags is written literally', async () => {
  const e = new Workouts(bounds());
  await e.save({ id: 'z', name: '<img src=x>', steps: [{ duration: 60, from: 1, to: 1 }] });
  void chooseWorkout('', A, e);
  await then_();
  expect(document.querySelector('.workouts-sheet img')).toBeNull();
  expect(document.body.textContent).toContain('<img src=x>');
});
test('the strip shows the blocks with their progress and then the route', () => {
  const d = document.createElement('div'),
    b = createStrap(d, route()),
    e = STOCK[3]!;
  b.workout(e, 100, A);
  b.place3(500, total(e) / 4);
  expect(d.classList.contains('climbs')).toBe(true);
  expect(d.querySelector<HTMLElement>('.here')!.style.left).toBe('25%');
  expect(d.querySelectorAll('.blocks polygon')).toHaveLength(e.steps.length);
  b.workout(null, 100, A);
  b.place3(500);
  expect(d.classList.contains('climbs')).toBe(false);
  expect(d.querySelector<HTMLElement>('.here')!.style.left).toBe('50%');
});
test('a thousand blocks and blocks with no target draw without broken figures', () => {
  const s = drawIntervals(
    { steps: Array.from({ length: 1000 }, (_, i) => ({ duration: 10, from: i % 3 ? 1 : null, to: i % 3 ? 1.2 : null })) },
    100,
    A,
  );
  expect(s).not.toMatch(/NaN|Infinity|width="-/);
  expect(s.match(/class="free"/g)).toHaveLength(334);
});
test('texts: what remains, what is coming and the notice once per block', () => {
  const e: Workout = {
      id: '',
      name: '',
      steps: [
        { duration: 60, from: 1, to: 1 },
        { duration: 15, from: 0.5, to: 0.8 },
        { duration: 30, from: null, to: null },
      ],
    },
    q = (t: number) => stepAt(e, t)!;
  expect(stepRemaining(q(0), 60, 100, A)).toEqual({ remains: '1:00', then_: 'then 100 to 160 W', watts: 100 });
  expect(stepRemaining(q(61), 14, 100, A).then_).toBe('then no target');
  expect(stepRemaining(q(80), 25, 100, A).then_).toBe("then you're done");
  expect(stepText(e.steps[0]!, 110, A)).toBe('220 W');
  const a = new StepNotice();
  expect(a.watch(q(40), 100, A)).toBeNull();
  expect(a.watch(q(51), 100, A)).toEqual({ text: 'In 9 s, 100 to 160 W', isNew: true });
  expect(a.watch(q(52), 100, A)!.isNew).toBe(false);
  expect(a.watch(q(65), 100, A)).toBeNull();
  expect(a.watch(q(71), 100, A)).toMatchObject({ isNew: true });
  expect(a.watch(q(100), 100, A)!.text).toBe('In 5 s, end of workout');
  expect(a.watch(null, 100, A)).toBeNull();
  expect(workoutSummary(STOCK[1]!, 100, A)).toBe('1 h, 3 blocks, up to 136 W');
  const mode = { kind: 'workout', intensity: 95, scale: 100, workout: { ...e, name: 'Tuesday' } } as const;
  expect(modeName(mode)).toBe('Tuesday, at 95%');
  setLang('es');
  expect(modeName(mode)).toBe('Tuesday, al 95 %');
  expect(modeName({ ...mode, workout: { ...STOCK[1]!, name: 'Endurance' } })).toBe('Fondo, al 95 %');
  expect(workoutSummary(STOCK[1]!, 100, A)).toBe('1 h, 3 bloques, hasta 136 W');
  expect(stepRemaining(q(0), 60, 100, A).then_).toBe('luego 100 a 160 W');
});
test('when creating, focus stays inside the sheet and Escape returns to the list', async () => {
  const p = chooseWorkout('', A, new Workouts(bounds()));
  await then_();
  const b = button('Create');
  b.focus();
  b.click();
  const d = document.querySelector('.workouts-sheet')!;
  expect(d.contains(document.activeElement)).toBe(true);
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(button('Create')).toBeDefined();
  expect(d.contains(document.activeElement)).toBe(true);
  button('Cancel').click();
  await p;
});
test('typing a figure by finger in Save does not change the button under the finger', async () => {
  const e = new Workouts(bounds()),
    p = chooseWorkout('', A, e);
  await then_();
  button('Create').click();
  const g = button('Save'),
    i = document.querySelector<HTMLInputElement>('input[aria-label="Work Intensity"]')!;
  g.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  i.value = '120';
  i.dispatchEvent(new Event('change'));
  await new Promise((r) => setTimeout(r, 120));
  expect(g.isConnected).toBe(true);
  g.click();
  expect((await p)!.recipe!.force).toBe(120);
});
