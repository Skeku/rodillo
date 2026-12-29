import { BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three';
import type { Commons } from './light';
import { inValley } from './light';
import { font } from './roadSigns';

// The words painted on shop signs come with the route and stand for real streets: they are scenery, not interface, and are not translated.
export type Sign = { txt: string; k?: string; p: [number, number, number]; r: number; w: number };
const HIGH = 0.52,
  ROW = 72,
  WIDTH = 720,
  CAP = 48;
/** Background and lettering: wood and cream for bars; for the rest, sober colors. No logos: just the name. */
const TINT_COLOR: Record<string, [string, string][]> = {
  bar: [
    ['#3a2417', '#f3e3c3'],
    ['#6d1f1c', '#f6ead6'],
    ['#1f3a2b', '#f1e7cf'],
    ['#efe6d2', '#3a2417'],
  ],
  pharmacy: [['#f4f6f3', '#12794a']],
  bank: [
    ['#e9ecef', '#1d3a5f'],
    ['#22384f', '#f2f4f6'],
  ],
  postOffice: [['#f2c312', '#1d3a6b']],
  hotel: [['#2b2f33', '#e8d9ae']],
  shop: [
    ['#f1efe9', '#27313a'],
    ['#2d4a63', '#f4f4f0'],
    ['#7d2430', '#f7efe6'],
    ['#38543b', '#f4f1e4'],
    ['#2b2c2e', '#f2f0ea'],
  ],
};
const rng = (s: string) => {
  let h = 7;
  for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return h >>> 0;
};
/** Four corners of each sign, seen head-on: bottom left, bottom right, top right and top left. */
export function corners(q: Sign, x0: number, z0: number): number[] {
  const a = (q.r * Math.PI) / 180,
    ix = -Math.cos(a),
    iz = -Math.sin(a),
    w = q.w / 2,
    [x, y, z] = [q.p[0] - x0, q.p[1], q.p[2] - z0]; // whoever looks at it has their right on the sign's left
  return [
    [-w, -1],
    [w, -1],
    [w, 1],
    [-w, 1],
  ].flatMap(([u, v]) => [x + ix * u!, y + (v! * HIGH) / 2, z + iz * u!]);
}
/** A chunk's signs, in a single mesh with its texture. */
export function makeSigns(everybody: readonly Sign[], x0: number, z0: number, shared: Commons): Mesh | null {
  const l = everybody.filter((q) => q.txt && q.w > 0).slice(0, CAP);
  if (!l.length) return null;
  const c = document.createElement('canvas'),
    f = c.getContext('2d');
  if (!f) return null;
  c.width = WIDTH;
  c.height = ROW * l.length;
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  l.forEach((q, i) => {
    const options = TINT_COLOR[q.k ?? 'shop'] ?? TINT_COLOR.shop!,
      [background, ink] = options[rng(q.txt) % options.length]!,
      w = Math.min(WIDTH, (q.w / HIGH) * ROW),
      y = i * ROW,
      source = (px: number) =>
        `${rng(q.txt) % 3 ? 700 : 'italic 700'} ${px}px ${q.k === 'bar' && rng(q.txt) % 2 ? 'Georgia, serif' : '"Helvetica Neue", Arial, sans-serif'}`;
    f.fillStyle = background;
    f.fillRect(0, y, WIDTH, ROW);
    f.strokeStyle = ink;
    f.globalAlpha = 0.5;
    f.lineWidth = 2;
    f.strokeRect(5, y + 5, w - 10, ROW - 10);
    f.globalAlpha = 1;
    const px = font(q.txt, w - 34, 44, (t, s) => {
      f.font = source(s);
      return f.measureText(t).width;
    });
    f.font = source(px);
    f.fillStyle = ink;
    f.textAlign = 'center';
    f.textBaseline = 'middle';
    f.fillText(q.txt, w / 2, y + ROW / 2 + 2, w - 20);
    const a = (q.r * Math.PI) / 180,
      b = pos.length / 3,
      v0 = 1 - (y + ROW) / c.height,
      v1 = 1 - y / c.height,
      u1 = w / WIDTH;
    pos.push(...corners(q, x0, z0));
    for (let k = 0; k < 4; k++) nor.push(Math.sin(a), 0, -Math.cos(a));
    uv.push(0, v0, u1, v0, u1, v1, 0, v1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  const m = new Mesh(g, inValley(new MeshLambertMaterial({ map: t }), shared, { keyName: 'sign' }));
  m.name = 'signs';
  m.receiveShadow = true;
  return m;
}
/** A material like that of signs and posters that is never released: while it lives, the graphics don't recompile it mid-ride. */
export const sampleSigns = (shared: Commons): MeshLambertMaterial[] =>
  ['sign', 'plate'].map((keyName) => {
    const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return inValley(new MeshLambertMaterial({ map: t }), shared, { keyName });
  });
export function releaseSigns(m: Mesh): void {
  const t = m.material as MeshLambertMaterial;
  t.map?.dispose();
  t.dispose();
}
