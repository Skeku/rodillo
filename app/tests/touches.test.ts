// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { withPrompt } from '../src/touches';

const mount = (en: boolean) => {
  const b = document.createElement('button'),
    f = vi.fn(),
    state = { en };
  b.textContent = 'Exit';
  document.body.append(b);
  withPrompt(
    b,
    () => state.en,
    () => 'Exit',
    f,
  );
  return { b, f, state };
};
const alert = () => document.querySelector('[role=alertdialog]'),
  button = (t: string) => [...document.querySelectorAll<HTMLButtonElement>('[role=alertdialog] button')].find((x) => x.textContent === t)!,
  then_ = () => new Promise((r) => setTimeout(r));
beforeEach(() => document.body.replaceChildren());
test('with no benchmark running one tap is enough', () => {
  const { b, f } = mount(false);
  b.click();
  expect(f).toHaveBeenCalledOnce();
  expect(alert()).toBeNull();
});
test('with a benchmark running a stray touch only opens the question, which does not expire', async () => {
  vi.useFakeTimers();
  const { b, f } = mount(true);
  b.click();
  b.click();
  vi.advanceTimersByTime(60_000);
  vi.useRealTimers();
  expect(f).not.toHaveBeenCalled();
  expect(document.querySelectorAll('[role=alertdialog]')).toHaveLength(1);
  expect(button('Stop').className).not.toContain('destructive');
  button('Stop').click();
  await then_();
  expect(f).toHaveBeenCalledOnce();
  expect(alert()).toBeNull();
});
test('cancelling leaves the benchmark as it was and it can be asked again', async () => {
  const { b, f } = mount(true);
  b.click();
  button('Cancel').click();
  await then_();
  expect(f).not.toHaveBeenCalled();
  expect(alert()).toBeNull();
  b.click();
  expect(alert()).not.toBeNull();
});
test('if the benchmark ends on its own with the question open, stopping does nothing', async () => {
  const { b, f, state } = mount(true);
  b.click();
  state.en = false;
  button('Stop').click();
  await then_();
  expect(f).not.toHaveBeenCalled();
});
