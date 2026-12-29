import { afterEach, expect, test } from 'vitest';
import { usual, startPoint, addUp } from '../src/workout/history';
import type { SavedSession } from '../src/workout/saved';
import { setLang } from '../src/i18n';
import { chart, fold, cap, METRIC } from '../src/screens/sessions';

const g = (startPoint: Date, q: Partial<SavedSession> = {}) =>
  ({
    id: startPoint.toISOString(),
    route: 'r',
    closedShut: true,
    startPoint: startPoint.toISOString(),
    seconds: 3600,
    done: 30000,
    climbed: 200,
    samples: Array.from({ length: 10 }, () => ({ w: 100 })),
    ...q,
  }) as unknown as SavedSession;
afterEach(() => setLang('en'));
const today = new Date(2026, 11, 25, 20);
test('the week starts on Monday, and Sunday belongs to the one ending', () => {
  expect(startPoint('week', today).getDate()).toBe(21);
  expect(startPoint('week', new Date(2026, 11, 27, 23)).getDate()).toBe(21);
  expect(startPoint('month', new Date(2026, 0, 31), 1)).toEqual(new Date(2025, 11, 1));
});
test('adds up the real figures for each day and leaves out simulated, unfinished and other-month ones', () => {
  const t = addUp(
    [
      g(new Date(2026, 11, 3, 23, 50)),
      g(new Date(2026, 11, 3, 8)),
      g(new Date(2026, 11, 4), { simulatedOne: true }),
      g(new Date(2026, 11, 5), { closedShut: false }),
      g(new Date(2026, 10, 30, 23)),
    ],
    'month',
    today,
  );
  expect(t.bars).toHaveLength(31);
  expect(t.bars[2]!.total).toEqual({ timeValue: 7200, distance: 60000, climb: 400, energy: 2, n: 2 });
  expect(t.total.n).toBe(2);
  expect(addUp([], 'year', today).bars).toHaveLength(12);
  expect(addUp([g(new Date(2026, 11, 31, 23, 59))], 'year', today).bars[11]!.total.n).toBe(1);
});
test('the week of the clock change has seven days', () => {
  expect(addUp([g(new Date(2026, 9, 25, 23, 30))], 'week', new Date(2026, 9, 22)).bars.map((b) => b.total.n)).toEqual([
    0, 0, 0, 0, 0, 0, 1,
  ]);
});
test('compares only with earlier sessions on the same route', () => {
  const a = g(new Date(2026, 1, 1)),
    b = g(new Date(2026, 2, 1));
  expect(usual([a, b, g(new Date(2026, 1, 2), { route: 'x' })], b)).toEqual([a]);
  expect(usual([a, b], a)).toBeNull();
});
test('the axis ends on a round number', () => {
  expect(cap(0, 3600)).toBe(3600);
  expect(cap(3.2)).toBe(4);
  expect(cap(1000)).toBe(1000);
  expect(cap(5400, 3600)).toBe(7200);
  expect(METRIC.timeValue.portions(3599)).toEqual([
    ['1', 'h'],
    ['00', 'min'],
  ]);
  expect(METRIC.timeValue.portions(0)).toEqual([['0', 'min']]);
});
test('a longer month does not lose its last days in the chart', () => {
  expect(fold([1, 2, 3, 4], 2)).toEqual([1, 9]);
  expect(fold([1, 2], 3)).toEqual([1, 2]);
});
test('the chart speaks the language of the device, with its figures, days and axis', () => {
  const s = [g(new Date(2026, 11, 22), { done: 30500 })],
    draw = () => chart(addUp(s, 'week', today), addUp(s, 'week', today, 1), 'distance', 'week', today),
    days = (h: string) => [...h.matchAll(/<span(?: class="today")?>(\w)<\/span>/g)].map((x) => x[1]).join('');
  expect(draw()).toContain('aria-label="Distance: 30.5 km. In the previous period, 0.0 km"');
  expect(draw()).toContain('>40 km<');
  expect(days(draw())).toBe('MTWTFSS');
  setLang('es');
  expect(draw()).toContain('aria-label="Distancia: 30,5 km. En el periodo anterior, 0,0 km"');
  expect(draw()).toContain('>40 km<');
  expect(days(draw())).toBe('LMXJVSD');
});
