import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DataTexture,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { inValley, type Commons } from './light';

/** Road cyclist modeled in code, life size and facing -z. Colors go in the vertices: a single material. */
const C = {
  jersey: 0x8c9f35,
  dark: 0x4d5a1c,
  cream: 0xe9e4d2,
  bibShorts: 0x15181a,
  skin: 0xb07a58,
  sock: 0xeceae2,
  shoeItem: 0xdcdad3,
  sole: 0x1b1d1f,
  hull: 0xe6e5de,
  gap: 0x1c1f20,
  glove: 0x1d2022,
  onFrame: 0x27404a,
  carbon: 0x17191b,
  metal: 0x9aa0a3,
  rubber: 0x101112,
  light: 0xc2261c,
  waterBottle: 0xdfe3df,
};
const v = (x: number, y: number, z: number) => new Vector3(x, y, z),
  color = (h: number) => new Color(h);
/** Section: center, half width, half depth and forward offset of the curve. */
type RingShape = [p: Vector3, width: number, background: number];

export class Part {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** Smooth sleeve over several sections. `tint` gives the color of each segment, with a clean cut between segments. */
  sleeveMesh(
    a: readonly RingShape[],
    tint: (t: number, spin: number) => number,
    faces = 18,
    steps = 5,
    cover = true,
    bumps: (t: number, spin: number) => number = () => 1,
  ): this {
    const centerline = new CatmullRomCurve3(
        a.map((q) => q[0]),
        false,
        'centripetal',
      ),
      N = (a.length - 1) * steps,
      f: { c: Vector3; x: Vector3; y: Vector3; w: number; d: number }[] = [];
    let side = Math.abs(centerline.getTangent(0).x) > 0.95 ? v(0, 0, 1) : v(1, 0, 0); // a single tube from side to side came to nothing
    for (let i = 0; i <= N; i++) {
      const t = i / N,
        k = Math.min(a.length - 2, Math.floor(t * (a.length - 1))),
        u = t * (a.length - 1) - k,
        s = u * u * (3 - 2 * u),
        T = centerline.getTangent(t);
      side = side.clone().addScaledVector(T, -side.dot(T)).normalize();
      f.push({
        c: centerline.getPoint(t),
        x: side,
        y: T.clone().cross(side).normalize(),
        w: a[k]![1] + (a[k + 1]![1] - a[k]![1]) * s,
        d: a[k]![2] + (a[k + 1]![2] - a[k]![2]) * s,
      });
    }
    const point = (i: number, j: number) => {
      const q = f[i]!,
        g = (j / faces) * Math.PI * 2,
        r = bumps(i / N, g);
      return q.c
        .clone()
        .addScaledVector(q.x, Math.cos(g) * q.w * r)
        .addScaledVector(q.y, Math.sin(g) * q.d * r);
    };
    const normal = (i: number, j: number) => {
      const a1 = point(Math.min(N, i + 1), j).sub(point(Math.max(0, i - 1), j)),
        b1 = point(i, j + 1).sub(point(i, j - 1));
      return b1.cross(a1).normalize();
    };
    for (let i = 0; i < N; i++)
      for (let j = 0; j < faces; j++) {
        const c = color(tint((i + 0.5) / N, ((j + 0.5) / faces) * Math.PI * 2)),
          b = this.pos.length / 3;
        for (const [p, q] of [
          [i, j],
          [i, j + 1],
          [i + 1, j + 1],
          [i + 1, j],
        ] as const) {
          this.pos.push(...point(p, q).toArray());
          this.nor.push(...normal(p, q).toArray());
          this.col.push(c.r, c.g, c.b);
        }
        this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    if (cover)
      for (const i of [0, N]) {
        const s = i ? 1 : -1,
          n = centerline.getTangent(i / N).multiplyScalar(s),
          c = color(tint(i ? 1 : 0, 0)),
          b = this.pos.length / 3;
        for (let j = -1; j < faces; j++) {
          const p = j < 0 ? f[i]!.c : point(i, j);
          this.pos.push(...p.toArray());
          this.nor.push(...n.toArray());
          this.col.push(c.r, c.g, c.b);
        }
        for (let j = 0; j < faces; j++) {
          const p = b + 1 + j,
            q = b + 1 + ((j + 1) % faces);
          this.idx.push(...(s > 0 ? [b, p, q] : [b, q, p]));
        }
      }
    return this;
  }
  tube(a: Vector3, b: Vector3, r: number, c: number, r2 = r, faces = 8): this {
    return this.sleeveMesh(
      [
        [a, r, r],
        [b, r2, r2],
      ],
      () => c,
      faces,
      1,
    );
  }
  curve(p: Vector3[], r: number, c: number, faces = 8): this {
    return this.sleeveMesh(
      p.map((q): RingShape => [q, r, r]),
      () => c,
      faces,
      4,
    );
  }
  geo(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setIndex(this.idx);
    return g;
  }
}
/** Closed ring around the x axis. */
export function hoop(p: Part, R: number, width: number, high: number, c: number, laps = 40, faces = 8): void {
  const col = color(c),
    b = p.pos.length / 3;
  for (let i = 0; i <= laps; i++)
    for (let j = 0; j < faces; j++) {
      const a = (i / laps) * Math.PI * 2,
        g = (j / faces) * Math.PI * 2,
        r = R + Math.cos(g) * high,
        n = v(Math.sin(g) / width, (Math.cos(g) * Math.cos(a)) / high, (Math.cos(g) * Math.sin(a)) / high).normalize();
      p.pos.push(Math.sin(g) * width, Math.cos(a) * r, Math.sin(a) * r);
      p.nor.push(...n.toArray());
      p.col.push(col.r, col.g, col.b);
    }
  for (let i = 0; i < laps; i++)
    for (let j = 0; j < faces; j++) {
      const q = (j + 1) % faces,
        A = b + i * faces;
      p.idx.push(A + j, A + faces + j, A + q, A + q, A + faces + j, A + faces + q);
    }
}

const CENTERLINE = v(0, 0.275, 0.07),
  WHEEL = 0.34,
  CRANK = 0.1725,
  THIGH = 0.425,
  CALF = 0.415,
  ARM = 0.27,
  FOREARM = 0.25,
  REAR_WHEEL = 0.485,
  FRONT_WHEEL = -0.5;
const PELVIS = v(0, 0.965, 0.215),
  NAPE = v(0, 1.405, -0.208),
  HIP = (s: number) => v(s * 0.082, 0, 0),
  SHOULDER = (s: number) => v(s * 0.172, 0.387, -0.383),
  HAND = (s: number) => v(s * 0.205, 1.0, -0.435),
  DOWN_HAND = (s: number) => v(s * 0.212, 0.845, -0.395);

function bicycle(): BufferGeometry {
  const p = new Part(),
    saddle = v(0, 0.885, 0.262),
    dir = v(0, 0.8, -0.345),
    dirB = v(0, 0.655, -0.375),
    T = v(0, WHEEL, REAR_WHEEL),
    D = v(0, WHEEL, FRONT_WHEEL),
    c = C.onFrame;
  p.tube(CENTERLINE, dirB.clone().add(v(0, 0.03, 0.006)), 0.026, c, 0.024, 12);
  p.tube(CENTERLINE, v(0, 0.755, 0.212), 0.018, c, 0.016, 10);
  p.tube(v(0, 0.735, 0.206), dir.clone().add(v(0, -0.02, 0.004)), 0.016, c, 0.019, 10);
  p.tube(dirB, dir, 0.022, c, 0.02, 12);
  p.tube(v(0, 0.75, 0.21), saddle, 0.0135, C.carbon);
  for (const s of [-1, 1]) {
    p.curve([CENTERLINE.clone().add(v(s * 0.028, 0, 0.02)), v(s * 0.034, 0.305, 0.25), T.clone().setX(s * 0.066)], 0.0095, c);
    p.curve([v(s * 0.012, 0.71, 0.215), v(s * 0.034, 0.56, 0.32), T.clone().setX(s * 0.066)], 0.007, c);
    p.curve([dirB.clone().add(v(s * 0.018, 0, 0)), v(s * 0.047, 0.6, -0.405), D.clone().setX(s * 0.05)], 0.011, C.carbon);
    // Road handlebar: tops, brake hood and drops.
    p.curve(
      [
        v(0, 0.925, -0.395),
        v(s * 0.13, 0.925, -0.4),
        v(s * 0.198, 0.925, -0.405),
        v(s * 0.205, 0.922, -0.45),
        v(s * 0.207, 0.89, -0.49),
        v(s * 0.209, 0.835, -0.475),
        v(s * 0.212, 0.805, -0.42),
        v(s * 0.213, 0.802, -0.365),
      ],
      0.0145,
      C.rubber,
      9,
    );
    p.sleeveMesh(
      [
        [v(s * 0.205, 0.93, -0.44), 0.016, 0.018],
        [v(s * 0.205, 0.952, -0.49), 0.017, 0.021],
        [v(s * 0.204, 0.985, -0.527), 0.013, 0.015],
      ],
      () => C.rubber,
      10,
      4,
    );
    p.curve([v(s * 0.206, 0.95, -0.515), v(s * 0.21, 0.88, -0.533), v(s * 0.212, 0.825, -0.505)], 0.006, C.metal, 6);
  }
  p.tube(dir, v(0, 0.925, -0.352), 0.015, C.carbon);
  p.tube(v(0, 0.915, -0.35), v(0, 0.925, -0.4), 0.017, C.carbon);
  p.sleeveMesh(
    [
      [v(0, 0.905, 0.385), 0.066, 0.018],
      [v(0, 0.915, 0.33), 0.07, 0.021],
      [v(0, 0.908, 0.24), 0.034, 0.02],
      [v(0, 0.905, 0.13), 0.02, 0.014],
    ],
    () => C.rubber,
    14,
    5,
  ); // saddle
  p.sleeveMesh(
    [
      [v(0, 0.972, -0.445), 0.024, 0.006],
      [v(0, 0.985, -0.4), 0.024, 0.007],
    ],
    () => C.rubber,
    8,
    2,
  ); // bike computer
  p.tube(v(0, 0.74, 0.232), v(0, 0.785, 0.246), 0.013, C.light, 0.013, 10); // rear light
  p.sleeveMesh(
    [
      [v(0, 0.42, -0.075), 0.036, 0.036],
      [v(0, 0.53, -0.155), 0.036, 0.036],
      [v(0, 0.555, -0.173), 0.022, 0.022],
      [v(0, 0.58, -0.191), 0.02, 0.02],
    ],
    () => C.waterBottle,
    12,
    3,
  );
  for (let i = 0; i < 6; i++)
    p.tube(
      T.clone().add(v(0.032 + i * 0.0045, 0, 0)),
      T.clone().add(v(0.0345 + i * 0.0045, 0, 0)),
      0.058 - i * 0.006,
      C.metal,
      0.058 - i * 0.006,
      18,
    );
  p.curve([T.clone().add(v(0.058, -0.03, 0.01)), v(0.06, 0.235, 0.515), v(0.055, 0.165, 0.495)], 0.011, C.carbon, 7);
  p.tube(v(0.047, 0.4, REAR_WHEEL - 0.02), CENTERLINE.clone().add(v(0.047, 0.094, 0)), 0.0045, C.carbon, 0.0045, 5);
  p.tube(v(0.05, 0.18, 0.485), CENTERLINE.clone().add(v(0.047, -0.094, 0)), 0.0045, C.carbon, 0.0045, 5); // chain
  return p.geo();
}
function wheel(): BufferGeometry {
  const p = new Part();
  hoop(p, WHEEL - 0.013, 0.0135, 0.0135, C.rubber, 48, 8);
  hoop(p, WHEEL - 0.044, 0.011, 0.022, C.carbon, 48, 8);
  p.tube(v(-0.045, 0, 0), v(0.045, 0, 0), 0.016, C.metal, 0.016, 10);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2,
      s = i % 2 ? 1 : -1;
    p.tube(
      v(s * 0.034, Math.cos(a + s * 0.25) * 0.016, Math.sin(a + s * 0.25) * 0.016),
      v(0, Math.cos(a) * (WHEEL - 0.06), Math.sin(a) * (WHEEL - 0.06)),
      0.0014,
      C.metal,
      0.0014,
      3,
    );
  }
  return p.geo();
}
/** Chainring and cranks around their axle. The right one, down when the rotation is zero. */
function bottomBracket(): BufferGeometry {
  const p = new Part();
  p.tube(v(-0.07, 0, 0), v(0.07, 0, 0), 0.016, C.carbon, 0.016, 10);
  hoop(p, 0.09, 0.003, 0.008, C.metal, 40, 6);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.6;
    p.tube(v(0.047, 0, 0), v(0.047, Math.cos(a) * 0.088, Math.sin(a) * 0.088), 0.009, C.carbon);
  }
  const chainring = p.geo(),
    q = chainring.getAttribute('position');
  for (let i = 0; i < q.count; i++) if (Math.abs(q.getX(i)) < 0.0031) q.setX(i, q.getX(i) + 0.047);
  const b = new Part();
  for (const s of [-1, 1]) {
    b.sleeveMesh(
      [
        [v(s * 0.066, 0, 0), 0.008, 0.017],
        [v(s * 0.074, -s * CRANK, 0), 0.007, 0.012],
      ],
      () => C.carbon,
      8,
      3,
    );
    b.tube(v(s * 0.078, -s * CRANK, 0), v(s * 0.125, -s * CRANK, 0), 0.009, C.metal);
  }
  return mergeGeometries([chainring, b.geo()]);
}
function torso(): BufferGeometry {
  const p = new Part(),
    back: RingShape[] = [
      [v(0, 0.915, 0.262), 0.098, 0.072],
      [v(0, 0.955, 0.258), 0.146, 0.114],
      [v(0, 1.03, 0.205), 0.155, 0.12],
      [v(0, 1.125, 0.105), 0.14, 0.104],
      [v(0, 1.225, 0.005), 0.153, 0.112],
      [v(0, 1.315, -0.095), 0.18, 0.112],
      [v(0, 1.368, -0.165), 0.172, 0.088],
      [v(0, 1.405, -0.208), 0.092, 0.068],
      [v(0, 1.425, -0.226), 0.062, 0.06],
    ];
  p.sleeveMesh(
    back,
    (t, g) => {
      const side = Math.abs(Math.cos(g));
      return t < 0.285
        ? C.bibShorts
        : t > 0.965
          ? C.cream
          : t > 0.6 && t < 0.665
            ? C.cream
            : t < 0.32
              ? C.dark
              : side > 0.9 && t < 0.6
                ? C.dark
                : C.jersey;
    },
    28,
    7,
  );
  // Three pockets on the lower back, with what's carried inside.
  for (const [x, w, h] of [
    [-0.075, 0.032, 0.075],
    [0, 0.034, 0.09],
    [0.075, 0.032, 0.07],
  ] as const) {
    const below = v(x, 1.092 - Math.abs(x) * 0.25, 0.268 - Math.abs(x) * 0.38),
      climbs = v(0, 0.72, -0.69).multiplyScalar(h);
    p.sleeveMesh(
      [
        [below, w * 0.8, 0.012],
        [below.clone().addScaledVector(climbs, 0.5), w, 0.024],
        [below.clone().add(climbs), w * 0.95, 0.013],
      ],
      (t) => (t > 0.86 ? C.cream : C.jersey),
      12,
      4,
    );
  }
  for (const s of [-1, 1])
    p.sleeveMesh(
      [
        [v(s * 0.118, 1.362, -0.15), 0.06, 0.066],
        [v(s * 0.168, 1.352, -0.166), 0.059, 0.063],
        [v(s * 0.196, 1.338, -0.174), 0.04, 0.044],
      ],
      () => C.jersey,
      14,
      4,
    );
  return p.geo();
}
/** Neck, head and helmet: separate so it keeps looking ahead when crouching. */
function head(): BufferGeometry {
  const p = new Part();
  p.sleeveMesh(
    [
      [v(0, 1.405, -0.212), 0.056, 0.056],
      [v(0, 1.455, -0.247), 0.053, 0.056],
      [v(0, 1.5, -0.268), 0.056, 0.062],
    ],
    () => C.skin,
    14,
    3,
  );
  // Head and helmet: five ventilation channels and a tapered rear.
  p.sleeveMesh(
    [
      [v(0, 1.43, -0.325), 0.03, 0.03],
      [v(0, 1.465, -0.315), 0.062, 0.078],
      [v(0, 1.525, -0.295), 0.076, 0.096],
      [v(0, 1.585, -0.283), 0.072, 0.09],
    ],
    () => C.skin,
    16,
    4,
  );
  for (const s of [-1, 1])
    p.sleeveMesh(
      [
        [v(s * 0.074, 1.497, -0.275), 0.008, 0.013],
        [v(s * 0.083, 1.527, -0.268), 0.01, 0.019],
        [v(s * 0.08, 1.55, -0.268), 0.007, 0.012],
      ],
      () => C.skin,
      8,
      3,
    );
  const channel = (g: number) => Math.cos(g * 7);
  p.sleeveMesh(
    [
      [v(0, 1.578, -0.432), 0.03, 0.018],
      [v(0, 1.592, -0.4), 0.074, 0.048],
      [v(0, 1.597, -0.335), 0.096, 0.078],
      [v(0, 1.588, -0.255), 0.099, 0.086],
      [v(0, 1.568, -0.178), 0.084, 0.068],
      [v(0, 1.548, -0.128), 0.045, 0.032],
    ],
    (t, g) => (Math.sin(g) * 1 < -0.35 ? C.gap : channel(g) < -0.45 && t > 0.14 && t < 0.86 ? C.gap : C.hull),
    42,
    6,
    true,
    (t, g) => 1 + (channel(g) < -0.45 && t > 0.14 && t < 0.86 ? -0.07 : 0.015),
  );
  return p.geo();
}
function hand(s: number): BufferGeometry {
  const p = new Part();
  {
    p.sleeveMesh(
      [
        [HAND(s), 0.027, 0.023],
        [v(s * 0.206, 0.992, -0.465), 0.037, 0.024],
        [v(s * 0.206, 0.975, -0.505), 0.037, 0.023],
        [v(s * 0.206, 0.945, -0.532), 0.03, 0.017],
      ],
      (t) => (t < 0.7 ? C.glove : C.skin),
      12,
      4,
    );
    p.curve([v(s * 0.178, 0.985, -0.468), v(s * 0.172, 0.962, -0.495), v(s * 0.183, 0.938, -0.5)], 0.0105, C.glove, 7);
  }
  return p.geo();
}
// Arms and legs along -y, with the upper joint at the origin.
function arm(): BufferGeometry {
  return new Part()
    .sleeveMesh(
      [
        [v(0, 0.02, 0), 0.05, 0.053],
        [v(0, -0.08, 0), 0.049, 0.052],
        [v(0, -0.17, 0), 0.042, 0.044],
        [v(0, -ARM, 0), 0.036, 0.037],
        [v(0, -ARM - 0.028, 0), 0.022, 0.023],
      ],
      (t) => (t < 0.52 ? C.jersey : t < 0.57 ? C.cream : C.skin),
      14,
      5,
    )
    .geo();
}
function forearm(): BufferGeometry {
  return new Part()
    .sleeveMesh(
      [
        [v(0, 0.02, 0), 0.026, 0.027],
        [v(0, -0.03, 0), 0.037, 0.038],
        [v(0, -0.1, 0), 0.036, 0.036],
        [v(0, -0.19, 0), 0.026, 0.025],
        [v(0, -FOREARM - 0.012, 0), 0.024, 0.021],
      ],
      () => C.skin,
      14,
      5,
    )
    .geo();
}
function thigh(): BufferGeometry {
  return new Part()
    .sleeveMesh(
      [
        [v(0, 0.045, 0.01), 0.074, 0.088],
        [v(0, -0.04, 0.002), 0.083, 0.094],
        [v(0, -0.17, -0.008), 0.072, 0.081],
        [v(0, -0.31, -0.004), 0.057, 0.063],
        [v(0, -THIGH + 0.01, -0.004), 0.05, 0.053],
        [v(0, -THIGH - 0.03, -0.004), 0.04, 0.043],
        [v(0, -THIGH - 0.05, -0.002), 0.014, 0.015],
      ],
      (t) => (t < 0.485 ? C.bibShorts : t < 0.52 ? C.dark : C.skin),
      18,
      6,
    )
    .geo();
}
function calfPart(): BufferGeometry {
  return new Part()
    .sleeveMesh(
      [
        [v(0, 0.03, 0), 0.028, 0.03],
        [v(0, -0.03, 0.002), 0.045, 0.049],
        [v(0, -0.125, 0.014), 0.052, 0.056],
        [v(0, -0.25, 0.007), 0.038, 0.04],
        [v(0, -0.355, 0), 0.028, 0.031],
        [v(0, -CALF, 0), 0.03, 0.034],
      ],
      (t) => (t > 0.7 ? C.sock : C.skin),
      16,
      5,
    )
    .geo();
}
/** Foot with the ankle at the origin and the toe towards -z. */
function shoe(): BufferGeometry {
  const p = new Part();
  p.sleeveMesh(
    [
      [v(0, -0.045, 0.062), 0.022, 0.026],
      [v(0, -0.035, 0.03), 0.034, 0.042],
      [v(0, -0.04, -0.03), 0.036, 0.038],
      [v(0, -0.055, -0.1), 0.045, 0.027],
      [v(0, -0.062, -0.165), 0.032, 0.018],
    ],
    (_, g) => (Math.sin(g) > 0.45 ? C.sole : C.shoeItem),
    16,
    5,
  );
  p.sleeveMesh(
    [
      [v(0, 0.022, 0.006), 0.031, 0.035],
      [v(0, -0.03, 0.004), 0.034, 0.042],
    ],
    () => C.sock,
    12,
    2,
  );
  p.sleeveMesh(
    [
      [v(0, -0.083, -0.075), 0.032, 0.008],
      [v(0, -0.083, -0.125), 0.032, 0.008],
    ],
    () => C.metal,
    8,
    1,
  );
  return p.geo();
}
const PEDAL_TO_ANKLE = v(0, 0.092, 0.098); // the cleat goes under the metatarsal

/** Brightness of the rear light, from 0 to 1: two flashes in a row every 1.2 s over a faint light. */
const flash = (t: number): number => {
  const q = t % 1.2;
  return q < 0.1 || (q >= 0.25 && q < 0.35) ? 1 : 0.22;
};
/** The rear light on, with its halo: a single flat part, so as not to add draw calls. When moving it blinks; when stopped it stays steady, like real ones. */
function rearLight(where: Group): (meters: number, dt: number) => void {
  const n = 32,
    px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) - 15.5, Math.floor(i / n) - 15.5) / 15.5,
      kernel = Math.min(1, Math.max(0, (0.16 - r) / 0.07)),
      k = Math.max(kernel, 0.75 * Math.max(0, 1 - r) ** 2.4);
    px.set([255, 50 + 130 * kernel, 36 + 110 * kernel, Math.round(255 * k)], i * 4);
  }
  const tex = new DataTexture(px, n, n);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  const halo = new Sprite(new SpriteMaterial({ map: tex, blending: AdditiveBlending, transparent: true, depthWrite: false }));
  halo.scale.setScalar(0.42);
  halo.position.set(0, 0.763, 0.27);
  halo.renderOrder = 22;
  halo.name = 'light';
  where.add(halo);
  let t = 0,
    before: number | null = null,
    idleState = 0;
  return (meters, dt) => {
    idleState = before !== null && Math.abs(meters - before) < 0.3 * dt ? idleState + dt : 0;
    before = meters;
    t += dt;
    const b = idleState > 0.3 ? 0.7 : flash(t);
    halo.material.opacity = b;
  };
}
/** `ghost`: translucent and with no shadow. It first writes its depth and is then painted: that way the inner parts aren't seen. */
/** Clothing and bike in another color, so they don't all look the same. */
export type Clothing = Partial<Record<keyof typeof C, number>>;
function dress(g: BufferGeometry, clothing: Clothing): BufferGeometry {
  const c = g.getAttribute('color'),
    t = (Object.entries(clothing) as [keyof typeof C, number][]).map(
      ([k, h]) => [color(C[k]).toArray().map(Math.fround), color(h)] as const,
    );
  for (let i = 0; i < c.count; i++) {
    const q = t.find(([a]) => a[0] === c.getX(i) && a[1] === c.getY(i) && a[2] === c.getZ(i));
    if (q) c.setXYZ(i, q[1].r, q[1].g, q[1].b);
  }
  return g;
}
export type Pose = {
  /** 1, waves with the left hand */ greets?: number;
  /** 1, fist raised: has topped out or has passed their ghost */ celebrates?: number;
  /** 0 seated, 1 standing */ foot: number;
  /** 0 hands on top, 1 down with a flat back */ aero: number;
};
export function createCyclist(
  shared: Commons,
  ghost = false,
  clothing: Clothing = {},
  /** Color of the light that outlines them, in space. */ rim?: { value: Color },
): {
  group: Group;
  move(meters: number, rpm: number, dt: number, pose?: Pose): void;
  firstOne(yes: boolean): void;
  markUp(yes: boolean): void;
} {
  const group = new Group();
  group.name = 'cyclist';
  const make = (op = {}) => new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, ...op }),
    mat = inValley(
      make(ghost ? { transparent: true, opacity: 0.62, depthWrite: false } : {}),
      shared,
      ghost
        ? {
            keyName: 'ghost',
            color: 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), vec3(0.45, 0.80, 1.0), 0.75) + 0.12;',
            final: 'gl_FragColor.rgb += vec3(0.10, 0.22, 0.30);',
          }
        : rim
          ? {
              keyName: 'cyclist-rim',
              fragment: 'uniform vec3 uRim;',
              uniforms: { uRim: rim },
              final: 'gl_FragColor.rgb += uRim * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.5) * 0.5;',
            }
          : { keyName: 'cyclist' },
    );
  const dressed = new Set<BufferGeometry>();
  // No color but in place: that way the shadow keeps the whole body.
  const nothing = make({ colorWrite: false, depthWrite: false }),
    nothing2 = make({ colorWrite: false });
  const mesh = (rawFile: BufferGeometry, where: Group = group) => {
    const g = dressed.has(rawFile) ? rawFile : dress(rawFile, clothing);
    dressed.add(g);
    const o = new Mesh(g, mat);
    o.castShadow = o.receiveShadow = !ghost;
    if (ghost) {
      const p = new Mesh(g, nothing2);
      p.renderOrder = 20;
      o.renderOrder = 21;
      o.add(p);
    }
    where.add(o);
    return o;
  };
  // The whole bike rocks when standing up; hands and feet follow it.
  const bike = new Group();
  group.add(bike);
  mesh(bicycle(), bike);
  const r = wheel(),
    wheels = [REAR_WHEEL, FRONT_WHEEL].map((z) => {
      const o = mesh(r, bike);
      o.position.set(0, WHEEL, z);
      return o;
    }),
    crank = mesh(bottomBracket(), bike);
  crank.position.copy(CENTERLINE);
  const handGrip = new Group();
  bike.add(handGrip);
  const palms = [-1, 1].map((s) => mesh(hand(s), handGrip));
  const illuminate = ghost ? null : rearLight(bike);
  const body = new Group();
  body.position.copy(PELVIS);
  group.add(body);
  const tr = mesh(torso(), body);
  tr.position.copy(PELVIS).negate();
  const neck = new Group();
  neck.position.copy(NAPE).sub(PELVIS);
  body.add(neck);
  const cb = mesh(head(), neck);
  cb.position.copy(NAPE).negate();
  const thighGeo = thigh(),
    calfGeo = calfPart(),
    shoeGeo = shoe(),
    upperArm = arm(),
    upperForearm = forearm(),
    legs = [-1, 1].map((s) => ({ s, thigh: mesh(thighGeo), calf: mesh(calfGeo), foot: mesh(shoeGeo) })),
    arms = [-1, 1].map((s) => ({ s, high: mesh(upperArm), lowPart: mesh(upperForearm) }));
  let phase = 0.6,
    foot = 0,
    aero = 0,
    greets = 0,
    waves = 0,
    fist = 0;
  const DOWN = v(0, -1, 0),
    base = new Matrix4(),
    Q = new Quaternion(),
    X = v(1, 0, 0),
    Z = v(0, 0, 1);
  const orient = (o: Mesh, from: Vector3, a: Vector3) => {
    const y = from.clone().sub(a).normalize(),
      z = X.clone().cross(y).normalize();
    o.position.copy(from);
    o.quaternion.setFromRotationMatrix(base.makeBasis(y.clone().cross(z), y, z));
  };
  /** Two-bone joint: where the elbow or knee falls, bending towards `poleDir`. */
  const bend = (a: Vector3, b: Vector3, l1: number, l2: number, poleDir: Vector3) => {
    const d = b.clone().sub(a),
      l = Math.min(l1 + l2 - 0.002, d.length()),
      k = (l1 * l1 - l2 * l2 + l * l) / (2 * l),
      h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    d.normalize();
    return a
      .clone()
      .addScaledVector(d, k)
      .addScaledVector(poleDir.clone().addScaledVector(d, -poleDir.dot(d)).normalize(), h);
  };
  const place = () => {
    crank.rotation.x = -phase;
    const gentle = (t: number) => t * t * (3 - 2 * t),
      P = gentle(foot),
      A = gentle(aero) * (1 - P),
      sway = Math.sin(phase);
    bike.rotation.z = -0.105 * P * sway;
    const onBike = (q: Vector3) => q.applyQuaternion(bike.quaternion);
    // Standing, the pelvis rises and moves forward, and bounces a little twice per revolution.
    body.position.set(0.018 * P * sway, PELVIS.y + P * (0.058 - 0.012 * Math.cos(2 * phase)), PELVIS.z - 0.165 * P);
    const crouch = 0.3 * A - 0.02 * P;
    body.quaternion
      .setFromAxisAngle(X, -crouch)
      .multiply(Q.setFromAxisAngle(DOWN, sway * (0.012 + 0.03 * P)))
      .multiply(Q.setFromAxisAngle(Z, Math.sin(phase + 0.4) * 0.014 + 0.04 * P * sway));
    neck.quaternion.setFromAxisAngle(X, crouch * 0.85);
    for (const { s, thigh: m, calf, foot: z } of legs) {
      const a = phase + (s > 0 ? Math.PI : 0),
        pedal = v(s * 0.112, CENTERLINE.y + CRANK * Math.cos(a), CENTERLINE.z - CRANK * Math.sin(a)),
        tip = -0.24 - 0.17 * Math.cos(a + 0.5) - 0.1 * P; // the toe drops further on the upstroke
      z.quaternion.setFromAxisAngle(X, tip);
      const ankle = onBike(PEDAL_TO_ANKLE.clone().applyQuaternion(z.quaternion).add(pedal));
      z.quaternion.premultiply(bike.quaternion);
      z.position.copy(ankle);
      const hip = HIP(s).applyQuaternion(body.quaternion).add(body.position),
        knee = bend(hip, ankle, THIGH, CALF, v(s * 0.04, 0, -1));
      orient(m, hip, knee);
      orient(calf, knee, ankle);
    }
    const descends = v(0, (DOWN_HAND(1).y - HAND(1).y) * A, (DOWN_HAND(1).z - HAND(1).z) * A);
    handGrip.position.copy(descends);
    for (const { s, high, lowPart } of arms) {
      const shoulder = SHOULDER(s).applyQuaternion(body.quaternion).add(body.position),
        hand = onBike(HAND(s).add(descends));
      if (s < 0) {
        const o = palms[0]!;
        o.quaternion.identity();
        o.position.set(0, 0, 0);
        if (greets > 0.001) {
          const k = gentle(greets),
            goes = Math.sin(waves * 8.5) * (1 - 0.75 * fist),
            raised = v(-0.46 + 0.05 * goes + 0.16 * fist, 1.46 + (0.24 + 0.045 * Math.sin(waves * 11)) * fist, -0.4 + 0.06 * fist)
              .add(body.position)
              .sub(PELVIS);
          hand.lerp(raised, k);
          hand.y += 0.05 * Math.sin(k * Math.PI);
          o.quaternion.setFromAxisAngle(Z, 0.28 * goes * k).multiply(Q.setFromAxisAngle(X, 1.45 * k));
          o.position.copy(hand).applyQuaternion(bike.quaternion.clone().invert()).sub(descends).sub(HAND(-1).applyQuaternion(o.quaternion));
        }
      }
      const elbow = bend(shoulder, hand, ARM, FOREARM, v(s * (0.75 + 0.5 * P), -0.55, 0.45));
      orient(high, shoulder, elbow);
      orient(lowPart, elbow, hand);
    }
  };
  place();
  let mark: Sprite | null = null;
  const putMark = () => {
    // the same size on screen at any distance: at 60 m the body can't be made out
    const c = document.createElement('canvas'),
      f = c.getContext('2d')!;
    c.width = c.height = 64;
    f.beginPath();
    f.moveTo(12, 14);
    f.lineTo(52, 14);
    f.lineTo(32, 48);
    f.closePath();
    f.lineJoin = 'round';
    f.lineWidth = 8;
    f.strokeStyle = '#10181a';
    f.stroke();
    f.fillStyle = ghost ? '#8fdcff' : '#d6ef4a';
    f.fill();
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    const s = new Sprite(new SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, toneMapped: false }));
    s.scale.setScalar(0.036);
    s.position.y = 2.05;
    s.renderOrder = 30;
    group.add(s);
    return s;
  };
  if (ghost) mark = putMark();
  return {
    group,
    /** Created the first time it's needed. */ markUp(yes) {
      if (yes) mark ??= putMark();
      if (mark) mark.visible = yes;
    },
    /** From the eyes you see handlebar, hands and wheel: the rest would cover the road. */
    firstOne(yes) {
      for (const o of [tr, cb, ...legs.map((q) => q.thigh), ...arms.flatMap((q) => [q.high, q.lowPart])]) o.material = yes ? nothing : mat;
    },
    move(meters, rpm, dt, pose) {
      illuminate?.(meters, dt);
      wheels.forEach((o) => {
        o.rotation.x = -meters / WHEEL;
      });
      const k = 1 - Math.exp(-dt * 3.2),
        before = phase;
      if (pose) {
        foot += (pose.foot - foot) * k;
        aero += (pose.aero - aero) * k;
        const arm = Math.max(pose.greets ?? 0, pose.celebrates ?? 0);
        if (arm && greets < 0.05) fist = pose.celebrates ? 1 : 0;
        greets += Math.sign(arm - greets) * Math.min(Math.abs(arm - greets), dt * 2.6);
        waves = greets ? waves + dt : 0;
      }
      if (rpm > 0) phase = (phase + (rpm / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
      else if (pose) {
        const missing = Math.PI - ((phase + Math.PI / 2) % Math.PI);
        if (missing < Math.PI - 0.02) phase = (phase + Math.min(missing, 1.6 * dt)) % (Math.PI * 2);
      } // without pedaling, the feet end up level
      if (phase !== before || pose) place();
    },
  };
}
