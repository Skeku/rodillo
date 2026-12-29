/** What stands beside the road, built from flat colored faces: it goes in the same mesh as the houses and adds no draw calls.
 *  Real measurements, in meters. Each thing faces its own heading: `r` degrees from north, clockwise. */
import { GROUND_FLOOR, WALL, type Houses } from './houses';

export type Thing = { t: string; p: [number, number, number]; r: number; k?: string | number; h?: number; b?: [number, number, number] };
type P3 = [number, number, number];
const linear = (h: number): P3 => [16, 8, 0].map((b) => (((h >> b) & 255) / 255) ** 2.2) as P3;
const GALVANIZED = linear(0x9aa0a3),
  STEEL = linear(0x5d6468),
  BLACK = linear(0x1b1d1f),
  WHITE = linear(0xe9e8e2),
  RED = linear(0xb3121d),
  BLUE = linear(0x0d4fa3),
  WOOD = linear(0x5b4735),
  CONCRETE = linear(0xa6a29a),
  GLASS = linear(0x34424c),
  RUBBER = linear(0x17181a),
  YELLOW = linear(0xe5b70f),
  GREEN = linear(0x2f6b3c);

/** Paints in local coordinates: x to the right, y up, z forward. */
class Workshop {
  private c: number;
  private s: number;
  constructor(
    private m: Houses,
    private o: P3,
    r: number,
  ) {
    const a = (r * Math.PI) / 180;
    this.c = Math.cos(a);
    this.s = Math.sin(a);
  }
  en(x: number, y: number, z: number): P3 {
    return [this.o[0] + x * this.c + z * this.s, this.o[1] + y, this.o[2] + x * this.s - z * this.c];
  }
  /** Flat convex polygon. The normal comes from the order of the points, counterclockwise as seen from outside. */
  face(vs: P3[], color: P3): void {
    const w = vs.map((v) => this.en(...v)),
      [a, b, c] = w as [P3, P3, P3],
      u: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v: P3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
      n: P3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      l = Math.hypot(...n) || 1;
    this.m.face(
      w.map((q, i) => [q[0], q[1], q[2], i % 2, i > 1 ? 1 : 0] as const),
      [n[0] / l, n[1] / l, n[2] / l],
      color,
      WALL.plain,
      [0, 0, 0, GROUND_FLOOR.blind],
    );
  }
  bounds(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: P3, noGround = true): void {
    this.face(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ].reverse() as P3[],
      color,
    );
    this.face(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ].reverse() as P3[],
      color,
    );
    this.face(
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ].reverse() as P3[],
      color,
    );
    this.face(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ].reverse() as P3[],
      color,
    );
    this.face(
      [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
      ].reverse() as P3[],
      color,
    );
    if (!noGround)
      this.face(
        [
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y0, z1],
          [x0, y0, z1],
        ].reverse() as P3[],
        color,
      );
  }
  /** Bar between two points, with a triangular or square section. */
  barShape(a: P3, b: P3, r0: number, r1: number, color: P3, faces = 4): void {
    const d: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      l = Math.hypot(...d) || 1,
      e: P3 = [d[0] / l, d[1] / l, d[2] / l],
      ref: P3 = Math.abs(e[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const crossMark = (p: P3, q: P3): P3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]],
      u0 = crossMark(e, ref),
      ul = Math.hypot(...u0) || 1,
      u: P3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul],
      v = crossMark(e, u);
    const p = (o: P3, r: number, i: number): P3 => {
      const t = ((i + 0.5) / faces) * 6.2832,
        c = Math.cos(t) * r,
        s = Math.sin(t) * r;
      return [o[0] + u[0] * c + v[0] * s, o[1] + u[1] * c + v[1] * s, o[2] + u[2] * c + v[2] * s];
    };
    for (let i = 0; i < faces; i++) this.face([p(a, r0, i), p(b, r1, i), p(b, r1, i + 1), p(a, r0, i + 1)], color);
  }
  /** Flat plate facing the heading, with a grey back. */
  plate(points: [number, number][], z: number, color: P3, backside = true): void {
    this.face(points.map(([x, y]) => [x, y, z] as P3).reverse(), color);
    if (backside)
      this.face(
        points.map(([x, y]) => [x, y, z - 0.012] as P3),
        GALVANIZED,
      );
  }
}
const fair = (n: number, r: number, y: number, spin = 0): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const t = spin + (i / n) * 6.2832;
    return [Math.cos(t) * r, y + Math.sin(t) * r];
  });

/** The one on the S-13 sign: walking on the crosswalk stripes. */
function pedestrian(t: Workshop, y: number, z: number): void {
  const pole = (x0: number, y0: number, x1: number, y1: number, g: number) => {
    const l = Math.hypot(x1 - x0, y1 - y0),
      nx = (-(y1 - y0) / l) * g,
      ny = ((x1 - x0) / l) * g;
    t.plate(
      [
        [x0 - nx, y + y0 - ny],
        [x1 - nx, y + y1 - ny],
        [x1 + nx, y + y1 + ny],
        [x0 + nx, y + y0 + ny],
      ],
      z,
      BLACK,
      false,
    );
  };
  t.plate(fair(8, 0.027, y + 0.088), z, BLACK, false);
  pole(0, 0.055, -0.004, -0.035, 0.021);
  pole(-0.004, -0.03, -0.055, -0.115, 0.012);
  pole(-0.004, -0.03, 0.03, -0.07, 0.012);
  pole(0.03, -0.07, 0.05, -0.115, 0.011);
  pole(0, 0.045, -0.052, -0.01, 0.009);
  pole(0, 0.045, 0.05, -0.005, 0.009);
  for (const x of [-0.13, -0.045, 0.045, 0.13]) pole(x - 0.025, -0.147, x + 0.025, -0.147, 0.01);
}
function signal(t: Workshop, k: string): void {
  t.barShape([0, -0.3, 0], [0, 2.75, 0], 0.03, 0.03, GALVANIZED, 4);
  const y = 2.45,
    z = 0.05;
  if (k === 'stop') {
    t.plate(fair(8, 0.33, y, 0.3927), z, WHITE);
    t.plate(fair(8, 0.3, y, 0.3927), z + 0.006, RED, false);
    t.plate(
      [
        [-0.2, y - 0.055],
        [0.2, y - 0.055],
        [0.2, y + 0.055],
        [-0.2, y + 0.055],
      ],
      z + 0.012,
      WHITE,
      false,
    );
  } else if (k === 'yield') {
    t.plate(fair(3, 0.4, y, -Math.PI / 2), z, RED);
    t.plate(fair(3, 0.25, y, -Math.PI / 2), z + 0.006, WHITE, false);
  } else {
    t.plate(
      [
        [-0.3, y - 0.3],
        [0.3, y - 0.3],
        [0.3, y + 0.3],
        [-0.3, y + 0.3],
      ],
      z,
      BLUE,
    );
    if (k === 'step') {
      t.plate(fair(3, 0.27, y - 0.04, Math.PI / 2), z + 0.006, WHITE, false);
      pedestrian(t, y, z + 0.012);
    } else
      t.plate(
        [
          [-0.19, y - 0.13],
          [0.19, y - 0.13],
          [0.19, y + 0.13],
          [-0.19, y + 0.13],
        ],
        z + 0.006,
        WHITE,
        false,
      );
  }
}
/** Mine shaft: lattice headframe with two sheaves and its back strut. */
function pylon(t: Workshop): void {
  const H = 26,
    q = 3.2,
    q1 = 1.7,
    foot = (s: number, r: number, y: number): P3 => {
      const f = y / H,
        w = q + (q1 - q) * f;
      return [s * w, y, r * w];
    };
  for (const s of [1, -1]) for (const r of [1, -1]) t.barShape(foot(s, r, 0), foot(s, r, H), 0.24, 0.18, STEEL);
  for (let i = 0; i < 6; i++) {
    const y0 = (i / 6) * H,
      y1 = ((i + 1) / 6) * H;
    for (const [a, b] of [
      [
        [1, 1],
        [1, -1],
      ],
      [
        [-1, 1],
        [-1, -1],
      ],
      [
        [1, 1],
        [-1, 1],
      ],
      [
        [1, -1],
        [-1, -1],
      ],
    ] as const) {
      t.barShape(foot(a[0], a[1], y0), foot(b[0], b[1], y1), 0.08, 0.08, STEEL, 3);
      t.barShape(foot(b[0], b[1], y0), foot(a[0], a[1], y1), 0.08, 0.08, STEEL, 3);
      t.barShape(foot(a[0], a[1], y1), foot(b[0], b[1], y1), 0.11, 0.11, STEEL, 3);
    }
  }
  for (const s of [1, -1]) t.barShape([s * 3.4, 0, -15], [s * 1.5, H - 1, -1.4], 0.26, 0.2, STEEL);
  t.bounds(-2.4, 2.4, H, H + 0.25, -2.4, 2.4, STEEL, false);
  for (const x of [-0.8, 0.8]) {
    const R = 2.1,
      n = 16,
      yc = H + 2.5,
      p = (i: number): P3 => [x, yc + Math.sin((i / n) * 6.2832) * R, Math.cos((i / n) * 6.2832) * R];
    for (let i = 0; i < n; i++) t.barShape(p(i), p(i + 1), 0.13, 0.13, RED, 4);
    for (let i = 0; i < 8; i++) t.barShape([x, yc, 0], p(i * 2), 0.05, 0.05, RED, 3);
  }
}
/** Church tower: stone shaft, belfry with its openings and hip roof. */
function belfry(t: Workshop, H: number, w: number): void {
  const q = w / 2,
    stone = linear(0xb3a68d),
    lightTone = linear(0xd9d2c0),
    roofTile = linear(0x8a4630),
    y0 = Math.max(3, H - 4.6),
    y1 = Math.max(4, H - 1.4);
  t.bounds(-q, q, -1, y0, -q, q, stone);
  t.bounds(-q - 0.15, q + 0.15, y0, y0 + 0.25, -q - 0.15, q + 0.15, lightTone, false);
  t.bounds(-q + 0.05, q - 0.05, y0 + 0.25, y1, -q + 0.05, q - 0.05, stone);
  t.bounds(-q - 0.2, q + 0.2, y1, y1 + 0.22, -q - 0.2, q + 0.2, lightTone, false);
  const b = Math.min(0.6, w * 0.17),
    a = y0 + 0.7,
    c = y1 - 0.5,
    z = q + 0.0; // bell openings, on all four faces
  t.bounds(-b, b, a, c, -z, z, GLASS);
  t.bounds(-z, z, a, c, -b, b, GLASS);
  const e = q + 0.3,
    T: P3 = [0, H + w * 0.35, 0],
    y = y1 + 0.22;
  for (const [A, B] of [
    [
      [-e, y, e],
      [e, y, e],
    ],
    [
      [e, y, e],
      [e, y, -e],
    ],
    [
      [e, y, -e],
      [-e, y, -e],
    ],
    [
      [-e, y, -e],
      [-e, y, e],
    ],
  ] as [P3, P3][])
    t.face([B, A, T], roofTile);
  t.barShape([0, H + w * 0.33, 0], [0, H + w * 0.35 + 1.3, 0], 0.04, 0.03, BLACK, 4);
  t.barShape([-0.35, H + w * 0.35 + 0.9, 0], [0.35, H + w * 0.35 + 0.9, 0], 0.03, 0.03, BLACK, 4);
}
/** Cables sag: a catenary of a few segments. */
function cable(m: Houses, a: P3, b: P3, raised: boolean): void {
  const t = new Workshop(m, [0, 0, 0], 0),
    l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1,
    nx = -(b[2] - a[2]) / l,
    nz = (b[0] - a[0]) / l,
    n = raised ? 8 : 5,
    falls = raised ? l * 0.025 : l * 0.018;
  // `Workshop` faces north with z forward: here it is turned round to work in chunk coordinates.
  for (const [side, high] of (raised
    ? [
        [-3.4, 22],
        [3.4, 22],
        [0, 26.5],
      ]
    : [
        [-0.35, 7.6],
        [0.35, 7.6],
      ]) as [number, number][]) {
    const p = (i: number): P3 => {
      const u = i / n;
      return [
        a[0] + (b[0] - a[0]) * u + nx * side,
        a[1] + (b[1] - a[1]) * u + high - 4 * falls * u * (1 - u),
        -(a[2] + (b[2] - a[2]) * u + nz * side),
      ];
    };
    for (let i = 0; i < n; i++) t.barShape(p(i), p(i + 1), raised ? 0.055 : 0.032, raised ? 0.055 : 0.032, BLACK, 3);
  }
}
export function thing(m: Houses, c: Thing, x0: number, z0: number, far: number): void {
  const o: P3 = [c.p[0] - x0, c.p[1], c.p[2] - z0],
    t = new Workshop(m, o, c.r),
    large = c.t === 'pylon' || c.t === 'belfry' || c.t === 'tower' || c.t === 'smokestack';
  m.fine = !large;
  if (!large && far > 380) {
    m.fine = false;
    return;
  }
  if (c.t === 'car') return; // added by `cars.ts`
  if (c.t === 'signal') signal(t, String(c.k ?? ''));
  else if (c.t === 'streetLamp') {
    t.barShape([0, -0.3, 0], [0, 7.2, 0], 0.075, 0.045, GALVANIZED, 5);
    t.barShape([0, 7.2, 0], [0, 7.75, 0.35], 0.045, 0.04, GALVANIZED, 4);
    t.barShape([0, 7.75, 0.35], [0, 7.95, 0.95], 0.04, 0.038, GALVANIZED, 4);
    t.barShape([0, 7.95, 0.95], [0, 7.88, 1.55], 0.038, 0.035, GALVANIZED, 4);
    t.bounds(-0.13, 0.13, 7.82, 7.94, 1.45, 2.1, STEEL, false);
    t.face(
      [
        [-0.1, 7.815, 1.5],
        [0.1, 7.815, 1.5],
        [0.1, 7.815, 2.05],
        [-0.1, 7.815, 2.05],
      ].reverse() as P3[],
      WHITE,
    );
  } else if (c.t === 'post') {
    t.barShape([0, -0.4, 0], [0, 8, 0], 0.13, 0.09, WOOD, 6);
    t.bounds(-0.55, 0.55, 7.35, 7.47, -0.05, 0.05, WOOD, false);
    for (const x of [-0.35, 0.35]) t.bounds(x - 0.04, x + 0.04, 7.47, 7.62, -0.04, 0.04, WHITE);
  } else if (c.t === 'tower') {
    const H = 27,
      w = (y: number) => 1.7 - (1.35 * y) / H,
      e = (s: number, r: number, y: number): P3 => [s * w(y), y, r * w(y)];
    for (const s of [1, -1]) for (const r of [1, -1]) t.barShape(e(s, r, 0), e(s, r, H), 0.09, 0.06, GALVANIZED, 3);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * H,
        b = ((i + 1) / 7) * H;
      for (const r of [1, -1]) {
        t.barShape(e(1, r, a), e(-1, r, b), 0.04, 0.04, GALVANIZED, 3);
        t.barShape(e(r, 1, a), e(r, -1, b), 0.04, 0.04, GALVANIZED, 3);
      }
    }
    for (const s of [1, -1]) {
      t.barShape([0, 23.6, 0], [s * 3.5, 22.4, 0], 0.08, 0.05, GALVANIZED, 3);
      t.barShape([0, 22, 0], [s * 3.5, 22.3, 0], 0.08, 0.05, GALVANIZED, 3);
    }
  } else if (c.t === 'cable' && c.b) cable(m, o, [c.b[0] - x0, c.b[1], c.b[2] - z0], c.k === 'raised');
  else if (c.t === 'trafficLight') {
    t.barShape([0, -0.3, 0], [0, 2.4, 0], 0.05, 0.05, STEEL, 5);
    t.bounds(-0.15, 0.15, 2.35, 3.2, -0.1, 0.14, BLACK, false);
    [RED, YELLOW, GREEN].forEach((q, i) =>
      t.plate(fair(8, 0.09, 3.05 - i * 0.27), 0.15, i === 2 ? q : [q[0] * 0.4, q[1] * 0.4, q[2] * 0.4], false),
    );
  } else if (c.t === 'halt') {
    for (const x of [-1.7, 1.7]) for (const z of [-0.6, 0.6]) t.barShape([x, -0.2, z], [x, 2.35, z], 0.04, 0.04, STEEL);
    t.bounds(-1.85, 1.85, 2.35, 2.45, -0.75, 0.8, STEEL, false);
    t.bounds(-1.7, 1.7, 0.35, 2.2, -0.62, -0.59, GLASS);
    t.bounds(-1.2, 1.2, 0.42, 0.48, -0.5, -0.1, WOOD, false);
    t.bounds(-1.72, -1.68, 0.3, 2.2, -0.55, 0.5, BLUE);
  } else if (c.t === 'bank') {
    t.bounds(-0.85, 0.85, 0.42, 0.47, -0.2, 0.22, WOOD, false);
    t.bounds(-0.85, 0.85, 0.55, 0.85, -0.27, -0.23, WOOD, false);
    for (const x of [-0.65, 0.65]) t.bounds(x - 0.04, x + 0.04, -0.1, 0.42, -0.2, 0.2, STEEL);
  } else if (c.t === 'litterBin') {
    t.barShape([0, -0.1, 0], [0, 0.95, 0], 0.03, 0.03, STEEL);
    t.bounds(-0.19, 0.19, 0.45, 0.95, 0.02, 0.3, GREEN, false);
  } else if (c.t === 'bins')
    [GREEN, YELLOW, BLUE].forEach((q, i) => {
      const x = (i - 1) * 1.55;
      t.bounds(x - 0.68, x + 0.68, 0.12, 1.35, -0.55, 0.55, q);
      t.bounds(x - 0.6, x + 0.6, 1.35, 1.6, -0.42, 0.42, q);
    });
  else if (c.t === 'treePit') {
    const T = linear(0x4a3626);
    for (const [a, b, d, e] of [
      [-0.6, 0.6, 0.5, 0.6],
      [-0.6, 0.6, -0.6, -0.5],
      [-0.6, -0.5, -0.5, 0.5],
      [0.5, 0.6, -0.5, 0.5],
    ] as const)
      t.bounds(a, b, -0.2, 0.19, d, e, CONCRETE);
    t.face(
      [
        [-0.5, 0.165, -0.5],
        [0.5, 0.165, -0.5],
        [0.5, 0.165, 0.5],
        [-0.5, 0.165, 0.5],
      ],
      T,
    );
  } else if (c.t === 'source') {
    t.bounds(-0.75, 0.75, -0.2, 0.5, -0.2, 0.9, CONCRETE);
    t.face(
      [
        [-0.6, 0.505, -0.05],
        [0.6, 0.505, -0.05],
        [0.6, 0.505, 0.75],
        [-0.6, 0.505, 0.75],
      ],
      GLASS,
    );
    t.bounds(-0.4, 0.4, 0.5, 1.6, -0.35, -0.05, CONCRETE);
  } else if (c.t === 'smokestack') {
    const H = Number(c.h) || 28,
      n = 10;
    for (let i = 0; i < 4; i++)
      t.barShape([0, (i / 4) * H, 0], [0, ((i + 1) / 4) * H, 0], 1.7 - i * 0.22, 1.48 - i * 0.22, linear(0x8c4a36), n);
  } else if (c.t === 'pylon') pylon(t);
  else if (c.t === 'belfry') belfry(t, Math.min(60, Number(c.h) || 15), Math.min(8, Math.max(2.5, Number(c.k) || 4)));
  m.fine = false;
}
