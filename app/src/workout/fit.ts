import type { SavedSession } from './saved';
import { summarize } from './summary';

const EPOCH = 631065600,
  CRC = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
export function fitCrc(b: Uint8Array): number {
  let c = 0;
  for (const x of b) for (const n of [x & 15, x >> 4]) c = (c >> 4) ^ CRC[c & 15]! ^ CRC[n]!;
  return c;
}
type Kind = 'enum' | 'u8' | 'u16' | 'u32';
const T: Record<Kind, [code: number, size: number, nil: number]> = {
  enum: [0x00, 1, 0xff],
  u8: [0x02, 1, 0xff],
  u16: [0x84, 2, 0xffff],
  u32: [0x86, 4, 0xffffffff],
};
type Field = readonly [num: number, kind: Kind];
class Writer {
  private b: number[] = [];
  private seenOnes = new Map<number, number>();
  private put(v: number | null, size: number, nil: number) {
    let x = v === null || !Number.isFinite(v) ? nil : Math.min(nil - 1, Math.max(0, Math.round(v)));
    for (let i = 0; i < size; i++) {
      this.b.push(x % 256);
      x = Math.floor(x / 256);
    }
  }
  message(global: number, fields: readonly Field[], values: readonly (number | null)[]): void {
    let local = this.seenOnes.get(global);
    if (local === undefined) {
      local = this.seenOnes.size;
      this.seenOnes.set(global, local);
      this.b.push(0x40 | local, 0, 0, global & 255, global >> 8, fields.length);
      for (const [n, t] of fields) this.b.push(n, T[t][1], T[t][0]);
    }
    this.b.push(local);
    fields.forEach(([, t], i) => this.put(values[i] ?? null, T[t][1], T[t][2]));
  }
  closeUp(): Uint8Array<ArrayBuffer> {
    const n = this.b.length,
      s = new Uint8Array(14 + n + 2),
      d = new DataView(s.buffer);
    s.set([14, 0x20, 0x82, 0x08]);
    d.setUint32(4, n, true);
    s.set([0x2e, 0x46, 0x49, 0x54], 8);
    d.setUint16(12, fitCrc(s.subarray(0, 12)), true);
    s.set(this.b, 14);
    d.setUint16(14 + n, fitCrc(s.subarray(0, 14 + n)), true);
    return s;
  }
}
/** Virtual cycling activity, without a single coordinate. Distance is what was pedaled: jumps do not add to it. */
export function writeFit(g: SavedSession): Uint8Array<ArrayBuffer> {
  const e = new Writer(),
    t0 = Math.floor(Date.parse(g.startPoint) / 1000) - EPOCH,
    r = summarize(g),
    stops = [...(g.stops ?? [])].sort((a, b) => a.t - b.t),
    stopped = stops.reduce((s, p) => s + p.duration, 0),
    duration = Math.max(g.seconds, g.samples[g.samples.length - 1]?.t ?? 0),
    finale = t0 + duration + stopped;
  e.message(
    0,
    [
      [0, 'enum'],
      [1, 'u16'],
      [2, 'u16'],
      [4, 'u32'],
    ],
    [4, 255, 1, t0],
  );
  const eventName = (t: number, kind: number) =>
    e.message(
      21,
      [
        [253, 'u32'],
        [0, 'enum'],
        [1, 'enum'],
      ],
      [t, 0, kind],
    );
  eventName(t0, 0);
  let before = 0,
    i = 0,
    latest = -1,
    d = 0;
  for (const x of g.samples) {
    while (i < stops.length && stops[i]!.t < x.t) {
      const p = stops[i++]!;
      eventName(t0 + p.t + before, 4);
      before += p.duration;
      eventName(t0 + p.t + before, 0);
    }
    const t = t0 + x.t + before;
    if (t <= latest) continue;
    latest = t;
    d = Math.max(d, x.done);
    e.message(
      20,
      [
        [253, 'u32'],
        [5, 'u32'],
        [6, 'u16'],
        [7, 'u16'],
        [3, 'u8'],
        [4, 'u8'],
      ],
      [t, d * 100, (x.kmh / 3.6) * 1000, x.w, x.ppm, x.rpm],
    );
  }
  eventName(finale, 4);
  const means: (number | null)[] = [(duration + stopped) * 1000, duration * 1000, g.done * 100];
  e.message(
    19,
    [
      [253, 'u32'],
      [0, 'enum'],
      [1, 'enum'],
      [2, 'u32'],
      [7, 'u32'],
      [8, 'u32'],
      [9, 'u32'],
      [15, 'u8'],
      [16, 'u8'],
      [17, 'u8'],
      [19, 'u16'],
      [20, 'u16'],
      [25, 'enum'],
      [41, 'u32'],
    ],
    [finale, 9, 1, t0, ...means, r.heartRate, r.maxHr, r.cadence, r.watts, r.maxWatts, 2, r.kj * 1000],
  );
  e.message(
    18,
    [
      [253, 'u32'],
      [0, 'enum'],
      [1, 'enum'],
      [2, 'u32'],
      [5, 'enum'],
      [6, 'enum'],
      [7, 'u32'],
      [8, 'u32'],
      [9, 'u32'],
      [16, 'u8'],
      [17, 'u8'],
      [18, 'u8'],
      [20, 'u16'],
      [21, 'u16'],
      [22, 'u16'],
      [25, 'u16'],
      [26, 'u16'],
      [48, 'u32'],
    ],
    [finale, 8, 1, t0, 2, 58, ...means, r.heartRate, r.maxHr, r.cadence, r.watts, r.maxWatts, g.climbed, 0, 1, r.kj * 1000],
  );
  e.message(
    34,
    [
      [253, 'u32'],
      [0, 'u32'],
      [1, 'u16'],
      [2, 'enum'],
      [3, 'enum'],
      [4, 'enum'],
    ],
    [finale, duration * 1000, 1, 0, 26, 1],
  );
  return e.closeUp();
}
