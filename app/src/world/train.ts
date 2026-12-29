import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Vector3,
} from 'three';
import { inValley, type Commons } from '../valley/light';

type P3 = [number, number, number];
/** Continuous track, with the cumulative distance of each point. */
export type Path = { p: P3[]; s: number[]; extent: number };

/** Joins the pieces of track passing near a point, going straight on at junctions. Ends at a tunnel or where there is no scenery yet. */
export function keepGoing(tracksList: readonly { points: readonly P3[] }[], x: number, z: number, near: number): Path | null {
  const K = (q: P3) => `${Math.round(q[0] * 2)},${Math.round(q[2] * 2)}`,
    tips = new Map<string, { i: number; finale: boolean }[]>(),
    v = tracksList.map((q) => q.points).filter((p) => p.length > 1);
  v.forEach((p, i) => {
    for (const finale of [false, true]) {
      const k = K(p[finale ? p.length - 1 : 0]!);
      (tips.get(k) ?? tips.set(k, []).get(k)!).push({ i, finale });
    }
  });
  let best = -1,
    d = near;
  v.forEach((p, i) => {
    for (const q of p) {
      const e = Math.hypot(q[0] - x, q[2] - z);
      if (e < d) {
        d = e;
        best = i;
      }
    }
  });
  if (best < 0) return null;
  const used = new Set([best]);
  let line = [...v[best]!];
  const heading = (a: P3, b: P3) => Math.atan2(b[0] - a[0], b[2] - a[2]),
    behind = (p: readonly P3[]) => p[Math.max(0, p.length - 3)]!;
  for (let lap = 0; lap < 2; lap++) {
    for (;;) {
      const f = line[line.length - 1]!,
        r = heading(behind(line.slice(0, -1).length ? line : [f]), f);
      let goesOn: P3[] | null = null,
        spin = 0.5,
        n = -1;
      for (const { i, finale } of tips.get(K(f)) ?? []) {
        if (used.has(i)) continue;
        const p = finale ? [...v[i]!].reverse() : [...v[i]!],
          g = Math.abs(
            Math.atan2(
              Math.sin(heading(p[0]!, p[Math.min(2, p.length - 1)]!) - r),
              Math.cos(heading(p[0]!, p[Math.min(2, p.length - 1)]!) - r),
            ),
          );
        if (g < spin) {
          spin = g;
          goesOn = p;
          n = i;
        }
      }
      if (!goesOn) break;
      used.add(n);
      line = [...line, ...goesOn.slice(1)];
    }
    line.reverse();
  }
  const s = [0];
  for (let i = 1; i < line.length; i++) s.push(s[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![2] - line[i - 1]![2]));
  return { p: line, s, extent: s[s.length - 1]! };
}
/** Point at `m` meters. Beyond the ends it carries on straight: what shows there is not drawn, but you need to know which way it faces. */
export function onTheWay(c: Path, m: number, out: Vector3): Vector3 {
  let a = 0,
    b = c.s.length - 1;
  while (b - a > 1) {
    const k = (a + b) >> 1;
    if (c.s[k]! <= m) a = k;
    else b = k;
  }
  const p = c.p[a]!,
    q = c.p[b]!,
    t = (m - c.s[a]!) / (c.s[b]! - c.s[a]! || 1);
  return out.set(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t);
}

// ---------- train cars ----------
/** Its own colors: no company's. */
const T = {
  white: 0xe3e4e1,
  band: 0x7d2036,
  grey: 0x7f8587,
  lightTone: 0xa9adab,
  dark: 0x2a2d2f,
  black: 0x101214,
  windshield: 0x141b21,
  yellow: 0xc79a1e,
  rust: 0x6b4a38,
  hopper: 0x6f6a5e,
  steel: 0x8b9197,
  blue: 0x2b4c70,
  red: 0x8a2f25,
  green: 0x3e5a46,
  headlight: 0xf6efd8,
  taillight: 0xa32218,
};
type Color3 = number;
class SheetMetal {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  face(v: readonly P3[], c: Color3, outside?: P3): this {
    const [a, b, d] = v as [P3, P3, P3],
      u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: P3 = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const l = Math.hypot(...n);
    if (l < 1e-9) return this;
    n = n.map((x) => x / l) as P3;
    let q = [...v];
    if (outside && n[0] * outside[0] + n[1] * outside[1] + n[2] * outside[2] < 0) {
      q.reverse();
      n = n.map((x) => -x) as P3;
    }
    const t = new Color(c);
    for (let i = 1; i < q.length - 1; i++)
      for (const p of [q[0]!, q[i]!, q[i + 1]!]) {
        this.pos.push(...p);
        this.nor.push(...n);
        this.col.push(t.r, t.g, t.b);
      }
    return this;
  }
  bounds(x: number, y0: number, y1: number, z0: number, z1: number, c: Color3, cx = 0): this {
    const a = cx - x,
      b = cx + x,
      q = (p: P3[], f: P3) => this.face(p, c, f);
    q(
      [
        [a, y0, z0],
        [a, y1, z0],
        [a, y1, z1],
        [a, y0, z1],
      ],
      [-1, 0, 0],
    );
    q(
      [
        [b, y0, z0],
        [b, y1, z0],
        [b, y1, z1],
        [b, y0, z1],
      ],
      [1, 0, 0],
    );
    q(
      [
        [a, y1, z0],
        [b, y1, z0],
        [b, y1, z1],
        [a, y1, z1],
      ],
      [0, 1, 0],
    );
    q(
      [
        [a, y0, z0],
        [b, y0, z0],
        [b, y0, z1],
        [a, y0, z1],
      ],
      [0, -1, 0],
    );
    q(
      [
        [a, y0, z0],
        [b, y0, z0],
        [b, y1, z0],
        [a, y1, z0],
      ],
      [0, 0, -1],
    );
    return q(
      [
        [a, y0, z1],
        [b, y0, z1],
        [b, y1, z1],
        [a, y1, z1],
      ],
      [0, 0, 1],
    );
  }
  /** Cylinder lying crosswise. */
  vibe(y: number, z: number, r: number, x0: number, x1: number, c: Color3, cover: Color3, faces = 16): this {
    const p = (i: number, x: number): P3 => [x, y + r * Math.cos((i / faces) * Math.PI * 2), z + r * Math.sin((i / faces) * Math.PI * 2)];
    for (let i = 0; i < faces; i++) {
      const m = ((i + 0.5) / faces) * Math.PI * 2;
      this.face([p(i, x0), p(i + 1, x0), p(i + 1, x1), p(i, x1)], c, [0, Math.cos(m), Math.sin(m)]);
    }
    for (const [x, s] of [
      [x0, -1],
      [x1, 1],
    ] as const)
      this.face(
        Array.from({ length: faces }, (_, i) => p(i, x)),
        cover,
        [s, 0, 0],
      );
    return this;
  }
  /** Box whose section changes along its length: `cuts`, front to back. The profile runs from bottom left, over the roof, to bottom right. */
  hull(
    cuts: readonly { z: number; profile: readonly (readonly [number, number])[] }[],
    tint: (i: number, z: number, k: number) => Color3,
  ): this {
    for (let k = 1; k < cuts.length; k++) {
      const a = cuts[k - 1]!,
        b = cuts[k]!;
      for (let i = 1; i < a.profile.length; i++) {
        const v: P3[] = [
          [...a.profile[i - 1]!, a.z],
          [...a.profile[i]!, a.z],
          [...b.profile[i]!, b.z],
          [...b.profile[i - 1]!, b.z],
        ] as P3[];
        const e = [a, b].map(({ profile: q }) => [q[i]![0] - q[i - 1]![0], q[i]![1] - q[i - 1]![1]]);
        this.face(v, tint(i, (a.z + b.z) / 2, k), [-(e[0]![1]! + e[1]![1]!), e[0]![0]! + e[1]![0]!, 0]);
      }
    }
    for (const [q, s] of [
      [cuts[0]!, -1],
      [cuts[cuts.length - 1]!, 1],
    ] as const)
      this.face(
        q.profile.map(([x, y]): P3 => [x, y, q.z]),
        tint(0, q.z, s < 0 ? 0 : cuts.length),
        [0, 0, s],
      );
    return this;
  }
  /** Bogie: frame, leaf springs and two axles. */
  bogie(z: number): this {
    for (const s of [-1, 1]) {
      this.bounds(0.09, 0.32, 0.72, z - 1.35, z + 1.35, T.dark, s * 0.86);
      this.bounds(0.07, 0.5, 0.85, z - 0.35, z + 0.35, T.black, s * 1.0);
      for (const e of [-0.95, 0.95]) this.vibe(0.44, z + e, 0.44, s > 0 ? 0.44 : -0.58, s > 0 ? 0.58 : -0.44, T.black, T.dark, 14);
    }
    return this;
  }
  /** What is nearly flat gets smoothed: the nose is curved, the edges of a box are not. */
  private smoothOut(): number[] {
    const n = this.nor,
      en = new Map<string, number[]>(),
      out = [...n];
    for (let i = 0; i < n.length; i += 3) {
      const k = `${Math.round(this.pos[i]! * 200)},${Math.round(this.pos[i + 1]! * 200)},${Math.round(this.pos[i + 2]! * 200)}`;
      (en.get(k) ?? en.set(k, []).get(k)!).push(i);
    }
    for (const v of en.values())
      for (const i of v) {
        let x = 0,
          y = 0,
          z = 0;
        for (const j of v)
          if (n[i]! * n[j]! + n[i + 1]! * n[j + 1]! + n[i + 2]! * n[j + 2]! > 0.78) {
            x += n[j]!;
            y += n[j + 1]!;
            z += n[j + 2]!;
          }
        const l = Math.hypot(x, y, z) || 1;
        out[i] = x / l;
        out[i + 1] = y / l;
        out[i + 2] = z / l;
      }
    return out;
  }
  geo(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [k, v] of [
      ['position', this.pos],
      ['normal', this.smoothOut()],
      ['color', this.col],
    ] as const)
      g.setAttribute(k, new BufferAttribute(new Float32Array(v), 3));
    return g;
  }
}
/** Section of a passenger car: skirt, side with its window band and curved roof. `w` and `h` narrow it at the nose. */
const section = (w = 1, h = 1, y0 = 0.45): [number, number][] => {
  const x = 1.45 * w,
    y = (v: number) => y0 + (v - 0.45) * h;
  const m: [number, number][] = [
    [x * 0.9, y0],
    [x, y(0.95)],
    [x, y(1.35)],
    [x, y(1.75)],
    [x * 0.985, y(2.65)],
    [x * 0.93, y(3.1)],
    [x * 0.72, y(3.5)],
    [x * 0.36, y(3.68)],
  ];
  return [...m.map(([a, b]): [number, number] => [-a, b]), [0, y(3.72)], ...[...m].reverse()];
};
/** Which face of the profile is window (4) or band (3), on both sides. */
const strip = (i: number) => Math.min(i, 17 - i);
function passengers(): BufferGeometry {
  const c = new SheetMetal(),
    L = 6.35,
    z: number[] = [-L];
  for (let k = 0; k < 6; k++) {
    const o = -4.7 + k * 1.72;
    z.push(o, o + 1.36);
  }
  z.push(L);
  c.hull(
    z.map((q) => ({ z: q, profile: section() })),
    (i, q) => {
      const b = strip(i);
      if (!i) return T.dark;
      if (b === 1) return T.grey;
      if (b === 3) return T.band;
      if (b === 4) return Array.from({ length: 6 }, (_, k) => -4.7 + k * 1.72).some((o) => q > o && q < o + 1.36) ? T.windshield : T.white;
      return b >= 7 ? T.lightTone : T.white;
    },
  );
  for (const s of [-1, 1]) c.bounds(0.012, 0.98, 2.75, 5.62, 6.22, T.grey, s * 1.452);
  c.bounds(0.85, 0.8, 3.3, -6.6, 6.6, T.black);
  c.bounds(0.6, 3.68, 3.86, -2.4, 1.6, T.grey);
  return c.bogie(6.2).geo();
}
function head(): BufferGeometry {
  const c = new SheetMetal(),
    S = [
      [-9.95, 0.36, 0.2],
      [-9.85, 0.5, 0.27],
      [-9.6, 0.63, 0.35],
      [-9.2, 0.745, 0.44],
      [-8.7, 0.83, 0.54],
      [-8.1, 0.895, 0.655],
      [-7.5, 0.935, 0.765],
      [-6.9, 0.965, 0.86],
      [-6.3, 0.985, 0.935],
      [-5.7, 0.996, 0.98],
      [-5.1, 1, 1],
    ] as const,
    cuts = [...S.map(([z, w, h]) => ({ z, profile: section(w, h) })), ...[-4.5, -3.3, 1, 6, 9.6].map((z) => ({ z, profile: section() }))];
  c.hull(cuts, (i, z, k) => {
    const b = strip(i);
    if (!i) return k ? T.dark : T.white;
    if (b === 1) return T.grey;
    if (z > -8.4 && z < -6.0 && b >= 6) return T.windshield;
    if (z > -7.2 && z < -6.0 && b === 5) return T.windshield;
    if (b === 3) return T.band;
    if (z > -3.3 && z < 6 && b === 4) return T.lightTone;
    return b >= 7 && z > -5 ? T.lightTone : T.white;
  });
  for (const s of [-1, 1]) {
    c.bounds(0.13, 1.0, 1.13, -9.6, -9.2, T.headlight, s * 0.72);
    c.bounds(0.012, 1.0, 2.7, -4.3, -3.6, T.grey, s * 1.455);
    c.bounds(0.012, 1.95, 2.5, -4.15, -3.75, T.windshield, s * 1.468);
  }
  c.bounds(0.75, 3.7, 3.98, -1.5, 5.5, T.grey);
  return c.bogie(-5.6).bogie(6.4).geo();
}
function engineCar(): BufferGeometry {
  const c = new SheetMetal(),
    P = (w: number, h: number): [number, number][] => {
      const x = 1.46 * w,
        y = (v: number) => 0.85 + (v - 0.85) * h,
        m: [number, number][] = [
          [x, 0.85],
          [x, y(1.2)],
          [x, y(1.5)],
          [x, y(2.15)],
          [x * 0.99, y(3.0)],
          [x * 0.95, y(3.4)],
          [x * 0.8, y(3.75)],
          [x * 0.4, y(3.88)],
        ];
      return [...m.map(([a, b]): [number, number] => [-a, b]), [0, y(3.9)], ...[...m].reverse()];
    };
  // Front end in two planes: the lower one drops straight and the windscreen rakes back.
  const tilt = (z: number, s: number): P3[][] => [
    [
      [-1.42, 0.85, z],
      [1.42, 0.85, z],
      [1.42, 2.15, z + s * 0.12],
      [-1.42, 2.15, z + s * 0.12],
    ],
    [
      [-1.42, 2.15, z + s * 0.12],
      [1.42, 2.15, z + s * 0.12],
      [1.36, 3.35, z + s * 0.75],
      [-1.36, 3.35, z + s * 0.75],
    ],
    [
      [-1.36, 3.35, z + s * 0.75],
      [1.36, 3.35, z + s * 0.75],
      [0.6, 3.88, z + s * 1.0],
      [-0.6, 3.88, z + s * 1.0],
    ],
  ];
  c.hull(
    [-8.4, -7.0, -6.3, -4.6, 4.6, 6.3, 7.0, 8.4].map((z) => ({ z, profile: P(1, 1) })),
    (i, z) => {
      const b = strip(i),
        tip = Math.abs(z) > 4.6;
      if (!i) return T.yellow;
      if (b <= 1) return T.dark;
      if (tip && Math.abs(z) > 6.3 && Math.abs(z) < 7.0 && b === 4) return T.windshield;
      if (b === 3) return T.yellow;
      if (!tip && b === 4) return T.dark;
      return b >= 6 ? T.grey : T.lightTone;
    },
  );
  for (const s of [1, -1]) {
    const z = -9.4 * s,
      [lowPart, windshield, front] = tilt(z, s) as [P3[], P3[], P3[]];
    c.face(lowPart, T.yellow, [0, 0, -s]);
    c.face(windshield, T.dark, [0, 0, -s]);
    c.face(front, T.lightTone, [0, 0.5, -s]);
    for (const l of [-1, 1]) {
      c.face(
        [
          [l * 1.42, 0.85, z],
          [l * 1.42, 2.15, z + s * 0.12],
          [l * 1.36, 3.35, z + s * 0.75],
          [l * 1.36, 3.35, z + s * 1.05],
          [l * 1.46, 2.15, z + s * 1.0],
          [l * 1.46, 0.85, z + s * 1.0],
        ],
        T.lightTone,
        [l, 0, 0],
      );
      c.face(
        [
          [l * 0.1, 2.3, z + s * 0.185],
          [l * 1.22, 2.3, z + s * 0.185],
          [l * 1.18, 3.2, z + s * 0.66],
          [l * 0.1, 3.2, z + s * 0.66],
        ],
        T.windshield,
        [0, 0, -s],
      );
      c.bounds(
        0.16,
        1.25,
        1.45,
        Math.min(z - s * 0.03, z + s * 0.1),
        Math.max(z - s * 0.03, z + s * 0.1),
        s > 0 ? T.headlight : T.taillight,
        l * 1.05,
      );
      c.vibe(1.02, z - s * 0.25, 0.2, l * 0.85 - 0.05, l * 0.85 + 0.05, T.black, T.dark, 10);
    }
    c.bounds(1.35, 0.4, 0.85, Math.min(z + s * 0.1, z + s * 1.2), Math.max(z + s * 0.1, z + s * 1.2), T.dark);
  }
  c.bounds(0.9, 3.86, 4.15, -3.6, 3.6, T.grey).bounds(1.2, 0.45, 0.88, -2.2, 2.2, T.dark);
  return c.bogie(-5).bogie(5).geo();
}
const caps = (c: SheetMetal, L: number) => {
  for (const s of [-1, 1])
    for (const l of [-1, 1]) c.bounds(0.09, 0.95, 1.13, s > 0 ? L : -L - 0.35, s > 0 ? L + 0.35 : -L, T.black, l * 0.85);
  return c;
};
function hopper(): BufferGeometry {
  const c = new SheetMetal(),
    L = 6.2;
  c.bounds(1.2, 0.85, 1.12, -L, L, T.dark);
  for (const l of [-1, 1]) {
    c.face(
      [
        [l * 0.95, 1.12, -4.4],
        [l * 0.95, 1.12, 4.4],
        [l * 1.42, 1.95, 5.7],
        [l * 1.42, 1.95, -5.7],
      ],
      T.hopper,
      [l, -0.4, 0],
    );
    c.face(
      [
        [l * 1.42, 1.95, -5.7],
        [l * 1.42, 1.95, 5.7],
        [l * 1.42, 3.35, 5.7],
        [l * 1.42, 3.35, -5.7],
      ],
      T.hopper,
      [l, 0, 0],
    );
    for (let k = 0; k <= 8; k++) c.bounds(0.05, 1.8, 3.35, -5.7 + k * 1.41, -5.6 + k * 1.41, T.rust, l * 1.46);
    c.bounds(0.07, 3.28, 3.42, -5.75, 5.75, T.rust, l * 1.44);
  }
  for (const s of [-1, 1]) {
    c.face(
      [
        [-0.95, 1.12, s * 4.4],
        [0.95, 1.12, s * 4.4],
        [1.42, 1.95, s * 5.7],
        [-1.42, 1.95, s * 5.7],
      ],
      T.rust,
      [0, -0.4, s],
    );
    c.face(
      [
        [-1.42, 1.95, s * 5.7],
        [1.42, 1.95, s * 5.7],
        [1.42, 3.35, s * 5.7],
        [-1.42, 3.35, s * 5.7],
      ],
      T.hopper,
      [0, 0, s],
    );
  }
  // Coal: heaps, not a flat lid.
  for (let k = 0; k < 6; k++) {
    const a = -5.6 + k * 1.866,
      b = a + 1.866,
      summit: P3 = [0.1 * (k % 2 ? 1 : -1), 3.62 + 0.1 * (k % 3), (a + b) / 2];
    for (const [p, q] of [
      [
        [-1.4, a],
        [1.4, a],
      ],
      [
        [1.4, a],
        [1.4, b],
      ],
      [
        [1.4, b],
        [-1.4, b],
      ],
      [
        [-1.4, b],
        [-1.4, a],
      ],
    ] as [number, number][][])
      c.face([[p![0], 3.2, p![1]], [q![0], 3.2, q![1]], summit], T.black, [0, 1, 0]);
  }
  return caps(c, L).bogie(-4.5).bogie(4.5).geo();
}
function coils(): BufferGeometry {
  const c = new SheetMetal(),
    L = 6.2;
  c.bounds(1.35, 0.95, 1.25, -L, L, T.rust);
  for (let k = 0; k < 5; k++) {
    const z = -4.6 + k * 2.3,
      r = k % 2 ? 0.78 : 0.92;
    c.vibe(1.32 + r, z, r, -0.75, 0.75, T.steel, T.grey, 22);
    c.vibe(1.32 + r, z, r * 0.36, -0.762, 0.762, T.black, T.black, 12);
    for (const s of [-1, 1]) c.bounds(1.2, 1.25, 1.55, z + s * r * 0.72 - 0.08, z + s * r * 0.72 + 0.08, T.dark);
  }
  for (const s of [-1, 1]) c.bounds(1.3, 1.25, 2.5, s * 6.05 - 0.05, s * 6.05 + 0.05, T.rust);
  return caps(c, L).bogie(-4.5).bogie(4.5).geo();
}
function container(color: Color3): BufferGeometry {
  const c = new SheetMetal(),
    L = 6.4;
  c.bounds(1.25, 0.95, 1.2, -L, L, T.dark);
  const n = 40,
    z = (i: number) => -6.05 + (12.1 * i) / n;
  for (const l of [-1, 1])
    for (let i = 0; i < n; i++) {
      const a = l * (i % 2 ? 1.2 : 1.165),
        b = l * (i % 2 ? 1.165 : 1.2);
      c.face(
        [
          [a, 1.35, z(i)],
          [a, 3.75, z(i)],
          [b, 3.75, z(i + 1)],
          [b, 1.35, z(i + 1)],
        ],
        color,
        [l, 0, 0],
      );
    }
  c.bounds(1.22, 1.22, 1.36, -6.08, 6.08, color).bounds(1.22, 3.74, 3.84, -6.08, 6.08, color);
  for (const s of [-1, 1]) {
    for (const l of [-1, 1]) c.bounds(0.07, 1.22, 3.84, s * 6.02 - 0.07, s * 6.02 + 0.07, color, l * 1.16);
    c.bounds(1.15, 1.35, 3.75, s * 6.0 - 0.02, s * 6.0 + 0.02, color);
  }
  return caps(c, L).bogie(-4.6).bogie(4.6).geo();
}

type Railcar = 'head' | 'passengers' | 'locomotive' | 'hopper' | 'coils' | 'blue' | 'red' | 'green';
/** Half the length, with its gap to the next one. */
const MID: Record<Railcar, number> = {
    head: 9.95,
    passengers: 6.6,
    locomotive: 9.75,
    hopper: 6.6,
    coils: 6.6,
    blue: 6.8,
    red: 6.8,
    green: 6.8,
  },
  MAKE: Record<Railcar, () => BufferGeometry> = {
    head,
    passengers,
    locomotive: engineCar,
    hopper,
    coils,
    blue: () => container(T.blue),
    red: () => container(T.red),
    green: () => container(T.green),
  };
export type Part = { t: Railcar; /** Meters from the tip of the train to its center. */ en: number; reversed: boolean };
export function formUp(travels: boolean, rng: () => number): { parts: Part[]; extent: number; v: number } {
  const charge = rng(),
    tail: Railcar[] = travels
      ? ['head', ...Array.from({ length: 7 }, (): Railcar => 'passengers'), 'head']
      : [
          'locomotive',
          ...Array.from({ length: 12 }, (): Railcar =>
            charge < 0.4 ? 'hopper' : charge < 0.7 ? 'coils' : (['blue', 'red', 'green'] as const)[Math.floor(rng() * 3)]!,
          ),
        ];
  let s = 0;
  const parts = tail.map((t, i): Part => {
    const en = s + MID[t];
    s = en + MID[t];
    return { t, en, reversed: travels && i === tail.length - 1 };
  });
  return { parts, extent: s, v: travels ? 25 : 15.5 };
}
/** Rail elevation above the map line. */
const LANE = 0.43,
  NEAR = 230,
  EVERY = 150;
export class Train {
  readonly group = new Group();
  private meshes = new Map<Railcar, InstancedMesh>();
  private track: Path | null = null;
  private train: ReturnType<typeof formUp> | null = null;
  private s = 0;
  private missing: number;
  private travels = false;
  private material: MeshLambertMaterial;
  /** Meters to the cyclist; Infinity if there is none. */ near = Infinity;
  constructor(
    c: Commons,
    private tracksList: () => readonly { points: P3[] }[],
    private rng: () => number = Math.random,
    private every = EVERY,
  ) {
    this.group.name = 'train';
    this.missing = 6 + rng() * 25;
    this.travels = rng() < 0.5;
    this.material = inValley(new MeshLambertMaterial({ vertexColors: true }), c, {
      keyName: 'train',
      vertex: [
        'attribute vec2 aCut; varying vec2 vCorte; varying float vLargo; varying vec3 vNorT;',
        'vCorte = aCut; vLargo = position.z; vNorT = mat3(modelMatrix) * mat3(instanceMatrix) * normal;',
      ],
      fragment: 'varying vec2 vCorte; varying float vLargo; varying vec3 vNorT;', // what has not yet come out of the tunnel is not seen
      color:
        'if (vLargo < vCorte.x || vLargo > vCorte.y) discard; float glass = 1.0 - smoothstep(0.004, 0.02, diffuseColor.r); { float s = texture2D(uNoise, vec2(vLargo * 0.11, vWorld.y * 0.35)).r; diffuseColor.rgb *= 0.86 + 0.24 * s; }',
      final:
        '{ vec3 V = normalize(vWorld - cameraPosition), N = normalize(vNorT), R = reflect(V, N); float f = (0.04 + 0.5 * pow(1.0 - max(-dot(V, N), 0.0), 5.0)) * (1.0 + 2.2 * glass); vec3 sky = mix(vec3(0.16, 0.18, 0.14), mix(vec3(0.62, 0.68, 0.72), vec3(0.24, 0.34, 0.47), smoothstep(0.05, 0.7, R.y)), smoothstep(-0.05, 0.12, R.y)); gl_FragColor.rgb = mix(gl_FragColor.rgb, sky, min(f, 0.8)); }',
    });
  }
  private mesh(t: Railcar): InstancedMesh {
    let o = this.meshes.get(t);
    if (o) return o;
    const g = MAKE[t](),
      n = 14;
    g.setAttribute('aCut', new InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(DynamicDrawUsage));
    o = new InstancedMesh(g, this.material, n);
    o.instanceMatrix.setUsage(DynamicDrawUsage);
    o.frustumCulled = false;
    o.castShadow = o.receiveShadow = true;
    o.name = 'train';
    this.meshes.set(t, o);
    this.group.add(o);
    return o;
  }
  /** Builds all the train cars now, not when the first one appears. */
  prepare(): void {
    for (const t of Object.keys(MAKE) as Railcar[]) this.mesh(t);
  }
  restart(): void {
    this.track = this.train = null;
    this.missing = 6 + this.rng() * 25;
    this.near = Infinity;
    this.group.visible = false;
  }
  private a = new Vector3();
  private b = new Vector3();
  private z = new Vector3();
  private x = new Vector3();
  private y = new Vector3();
  private m = new Matrix4();
  /** `rider`: the cyclist. `ahead`: where the cyclist will be passing in a while. */
  move(rider: Vector3, ahead: { x: number; z: number }, dt: number): void {
    if (!this.train || !this.track) {
      this.near = Infinity;
      this.group.visible = false;
      if ((this.missing -= dt) > 0) return;
      const track = keepGoing(this.tracksList(), ahead.x, ahead.z, NEAR);
      if (!track || track.extent < 500) {
        this.missing = 12;
        return;
      }
      if (this.rng() < 0.5) {
        track.p.reverse();
        track.s = track.s.map((q) => track.extent - q).reverse();
      }
      this.track = track;
      this.travels = !this.travels;
      this.train = formUp(this.travels, this.rng);
      this.s = 0;
    }
    const { parts, extent, v } = this.train,
      track = this.track;
    this.s += v * dt;
    if (this.s - extent > track.extent) {
      this.train = this.track = null;
      this.missing = this.every * (0.6 + 0.8 * this.rng());
      this.group.visible = false;
      this.near = Infinity;
      return;
    }
    this.group.visible = true;
    this.near = Infinity;
    const count = new Map<Railcar, number>();
    for (const o of this.meshes.values()) o.count = 0;
    for (const p of parts) {
      const s = this.s - p.en,
        h = MID[p.t];
      if (s + h < 0 || s - h > track.extent) continue;
      const o = this.mesh(p.t),
        n = count.get(p.t) ?? 0,
        spin = p.reversed ? -1 : 1;
      count.set(p.t, n + 1);
      onTheWay(track, s + h * 0.7, this.a);
      onTheWay(track, s - h * 0.7, this.b);
      this.z.copy(this.b).sub(this.a).normalize().multiplyScalar(spin);
      this.x.set(this.z.z, 0, -this.z.x).normalize();
      this.y.copy(this.z).cross(this.x);
      this.a.add(this.b).multiplyScalar(0.5);
      this.a.y += LANE;
      this.m.makeBasis(this.x, this.y, this.z).setPosition(this.a);
      o.setMatrixAt(n, this.m);
      o.count = n + 1;
      this.near = Math.min(this.near, this.a.distanceTo(rider));
      const [lo, hi] = [-(track.extent - s), s];
      (o.geometry.getAttribute('aCut') as InstancedBufferAttribute).setXY(n, spin > 0 ? lo : -hi, spin > 0 ? hi : -lo);
    }
    for (const o of this.meshes.values()) {
      o.visible = o.count > 0;
      if (o.count) {
        o.instanceMatrix.needsUpdate = true;
        o.geometry.getAttribute('aCut').needsUpdate = true;
      }
    }
  }
  /** Passenger or freight. */ get isPassenger(): boolean {
    return this.travels;
  }
  get happening(): boolean {
    return !!this.train;
  }
  closeUp(): void {
    for (const o of this.meshes.values()) {
      o.geometry.dispose();
      o.dispose();
    }
    this.material.dispose();
  }
}
