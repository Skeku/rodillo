import { hz as RECORDED_HZ, ratchet } from './sounds.json';

/** Freehub, click by click: each tooth sounds when it's due, so the pitch rises and falls with the wheel. */

/** Single clicks from a real ratchet (`app/tools/sounds.py`), at `RECORDED_HZ`. */
export const CLICKS: readonly Float32Array[] = ratchet.map((t) => {
  const b = Uint8Array.from(atob(t), (c) => c.charCodeAt(0)),
    d = new DataView(b.buffer);
  return Float32Array.from({ length: b.length / 2 }, (_, i) => d.getInt16(i * 2, true) / 32767);
});
/** Teeth of the ratchet, meters per wheel revolution and gain. */
const TEETH = 24,
  WHEEL = 2.1,
  VOLUME = 0.14;
/** Seconds a click lasts. */
export const TAIL = 0.02;

const KEY = 'sound.hub';
/** On by default. `muted` is what older versions saved for no sound; any other old value was a sound. */
export const readHub = (box: Pick<Storage, 'getItem'> = localStorage): boolean => !['false', 'muted'].includes(box.getItem(KEY) ?? '');
export const saveHub = (on: boolean, box: Pick<Storage, 'setItem'> = localStorage): void => box.setItem(KEY, String(on));

/** The recorded click, at this device's hertz. */
const adapt = (hz: number, g: Float32Array): Float32Array => {
  const n = Math.floor(TAIL * hz);
  return Float32Array.from({ length: n }, (_, i) => {
    const u = (i * RECORDED_HZ) / hz,
      k = Math.floor(u),
      t = u - k;
    return ((g[k] ?? 0) * (1 - t) + (g[k + 1] ?? 0) * t) * (1 - i / n);
  });
};
const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** Clicks per second. */
export const hubKnocks = (kmh: number) => (kmh / 3.6 / WHEEL) * TEETH;

export type Rolling = { kmh: number; rpm: number };
/** It remembers where the wheel was: two consecutive chunks fit with no jump. */
export function createHub(hz: number) {
  const shapes = CLICKS.map((c) => adapt(hz, c)),
    weights = Array.from({ length: TEETH }, () => 0.75 + Math.random() * 0.5); // each tooth, always the same: the whole revolution is noticeable
  let phase = 0,
    tooth = 0,
    pace = 0,
    force = 0;
  return {
    /** Renders `n` samples. `d` also has room for the tail of the last click. Returns how many clicks there are. */
    paint(d: Float32Array, n: number, { kmh, rpm }: Rolling): number {
      // While pedaling the ratchets are engaged and stay quiet.
      const loud = rpm ? 0 : VOLUME * clamp((kmh - 1) / 5),
        f0 = force,
        // On starting it doesn't come from zero clicks per second: only the volume rises.
        r0 = f0 > 0 ? pace : hubKnocks(kmh),
        r1 = loud > 0 ? hubKnocks(kmh) : r0;
      let howMany = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        phase += (r0 + (r1 - r0) * k) / hz;
        if (phase < 1) continue;
        phase -= 1;
        tooth = (tooth + 1) % TEETH;
        const v = f0 + (loud - f0) * k;
        if (v <= 0) continue;
        howMany++;
        const a = v * weights[tooth]! * (0.9 + Math.random() * 0.2),
          g = shapes[tooth % shapes.length]!;
        for (let j = 0; j < g.length && i + j < d.length; j++) d[i + j]! += g[j]! * a;
      }
      pace = r1;
      force = loud;
      return howMany;
    },
  };
}
/** To hear it in Settings: the bike stops pedaling at 32 km/h and slows down. */
export function sampleHub(hz: number): Float32Array {
  const hub = createHub(hz),
    n = Math.floor(0.05 * hz),
    steps = 36,
    d = new Float32Array(steps * n + Math.ceil(TAIL * hz));
  for (let i = 0; i < steps; i++) {
    const finale = Math.min(1, (steps - i) / 8);
    hub.paint(d.subarray(i * n), n, { kmh: 32 * (1 - (0.6 * i) / steps) * (0.4 + 0.6 * finale), rpm: 0 });
  }
  return d;
}
