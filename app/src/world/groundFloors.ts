/** Ground floors of a detailed street: what is on each stretch of wall and the solids that stick out of it.
 *  The map says which business is which (`shopUnits`); what the map does not say is closed off with shutters, doorways and wall. The glass and what is inside are drawn in `valley/shopUnit.ts`. */
import { command } from '../valley/backgrounds.json';
import { WALL, type Houses } from './houses';

type P2 = [number, number];
type P3 = [number, number, number];
export type ShopUnit = { p: P2; w: number; g: string; /** Doorway number, from Catastro. */ n?: string };
/** How the plates are laid out in their texture (`valley/numbers.ts`). */
export const COLUMNS = 16,
  ROWS_N = 16;
/** A plate: center, facing direction and number. */
export type Plate = { p: P3; n: P2; num: number };
/** From here up, the ground floor code read by the shader. The order is that of `valley/shopUnit.ts`. */
export const SHOP_CODE = 6;
export const TRADE = [
  'shop',
  'bar',
  'pharmacy',
  'bank',
  'clothing',
  'bakery',
  'hair',
  'office',
  'shutter',
  'doorway',
  'empty',
  'siding',
] as const;
export type Trade = (typeof TRADE)[number];
/** For each trade the generator records, what its front looks like and which painted interiors suit it (consecutive in `backgrounds.json`). Anything not listed here is a shop. */
export const TRADES: Record<string, { category: Trade; backgrounds: readonly string[] }> = {
  cider: { category: 'bar', backgrounds: ['bar-1'] },
  bar: { category: 'bar', backgrounds: ['bar-2', 'bar-3'] },
  bakery: { category: 'bakery', backgrounds: ['bakery-1', 'bakery-2'] },
  supermarket: { category: 'shop', backgrounds: ['supermarket-1'] },
  fruit: { category: 'bakery', backgrounds: ['fruit-1'] },
  food: { category: 'bakery', backgrounds: ['food-1'] },
  clothing: { category: 'clothing', backgrounds: ['clothing-1'] },
  shoes: { category: 'shop', backgrounds: ['shoes-1'] },
  haberdashery: { category: 'shop', backgrounds: ['haberdashery-1'] },
  books: { category: 'shop', backgrounds: ['books-1', 'gifts-1'] },
  shop: { category: 'shop', backgrounds: ['gifts-1'] },
  hardwareStore: { category: 'shop', backgrounds: ['hardwareStore-1'] },
  appliances: { category: 'shop', backgrounds: ['appliances-1'] },
  pharmacy: { category: 'pharmacy', backgrounds: ['pharmacy-1', 'pharmacy-2'] },
  hair: { category: 'hair', backgrounds: ['hair-1'] },
  barbershop: { category: 'hair', backgrounds: ['barbershop-1'] },
  bank: { category: 'bank', backgrounds: [] },
  office: { category: 'office', backgrounds: [] },
  doorway: { category: 'doorway', backgrounds: [] },
};
/** The first of its interiors plus 32 times how many there are; zero, none. Passed as a single number all the way to the shader. */
export const depthOf = (trade: string): number => {
  const f = (TRADES[trade] ?? TRADES.shop!).backgrounds;
  return f.length ? command.indexOf(f[0]!) + 32 * f.length : 0;
};
export type Gap = {
  u0: number;
  u1: number;
  g: Trade;
  s: number;
  /** Painted interior, as `depthOf` gives it. */ f: number;
  /** A real business: it carries its sign. */ real: boolean;
  num?: string | undefined;
};
const DOORWAY = 1.9,
  MINIMUM = 1.3;

/** Shares out the wall: each business with its shop window around its sign and, in between, a doorway and closed units. Covers 0 to `l` with no gaps or overlaps. */
export function distribute(
  l: number,
  businesses: readonly { u: number; w: number; g: string; n?: string | undefined }[],
  rng: () => number,
  /** Its doorway is already on another wall: none is made up here. */ noDoorway = false,
): Gap[] {
  const n = businesses
    .filter((q) => q.u > -0.5 && q.u < l + 0.5)
    .map((q) => ({
      g: (TRADES[q.g] ?? TRADES.shop!).category,
      f: depthOf(q.g),
      num: q.n,
      u: q.u,
      W: q.g === 'doorway' ? 2.4 : Math.min(6.2, Math.max(3.4, q.w + 0.9)),
    }))
    .sort((a, b) => a.u - b.u);
  const t = n.map((q) => [Math.max(0, q.u - q.W / 2), Math.min(l, q.u + q.W / 2)] as P2);
  for (let i = 1; i < t.length; i++)
    if (t[i]![0] < t[i - 1]![1]) t[i]![0] = t[i - 1]![1] = Math.min(t[i]![1], Math.max(t[i - 1]![0], (n[i]!.u + n[i - 1]!.u) / 2));
  const out: Gap[] = [];
  let doorway = noDoorway || n.some((q) => q.g === 'doorway'),
    u = 0;
  const empty = (a: number, b: number) => {
    if (b <= a) return;
    const before = out[out.length - 1]; // what is too small for anything goes to the neighbor
    if (b - a < MINIMUM) {
      if (before && a > 0) before.u1 = b;
      else out.push({ u0: a, u1: b, g: 'siding', s: rng(), f: 0, real: false });
      return;
    }
    if (!doorway && b - a >= DOORWAY) {
      doorway = true;
      const atEnd = a > 0,
        p = atEnd && b < l ? a : atEnd ? b - DOORWAY : a;
      if (p > a + 0.02) empty(a, p);
      out.push({ u0: p, u1: p + DOORWAY, g: 'doorway', s: rng(), f: 0, real: false });
      empty(p + DOORWAY, b);
      return;
    }
    const k = Math.max(1, Math.round((b - a) / 3.6)),
      d = (b - a) / k;
    for (let i = 0; i < k; i++) {
      const r = rng();
      out.push({ u0: a + d * i, u1: a + d * (i + 1), g: r < 0.5 ? 'shutter' : r < 0.78 ? 'empty' : 'siding', s: rng(), f: 0, real: false });
    }
  };
  t.forEach(([a, b], i) => {
    if (b - a < 0.6) return;
    if (a > u) empty(u, a);
    const ini = out.length && a > u ? out[out.length - 1]!.u1 : Math.max(a, u);
    out.push({ u0: ini, u1: b, g: n[i]!.g, s: rng(), f: n[i]!.f, real: true, num: n[i]!.num });
    u = b;
  });
  empty(u, l);
  return out;
}

const AWNING: P3[] = [
  [0.3, 0.035, 0.03],
  [0.03, 0.12, 0.06],
  [0.05, 0.09, 0.2],
  [0.42, 0.3, 0.13],
  [0.16, 0.05, 0.06],
];
const lightTone: P3 = [0.62, 0.61, 0.58],
  black: P3 = [0.02, 0.022, 0.024],
  zinc: P3 = [0.34, 0.35, 0.36];

/** Paints onto a wall: `u` along it, `y` elevation and `d` meters toward the street. */
export class Siding {
  readonly t: P2;
  readonly n: P2;
  readonly l: number;
  constructor(
    private m: Houses,
    private a: P2,
    b: P2,
  ) {
    const dx = b[0] - a[0],
      dz = b[1] - a[1];
    this.l = Math.hypot(dx, dz);
    this.t = [dx / this.l, dz / this.l];
    this.n = [this.t[1], -this.t[0]];
  }
  en(u: number, d: number): P2 {
    return [this.a[0] + this.t[0] * u + this.n[0] * d, this.a[1] + this.t[1] * u + this.n[1] * d];
  }
  /** Four corners, starting bottom left and following the wall direction: bottom, top, top, bottom. */
  face(
    vs: readonly (readonly [u: number, y: number, d: number])[],
    tint: P3,
    wall: number = WALL.plain,
    uv?: readonly P2[],
    facadeData?: readonly number[],
  ): void {
    const w = vs.map(([u, y, d]) => {
        const [x, z] = this.en(u, d);
        return [x, y, z] as P3;
      }),
      [A, B, C] = w as [P3, P3, P3],
      p: P3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
      q: P3 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]],
      n: P3 = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]],
      h = Math.hypot(...n) || 1;
    this.m.face(
      w.map((v, i) => [...v, uv?.[i]![0] ?? 0, uv?.[i]![1] ?? 0] as const),
      [n[0] / h, n[1] / h, n[2] / h],
      tint,
      wall,
      facadeData,
    );
  }
  /** Box stuck to the wall, without the back face. */
  bounds(u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, tint: P3): void {
    this.face(
      [
        [u0, y0, d1],
        [u0, y1, d1],
        [u1, y1, d1],
        [u1, y0, d1],
      ],
      tint,
    );
    this.face(
      [
        [u0, y1, d1],
        [u0, y1, d0],
        [u1, y1, d0],
        [u1, y1, d1],
      ],
      tint,
    );
    this.face(
      [
        [u0, y0, d0],
        [u0, y0, d1],
        [u1, y0, d1],
        [u1, y0, d0],
      ],
      tint,
    );
    this.face(
      [
        [u0, y0, d0],
        [u0, y1, d0],
        [u0, y1, d1],
        [u0, y0, d1],
      ],
      tint,
    );
    this.face(
      [
        [u1, y0, d1],
        [u1, y1, d1],
        [u1, y1, d0],
        [u1, y0, d0],
      ],
      tint,
    );
  }
}

/** Ground floor of a street-facing wall, from `y0` (below ground) to `roof`. `ground` gives the sidewalk elevation at each point. */
export function groundFloors(
  m: Houses,
  a: P2,
  b: P2,
  y0: number,
  roof: number,
  tint: P3,
  wall: number,
  gaps: readonly Gap[],
  ground: (x: number, z: number) => number,
  /** Elevation left after stretching the house, and its inverse. */ real = (y: number) => y,
  drawing = (y: number) => y,
): void {
  const p = new Siding(m, a, b),
    high = real(roof);
  for (const q of gaps) {
    const [cx, cz] = p.en((q.u0 + q.u1) / 2, 0.6),
      floor = Math.min(high - 2.5, Math.max(high - 6, ground(cx, cz) + 0.02)),
      W = q.u1 - q.u0,
      H = high - floor,
      F = [W, H, q.f, SHOP_CODE + TRADE.indexOf(q.g) + Math.min(0.99, q.s)],
      s = q.s;
    m.fine = false;
    p.face(
      [
        [q.u0, y0, 0],
        [q.u0, roof, 0],
        [q.u1, roof, 0],
        [q.u1, y0, 0],
      ],
      tint,
      wall,
      [
        [0, y0 - floor],
        [0, H],
        [W, H],
        [W, y0 - floor],
      ],
      F,
    );
    m.fine = true;
    if (q.g === 'doorway' && q.num) m.plate(p, W > 2.25 ? q.u0 + W / 2 - 0.98 : q.u0 + W / 2, floor + (W > 2.25 ? 1.95 : 2.62), q.num);
    if (q.g === 'doorway')
      p.bounds(q.u0 + W / 2 - 0.75, q.u0 + W / 2 + 0.75, drawing(floor - 0.3), drawing(floor + 0.13), 0, 0.32, [0.36, 0.35, 0.33]);
    else if (q.real) {
      const withIt = { bar: 0.62, bakery: 0.75, clothing: 0.35, shop: 0.4 }[q.g as string] ?? 0;
      if (W > 2.6 && (s * 7.3) % 1 < withIt) {
        // canvas awning, with its valance
        const c = AWNING[Math.floor(((s * 31.7) % 1) * AWNING.length)]!,
          u0 = q.u0 + 0.12,
          u1 = q.u1 - 0.12,
          y = roof - 0.68,
          e = 1.05,
          falls = 0.42,
          w = u1 - u0;
        p.face(
          [
            [u0, y - falls, e],
            [u0, y, 0.03],
            [u1, y, 0.03],
            [u1, y - falls, e],
          ],
          c,
          WALL.awning,
          [
            [0, 0],
            [0, 1],
            [w, 1],
            [w, 0],
          ],
        );
        p.face(
          [
            [u0, y, 0.03],
            [u0, y - falls, e],
            [u1, y - falls, e],
            [u1, y, 0.03],
          ],
          c,
          WALL.awning,
          [
            [0, 1],
            [0, 0],
            [w, 0],
            [w, 1],
          ],
        );
        p.face(
          [
            [u0, y - falls - 0.2, e],
            [u0, y - falls, e],
            [u1, y - falls, e],
            [u1, y - falls - 0.2, e],
          ],
          c,
          WALL.awning,
          [
            [0, 0],
            [0, 0.2],
            [w, 0.2],
            [w, 0],
          ],
        );
        p.face(
          [
            [u1, y - falls - 0.2, e],
            [u1, y - falls, e],
            [u0, y - falls, e],
            [u0, y - falls - 0.2, e],
          ],
          c,
          WALL.awning,
          [
            [w, 0],
            [w, 0.2],
            [0, 0.2],
            [0, 0],
          ],
        );
      }
      if (q.g === 'pharmacy') crossMark(p, q.u1 - 0.3, roof + 0.55);
      else if (q.g === 'bar' && (s * 13.1) % 1 < 0.6) {
        const u = q.u0 + 0.25,
          y = roof + 0.1,
          c = AWNING[Math.floor(((s * 17.9) % 1) * AWNING.length)]!;
        p.bounds(u - 0.02, u + 0.02, y + 0.5, y + 0.53, 0, 0.62, black);
        p.bounds(u - 0.05, u + 0.05, y, y + 0.48, 0.14, 0.62, c);
        p.bounds(u - 0.056, u + 0.056, y + 0.13, y + 0.35, 0.2, 0.56, lightTone);
      }
    }
  }
  m.fine = false;
}
/** The green cross, edge-on to the street so it is seen on approach. */
function crossMark(p: Siding, u: number, y: number): void {
  const v: P3 = [0.02, 0.42, 0.14];
  p.bounds(u - 0.02, u + 0.02, y - 0.03, y + 0.03, 0, 0.25, black);
  p.bounds(u - 0.08, u + 0.08, y - 0.14, y + 0.14, 0.2, 1.04, v);
  p.bounds(u - 0.08, u + 0.08, y - 0.42, y + 0.42, 0.48, 0.76, v);
}

/** Railed balcony: handrail, base and bars, one face each. */
export function grille(m: Houses, a: P2, b: P2, u0: number, u1: number, y: number, out: number, tint: number): void {
  const p = new Siding(m, a, b),
    c = ([black, black, [0.5, 0.5, 0.48], [0.07, 0.11, 0.08]] as P3[])[tint % 4]!;
  p.bounds(u0, u1, y + 0.93, y + 0.98, out - 0.05, out, c);
  for (const u of [u0, u1 - 0.04]) p.bounds(u, u + 0.04, y + 0.93, y + 0.98, 0, out, c);
  const barShape = (u: number, d: number, du: number, dd: number) => {
      p.face(
        [
          [u, y, d],
          [u, y + 0.93, d],
          [u + du, y + 0.93, d + dd],
          [u + du, y, d + dd],
        ],
        c,
      );
    },
    n = Math.max(2, Math.round((u1 - u0) / 0.125)),
    k = Math.max(2, Math.round(out / 0.14));
  for (let i = 0; i <= n; i++) barShape(u0 + ((u1 - u0 - 0.018) * i) / n, out - 0.02, 0.018, 0);
  for (let i = 1; i < k; i++) {
    const d = (out * i) / k;
    barShape(u1, d + 0.018, 0, -0.018);
    barShape(u0, d, 0, 0.018);
  }
}

/** What hangs from an old facade: downpipe, cables and the odd air conditioning unit. */
export function hangers(
  m: Houses,
  a: P2,
  b: P2,
  roof: number,
  eaves: number,
  floors: number,
  high: number,
  bay: number,
  rng: () => number,
  ground: (x: number, z: number) => number,
): void {
  const p = new Siding(m, a, b);
  if (p.l < 4) return;
  m.fine = true;
  const u = 0.14,
    [x, z] = p.en(u, 0.3),
    r = rng();
  p.bounds(u - 0.038, u + 0.038, ground(x, z) - 0.2, eaves - 0.1, 0.02, 0.09, r < 0.7 ? zinc : [0.42, 0.4, 0.36]);
  if (rng() < 0.75) {
    p.bounds(0.25, p.l - 0.05, roof + 0.1, roof + 0.135, 0, 0.035, black);
    if (rng() < 0.5) p.bounds(0.25, p.l - 0.05, roof + 0.17, roof + 0.19, 0, 0.025, black);
  }
  if (floors > 2 && bay > 2)
    for (let v = bay; v < p.l - 1; v += bay)
      if (rng() < 0.16) {
        const y = roof + high * Math.floor(rng() * (floors - 1)) + 0.45;
        p.bounds(v - 0.4, v + 0.4, y, y + 0.55, 0.08, 0.38, lightTone);
        p.face(
          [
            [v - 0.3, y + 0.06, 0.385],
            [v - 0.3, y + 0.49, 0.385],
            [v + 0.12, y + 0.49, 0.385],
            [v + 0.12, y + 0.06, 0.385],
          ],
          zinc,
        );
      }
  m.fine = false;
}
