import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Channel } from '../src/trainer/channel';
import { initiate, targetWatts } from '../src/trainer/ftms';

const dv = (b: number[]) => new DataView(Uint8Array.from(b).buffer);
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test('commands go out one at a time and each waits for its response', async () => {
  const writtenOnes: number[] = [];
  const c = new Channel(async (b) => {
    writtenOnes.push(b[0]!);
  });
  const a = c.transmit(initiate());
  const b = c.transmit(targetWatts(150));
  await vi.advanceTimersByTimeAsync(0);
  expect(writtenOnes).toEqual([0x07]);
  c.arrival(dv([0x80, 0x07, 0x01]));
  expect((await a).ok).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(writtenOnes).toEqual([0x07, 0x05]);
  c.arrival(dv([0x80, 0x05, 0x04]));
  expect((await b).ok).toBe(false);
});
test('with no response in 3 s it fails and lets the next one through', async () => {
  const c = new Channel(async () => {});
  const a = c.transmit(initiate()).catch((e: Error) => e.message);
  const b = c.transmit(targetWatts(100));
  await vi.advanceTimersByTimeAsync(3000);
  expect(await a).toBe('no response');
  c.arrival(dv([0x80, 0x07, 0x01])); // arrives late: must not resolve the second one
  c.arrival(dv([0x80, 0x05, 0x01]));
  expect((await b).command).toBe(5);
});
test('on disconnect, whatever is pending fails', async () => {
  const c = new Channel(async () => {});
  const a = c.transmit(initiate()).catch((e: Error) => e.message);
  const b = c.transmit(initiate()).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(0);
  c.cutAt();
  expect(await a).toBe('disconnected');
  expect(await b).toBe('disconnected');
});

test('a write error arriving late does not take down the next command', async () => {
  let breakIt: (e: Error) => void = () => {},
    n = 0;
  const c = new Channel(() =>
    n++
      ? Promise.resolve()
      : new Promise((_, badly) => {
          breakIt = badly;
        }),
  );
  const a = c.transmit(initiate()).catch((e: Error) => e.message),
    b = c.transmit(targetWatts(100));
  await vi.advanceTimersByTimeAsync(3000);
  expect(await a).toBe('no response');
  breakIt(new Error('late'));
  await vi.advanceTimersByTimeAsync(0);
  c.arrival(dv([0x80, 0x05, 0x01]));
  expect((await b).ok).toBe(true);
});
test('a repeat with a short deadline does not hold back the command behind it for 3 s', async () => {
  const writtenOnes: number[] = [],
    c = new Channel(async (b) => {
      writtenOnes.push(b[1] ?? 0);
    }),
    a = c.transmit(targetWatts(200), 1000),
    badly = expect(a).rejects.toThrow('no response');
  void c.transmit(targetWatts(120)).catch(() => {});
  await vi.advanceTimersByTimeAsync(990);
  expect(writtenOnes).toEqual([200]);
  await vi.advanceTimersByTimeAsync(20);
  expect(writtenOnes).toEqual([200, 120]);
  await badly;
});
