// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  g: null as unknown,
  sensors: { connected: false, simulatedOnes: false, session: null, strip: null as { state: string } | null },
  trainer: vi.fn(),
  strip: vi.fn(),
}));
vi.mock('../src/workout/saved', () => ({ unclosed: async () => h.g, closeInterrupted: async () => {} }));
vi.mock('../src/metrics/store', () => ({ store: {} }));
vi.mock('../src/route/library', () => ({ library: { listItems: async () => [{ id: 'r' }] } }));
vi.mock('../src/trainer/sensors', () => ({ sensors: h.sensors }));
vi.mock('../src/trainer/connection', () => ({ connectTrainer: h.trainer, connectStrap: h.strip }));
import { paintInterrupted } from '../src/screens/interrupted';

const session = (ppm: number | null, simulatedOne = false) => ({
  id: 's',
  route: 'r',
  name: 'X',
  done: 440,
  seconds: 75,
  mode: { kind: 'erg', intensity: 1 },
  simulatedOne,
  samples: [{ ppm: null }, { ppm }],
});
const resume = async () => {
  const d = document.createElement('div'),
    goTo = vi.fn();
  document.body.replaceChildren(d);
  await paintInterrupted(d, goTo);
  (d.querySelector('.primary') as HTMLButtonElement).click();
  await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith('riding'));
};
beforeEach(() => {
  h.sensors.connected = h.sensors.simulatedOnes = false;
  h.sensors.strip = null;
  h.trainer.mockReset().mockImplementation(async () => {
    h.sensors.connected = true;
  });
  h.strip.mockReset().mockResolvedValue(undefined);
});
test('with heart rate in the session, it looks for the strap again', async () => {
  h.g = session(140);
  await resume();
  expect(h.trainer).toHaveBeenCalledWith(false, expect.anything());
  expect(h.strip).toHaveBeenCalledWith(false, expect.anything());
});
test('with no heart rate in the session, it does not look for it', async () => {
  h.g = session(null);
  await resume();
  expect(h.strip).not.toHaveBeenCalled();
});
test('if the strap fails, it carries on without it', async () => {
  h.g = session(140);
  h.strip.mockRejectedValue(new Error('cancelled'));
  await resume();
});
test('if it is already connected, it is not searched for again', async () => {
  h.g = session(140);
  h.sensors.strip = { state: 'items' };
  await resume();
  expect(h.strip).not.toHaveBeenCalled();
});
test('a simulated session resumes with simulated sensors', async () => {
  h.g = session(140, true);
  await resume();
  expect(h.trainer).toHaveBeenCalledWith(true, expect.anything());
  expect(h.strip).toHaveBeenCalledWith(true, expect.anything());
});
test('with the simulator on, a real session looks for the real trainer', async () => {
  h.g = session(140);
  h.sensors.connected = h.sensors.simulatedOnes = true;
  h.sensors.strip = { state: 'items' };
  await resume();
  expect(h.trainer).toHaveBeenCalledWith(false, expect.anything());
  expect(h.strip).toHaveBeenCalledWith(false, expect.anything());
});
