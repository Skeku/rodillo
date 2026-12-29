// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { setLang } from '../src/i18n';
import { WIDTH, blocks, createStrap } from '../src/widgets/strip';
import { header, stepper } from '../src/widgets/list';
import { climbProfile } from '../src/workout/climbs';
import { route } from './madeUp';

afterEach(() => setLang('en'));
const segments = (n: number, extent = 36000) =>
  Array.from({ length: n }, (_, i) => ({ start: (i / n) * extent, until: ((i + 1) / n) * extent, watts: 90 + (i % 7) * 30 }));
test('1, 18 and 60 segments fit without overlapping', () => {
  for (const n of [1, 18, 60]) {
    const b = blocks(36000, segments(n), 200);
    expect(b).toHaveLength(n);
    b.forEach((x, i) => {
      expect(x.w).toBeGreaterThan(5);
      if (i) expect(x.x).toBeGreaterThan(b[i - 1]!.x + b[i - 1]!.w);
    });
    expect(b.at(-1)!.x + b.at(-1)!.w).toBeLessThanOrEqual(WIDTH);
  }
});
test('draws the segments with their zone and moves the position', () => {
  const d = document.createElement('div'),
    b = createStrap(d, route());
  b.segments(route().segments!, 200);
  expect([...d.querySelectorAll('.segments rect')].map((x) => x.getAttribute('class'))).toEqual(['z2', 'z4']);
  b.place3(250);
  expect(d.querySelector<HTMLElement>('.here')!.style.left).toBe('25%');
  b.place3(9e9);
  expect(d.querySelector<HTMLElement>('.here')!.style.left).toBe('100%');
  expect(d.innerHTML).not.toContain('NaN');
});
test('in Spanish the strip is labelled in Spanish', () => {
  setLang('es');
  const d = document.createElement('div'),
    b = createStrap(d, route());
  b.slope({ start: 200, until: 800 });
  expect(d.textContent).toContain('Vatios que te pideAltura');
  expect(d.querySelector('.slope')!.getAttribute('aria-label')).toMatch(/^Subida por tramos: -?\d+ %, /);
});
test('the legend says what each thing is, and without guided watts only the height', () => {
  const d = document.createElement('div'),
    b = createStrap(d, route()),
    asks = d.querySelector<HTMLElement>('.asks')!;
  b.segments(route().segments!, 200);
  expect(asks.hidden).toBe(false);
  expect(d.textContent).toContain('Elevation');
  b.segments([], 200);
  expect(asks.hidden).toBe(true);
});
test('a title with tags is written literally, and both step buttons have their symbol', () => {
  const d = document.createElement('div');
  d.innerHTML = header('<img src=x> & co');
  expect(d.querySelector('img')).toBeNull();
  expect(d.querySelector('h1')!.textContent).toBe('<img src=x> & co');
  expect(
    [...stepper('Weight', '75 kg', () => {}).querySelectorAll('button')].map((b) => [
      b.getAttribute('aria-label'),
      !!b.querySelector('path'),
    ]),
  ).toEqual([
    ['Weight, less', true],
    ['Weight, more', true],
  ]);
});
test('a climb is split into round blocks, between 4 and 12, with their slope', () => {
  for (const extent of [500, 950, 2300, 6200, 14100]) {
    const r = route(),
      f = {
        ...r,
        extent: 20000,
        step: 10,
        centerline: new Float32Array(Array.from({ length: 2001 }, (_, i) => [0, i * 10 * (i < 1000 ? 0.05 : 0.1), -i * 10, 5, 6]).flat()),
      },
      b = climbProfile(f, { start: 1000, until: 1000 + extent });
    expect(b.length).toBeGreaterThanOrEqual(4);
    expect(b.length).toBeLessThanOrEqual(12);
    expect(b[0]!.start).toBe(1000);
    expect(b.at(-1)!.until).toBe(1000 + extent);
    b.forEach((q, i) => {
      if (i) expect(q.start).toBe(b[i - 1]!.until);
      expect(q.until - q.start).toBeGreaterThan(40);
    });
    expect(b[0]!.pct).toBeCloseTo(5, 1);
  }
});
test('on a climb the strip shows only that climb, and at the top the route comes back', () => {
  const d = document.createElement('div'),
    r = route(),
    b = createStrap(d, r),
    s = { start: 200, until: 800 },
    here = d.querySelector<HTMLElement>('.here')!;
  b.slope(s);
  b.place3(500);
  expect(d.classList.contains('climbs')).toBe(true);
  expect(here.style.left).toBe('50%');
  expect(d.querySelectorAll('.slope b').length).toBe(climbProfile(r, s).length);
  expect(d.querySelector('.slope')!.getAttribute('aria-label')).toMatch(/^Climb by sections: -?\d+%, /);
  const before = d.querySelector('.slope')!.firstElementChild;
  b.slope(s);
  expect(d.querySelector('.slope')!.firstElementChild).toBe(before); // not rebuilt every second
  b.slope(null);
  b.place3(500);
  expect(d.classList.contains('climbs')).toBe(false);
  expect(here.style.left).toBe('50%');
  b.place3(250);
  expect(here.style.left).toBe('25%');
  expect(d.innerHTML).not.toContain('NaN');
});
