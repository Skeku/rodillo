import { crc32 } from '../src/route/container';
import { FIELDS, mountRoute, type Meta, type Route } from '../src/route/route';

const txt = (x: unknown) => new TextEncoder().encode(JSON.stringify(x));
export function pack(parts: Record<string, Uint8Array>, mark = 'ROUTE\n'): Uint8Array<ArrayBuffer> {
  let d = 0;
  const indexFile: Record<string, number[]> = {};
  for (const [k, b] of Object.entries(parts)) {
    indexFile[k] = [d, b.length, crc32(b)];
    d += b.length;
  }
  const i = txt(indexFile),
    out = new Uint8Array(10 + i.length + d);
  out.set(new TextEncoder().encode(mark));
  new DataView(out.buffer).setUint32(6, i.length, true);
  out.set(i, 10);
  let p = 10 + i.length;
  for (const b of Object.values(parts)) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}
export const gzip = async (b: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());

/** 1 km: 500 m east and back the same way, in a 1,500 m frame with nine chunks. Rises 2 % on the way out. */
export function meta(c: Partial<Meta> = {}): Meta {
  return {
    version: 4,
    id: 'abc123',
    name: 'Test',
    attribution: '© x',
    extent: 1000,
    climbGain: 10,
    step: 2,
    frame: { width: 1500, high: 1500, side: 500 },
    chunks: [0, 1, 2].flatMap((x) => [0, 1, 2].map((z) => `${x}_${z}`)),
    background: { step: 100, columns: 16, rows: 16 },
    segments: [
      { start: 0, until: 500, watts: 120 },
      { start: 500, until: 1000, watts: 200 },
    ],
    references: [],
    ride: { date: '2026-01-15', ftp: 250, maxHeartRate: 190, weight: 75 },
    ...c,
  };
}
export function centerline(): Float32Array {
  const e = new Float32Array(501 * FIELDS);
  for (let i = 0; i <= 500; i++) {
    const m = i * 2,
      x = m <= 500 ? m : 1000 - m;
    e.set([500 + x, 100 + x * 0.02, 750, m <= 500 ? 2 : -2, 6], i * FIELDS);
  }
  return e;
}
export const real = () => Float32Array.from({ length: 202 }, (_, i) => (i % 2 ? 150 : (i / 2) * 1.25));
export const route = (c: Partial<Meta> = {}): Route => mountRoute(meta(c), centerline(), real());

export type SceneObjects = Record<string, unknown>;
export async function chunk(keyName: string, objects: SceneObjects = {}, landCover = 1): Promise<Uint8Array> {
  const [c, f] = keyName.split('_').map(Number) as [number, number],
    h = new Uint16Array(111 * 111),
    coverGrid = new Uint8Array(200 * 200).fill(landCover);
  for (let i = 0; i < 111; i++)
    for (let j = 0; j < 111; j++)
      h[i * 111 + j] = Math.round((Math.min(500, Math.max(0, c * 500 + (j - 5) * 5 - 500)) * 0.02 + 5 - 0.12) * 100);
  if (f === 1)
    for (let i = 0; i < 200; i++)
      if (Math.abs(i * 2.5 + 1.25 - 250) < 8.5) coverGrid.fill(Math.abs(i * 2.5 + 1.25 - 250) < 3.2 ? 5 : 6, i * 200, i * 200 + 200);
  const roadways =
    f === 1 && c > 0
      ? [
          {
            id: 'edge-0',
            kind: 'secondary',
            width: 6,
            bridge: false,
            tunnel: false,
            s: (c - 1) * 500,
            right: '0'.repeat(251),
            left: '0'.repeat(251),
            points: Array.from({ length: 251 }, (_, i) => [c * 500 + i * 2, 100 + Math.min(500, (c - 1) * 500 + i * 2) * 0.02, 750]),
          },
        ]
      : [];
  return gzip(
    pack({
      'heights.u16': new Uint8Array(h.buffer),
      'landCover.u8': coverGrid,
      'shadow.u8': new Uint8Array(10000).fill(255),
      'color.webp': new Uint8Array(4),
      'objects.json': txt({ base: 95, near: true, roadways, ...objects }),
    }),
  );
}
export async function fileName(c: Partial<Meta> = {}, objects: Record<string, SceneObjects> = {}): Promise<Record<string, Uint8Array>> {
  const m = meta(c),
    p: Record<string, Uint8Array> = {
      'route.json': txt(m),
      'centerline.f32': new Uint8Array(centerline().buffer),
      'real.f32': new Uint8Array(real().buffer),
      background: await gzip(
        pack({ 'heights.u16': new Uint8Array(new Uint16Array(256).fill(950).buffer), 'color.webp': new Uint8Array(4) }),
      ),
    };
  for (const k of m.chunks) p[`t/${k}`] = await chunk(k, objects[k]);
  return p;
}
