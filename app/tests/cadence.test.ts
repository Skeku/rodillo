import { expect, test } from 'vitest';
import { Cadence } from '../src/trainer/cadence';

const passBy = (rows: [rpm: number, w: number][], c = new Cadence()) => rows.map(([rpm, w], i) => c.watch(rpm, w, i * 1000));
const several = (n: number, rpm: number, w: number) => Array.from({ length: n }, () => [rpm, w] as [number, number]);

test('a jump to 121 with steady watts is not the legs: the last good value is kept', () => {
  // one route, second 25
  expect(
    passBy([
      [80, 89],
      [81, 90],
      [121, 90],
      [122, 89],
      [125, 89],
      [115, 90],
      [82, 90],
    ]),
  ).toEqual([80, 81, 81, 81, 81, 81, 82]);
});
test('nor if it rises in two steps', () => {
  expect(
    passBy([
      [87, 109],
      [88, 110],
      [105, 110],
      [118, 109],
      [94, 110],
    ]),
  ).toEqual([87, 88, 88, 88, 94]);
});
test('after you stop pedaling, a sudden 120 is not valid either', () => {
  expect(
    passBy([
      [89, 60],
      [0, 0],
      [0, 0],
      [120, 50],
      [128, 54],
      [89, 54],
    ]),
  ).toEqual([89, 0, 0, 89, 89, 89]);
});
test('a sprint is: the watts go up', () => {
  expect(
    passBy([
      [85, 150],
      [104, 260],
      [118, 340],
      [122, 350],
    ]),
  ).toEqual([85, 104, 118, 122]);
});
test('rising gradually to 115 is valid', () => {
  const f = Array.from({ length: 12 }, (_, i) => [82 + i * 3, 130] as [number, number]);
  expect(passBy(f)).toEqual(f.map(([r]) => r));
});
test('if the fault lasts over a minute a gap is left: nothing is better than stale data', () => {
  const v = passBy([[81, 90], ...several(70, 121, 90), [83, 90]]);
  expect(v[50]).toBe(81);
  expect(v[69]).toBeUndefined();
  expect(v[71]).toBe(83);
});
test('when pedalling again the watts always rise: that does not validate a 120', () => {
  expect(
    passBy([
      [89, 20],
      [0, 0],
      [120, 39],
      [128, 54],
      [89, 54],
    ]),
  ).toEqual([89, 0, 89, 89, 89]);
}); // one route, second 652
test('if you braked to a stop, the cadence while braking is not the good one: better a gap than a 44 that eases off the trainer', () => {
  expect(
    passBy([
      [80, 150],
      [62, 90],
      [44, 30],
      [0, 0],
      [108, 60],
      [110, 80],
      [88, 120],
    ]),
  ).toEqual([80, 62, 44, 0, undefined, undefined, 88]);
});
test('a sprint that starts with the legs and then surges in watts counts as soon as they rise', () => {
  expect(
    passBy([
      [92, 200],
      [106, 226],
      [116, 350],
      [120, 500],
    ]),
  ).toEqual([92, 92, 116, 120]);
});
test('a good value below 66 is not repeated: the protection would take it as real', () => {
  expect(
    passBy([
      [48, 90],
      [121, 92],
      [120, 93],
      [80, 95],
    ]),
  ).toEqual([48, undefined, undefined, 80]);
  expect(
    passBy([
      [60, 90],
      [118, 92],
    ]),
  ).toEqual([60, undefined]);
});
