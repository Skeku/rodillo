import { expect, test } from 'vitest';
import { fontScale } from '../src/widgets/font';

test('text size follows the iPad, with a cap', () => {
  expect(fontScale(17)).toBe(1);
  expect(fontScale(21)).toBeCloseTo(1.235, 2);
  expect(fontScale(53)).toBe(2);
  expect(fontScale(14)).toBe(0.9);
});
test('if it cannot be measured, normal size', () => {
  expect(fontScale(NaN)).toBe(1);
  expect(fontScale(0)).toBe(1);
});
