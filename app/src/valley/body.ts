import { Bone, BufferAttribute, type BufferGeometry, DetachedBindMode, Matrix4, Skeleton, SkinnedMesh, Sphere, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C, Part, v, type RingShape } from './parts';

/** The rider: one mesh over a skeleton, so elbows, knees, hips and back bend instead of being pieces that overlap.
 *  It is modeled seated with the cranks level, halfway through what each joint does: that is where bending distorts it least. */
export const THIGH = 0.425,
  CALF = 0.415,
  ARM = 0.27,
  FOREARM = 0.25;
export const PELVIS = v(0, 0.965, 0.215),
  HIP = (s: number) => v(s * 0.082, 0, 0),
  HAND = (s: number) => v(s * 0.205, 1.0, -0.435);
const LUMBAR = v(0, 1.045, 0.155),
  CHEST = v(0, 1.19, 0.02),
  NAPE = v(0, 1.405, -0.208),
  SKULL = v(0, 1.478, -0.258),
  SHOULDER = (s: number) => v(s * 0.172, 1.352, -0.168);
const X = v(1, 0, 0),
  Y = v(0, 1, 0);

/** Two-bone joint: where the elbow or knee falls, bending towards `poleDir`. */
export function bend(a: Vector3, b: Vector3, l1: number, l2: number, poleDir: Vector3): Vector3 {
  const d = b.clone().sub(a),
    l = Math.min(l1 + l2 - 0.002, d.length()),
    k = (l1 * l1 - l2 * l2 + l * l) / (2 * l),
    h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
  d.normalize();
  return a
    .clone()
    .addScaledVector(d, k)
    .addScaledVector(poleDir.clone().addScaledVector(d, -poleDir.dot(d)).normalize(), h);
}
const base = new Matrix4();
/** Puts a limb bone at a joint, looking down its -y at the next one. */
export function orient(o: Bone, from: Vector3, to: Vector3): void {
  const y = from.clone().sub(to).normalize(),
    z = X.clone().cross(y).normalize();
  o.position.copy(from);
  o.quaternion.setFromRotationMatrix(base.makeBasis(y.clone().cross(z), y, z));
}
/** Elbows: down and back, a little outward. The further out, the more it looks like carrying two buckets. */
export const elbowPole = (s: number, out = 0): Vector3 => v(s * (0.3 + out), -0.85, 0.42);
export const kneePole = (s: number, out = 0): Vector3 => v(s * 0.04 + out, 0, -1);

export type Pair = readonly [left: Bone, right: Bone];
export type Bones = {
  pelvis: Bone;
  lumbar: Bone;
  chest: Bone;
  neck: Bone;
  head: Bone;
  thighs: Pair;
  calves: Pair;
  feet: Pair;
  arms: Pair;
  forearms: Pair;
  hands: Pair;
};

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
/** From the collar to the base of the skull. */
function neck(): BufferGeometry {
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
  return p.geo();
}
function head(): BufferGeometry {
  const p = new Part();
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
/** Shoulder to wrist, with the elbow already bent. `upper` and `lower` take each half to its place. */
function arm(upper: Matrix4, lower: Matrix4): BufferGeometry {
  const u = (y: number, w: number, d: number): RingShape => [v(0, y, 0).applyMatrix4(upper), w, d],
    l = (y: number, w: number, d: number): RingShape => [v(0, y, 0).applyMatrix4(lower), w, d];
  return new Part()
    .sleeveMesh(
      [
        u(0.03, 0.047, 0.05),
        u(-0.07, 0.049, 0.052),
        u(-0.16, 0.043, 0.045),
        u(-0.225, 0.037, 0.039),
        u(-ARM, 0.035, 0.036),
        l(-0.045, 0.038, 0.039),
        l(-0.105, 0.036, 0.036),
        l(-0.19, 0.027, 0.025),
        l(-FOREARM - 0.004, 0.024, 0.021),
      ],
      (t) => (t < 0.2625 ? C.jersey : t < 0.3125 ? C.cream : C.skin),
      16,
      5,
      true,
      (t) => (t < 0.305 ? 1.04 : 1), // the edge of the sleeve stands out from the skin
    )
    .geo();
}
/** Hip to ankle. */
function leg(upper: Matrix4, lower: Matrix4): BufferGeometry {
  const u = (y: number, z: number, w: number, d: number): RingShape => [v(0, y, z).applyMatrix4(upper), w, d],
    l = (y: number, z: number, w: number, d: number): RingShape => [v(0, y, z).applyMatrix4(lower), w, d];
  return new Part()
    .sleeveMesh(
      [
        u(0.035, 0.0, 0.062, 0.07),
        u(-0.04, 0.002, 0.083, 0.094),
        u(-0.17, -0.008, 0.072, 0.081),
        u(-0.31, -0.004, 0.057, 0.063),
        u(-0.38, -0.004, 0.05, 0.054),
        u(-THIGH, -0.006, 0.046, 0.05),
        l(-0.05, 0.004, 0.046, 0.05),
        l(-0.13, 0.015, 0.052, 0.056),
        l(-0.25, 0.007, 0.038, 0.04),
        l(-0.35, 0, 0.028, 0.031),
        l(-CALF, 0, 0.03, 0.034),
      ],
      (t) => (t < 0.275 ? C.bibShorts : t < 0.315 ? C.dark : t > 0.85 ? C.sock : C.skin),
      20,
      5,
      true,
      (t) => (t < 0.305 ? 1.035 : 1),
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

const ease = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
type Weights = [bone: number, weight: number][];
/** Says which bones each vertex follows, and how much. */
function bind(g: BufferGeometry, weights: (p: Vector3) => Weights): BufferGeometry {
  const q = g.getAttribute('position'),
    index = new Uint8Array(q.count * 4),
    weight = new Float32Array(q.count * 4),
    p = new Vector3();
  for (let i = 0; i < q.count; i++) {
    const w = weights(p.fromBufferAttribute(q, i))
        .filter(([, k]) => k > 0.002)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4),
      total = w.reduce((s, [, k]) => s + k, 0);
    w.forEach(([b, k], j) => {
      index[i * 4 + j] = b;
      weight[i * 4 + j] = k / total;
    });
  }
  g.setAttribute('skinIndex', new BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new BufferAttribute(weight, 4));
  return g;
}

/** Mesh, skeleton and bones. Group 0 of the geometry is what would cover the road from the eyes. */
export function createBody(): { geometry: BufferGeometry; skeleton: Skeleton; bones: Bones; shoulder(s: number): Vector3; settle(): void } {
  const bone = (at: Vector3, parent?: Bone, from?: Vector3) => {
      const b = new Bone();
      b.position.copy(at);
      if (parent) {
        b.position.sub(from!);
        parent.add(b);
      }
      return b;
    },
    // The bones hang from nothing: their matrices are the rider's own, and the same skeleton serves the reflection.
    root = new Bone(),
    pelvis = bone(PELVIS),
    lumbar = bone(LUMBAR, pelvis, PELVIS),
    chest = bone(CHEST, lumbar, LUMBAR),
    neckBone = bone(NAPE, chest, CHEST),
    headBone = bone(SKULL, neckBone, NAPE),
    pair = (): Pair => [new Bone(), new Bone()],
    bones: Bones = {
      pelvis,
      lumbar,
      chest,
      neck: neckBone,
      head: headBone,
      thighs: pair(),
      calves: pair(),
      feet: pair(),
      arms: pair(),
      forearms: pair(),
      hands: pair(),
    },
    limbs = [bones.thighs, bones.calves, bones.feet, bones.arms, bones.forearms, bones.hands].flat(),
    list = [pelvis, lumbar, chest, neckBone, headBone, ...limbs],
    at = (b: Bone) => list.indexOf(b);
  root.add(pelvis, ...limbs);
  const spine = NAPE.clone().sub(PELVIS).normalize();
  const sides = [-1, 1].map((s, i) => {
    const hip = HIP(s).add(PELVIS),
      ankle = v(s * 0.112, 0.367, -0.005),
      knee = bend(hip, ankle, THIGH, CALF, kneePole(s)),
      shoulder = SHOULDER(s),
      hand = HAND(s),
      elbow = bend(shoulder, hand, ARM, FOREARM, elbowPole(s));
    orient(bones.thighs[i]!, hip, knee);
    orient(bones.calves[i]!, knee, ankle);
    bones.feet[i]!.position.copy(ankle);
    bones.feet[i]!.quaternion.setFromAxisAngle(X, -0.24);
    orient(bones.arms[i]!, shoulder, elbow);
    orient(bones.forearms[i]!, elbow, hand);
    bones.hands[i]!.position.copy(hand);
    const way = (a: Vector3, b: Vector3) => b.clone().sub(a).normalize();
    return {
      s,
      i,
      hip,
      knee,
      ankle,
      shoulder,
      elbow,
      hand,
      thigh: way(hip, knee),
      calf: way(knee, ankle),
      arm: way(shoulder, elbow),
      fore: way(elbow, hand),
    };
  });
  root.updateMatrixWorld(true);
  const d = new Vector3(),
    /** How far past a joint a point is, from 0 to 1, over `r` meters to each side of the plane that halves it. */
    past = (p: Vector3, joint: Vector3, way: Vector3, r: number) => ease((d.copy(p).sub(joint).dot(way) + r) / (2 * r)),
    /** 1 up to `from` meters away and 0 from `to` on: a limb does not drag what is on the other side of the trunk. */
    near = (p: Vector3, joint: Vector3, from: number, to: number) => ease((to - p.distanceTo(joint)) / (to - from)),
    half = (a: Vector3, b: Vector3) => a.clone().add(b).normalize();
  const trunk = (p: Vector3): Weights => {
    const c = past(p, CHEST, spine, 0.11),
      l = past(p, LUMBAR, spine, 0.1) * (1 - c),
      n = past(p, NAPE, spine, 0.045) * 0.7;
    return [
      [at(pelvis), 1 - c - l],
      [at(lumbar), l],
      [at(chest), c * (1 - n)],
      [at(neckBone), c * n],
    ];
  };
  const share = (w: Weights, b: Bone, k: number): Weights => [...w.map(([i, q]): Weights[number] => [i, q * (1 - k)]), [at(b), k]];
  /** Jersey and shorts give way to the limb that comes out of them. */
  const cloth = (p: Vector3): Weights => {
    const q = sides[p.x < 0 ? 0 : 1]!,
      x = Math.abs(p.x),
      a = past(p, q.shoulder, q.arm, 0.055) * ease((x - 0.11) / 0.06) * near(p, q.shoulder, 0.07, 0.14) * 0.35,
      t = past(p, q.hip, q.thigh, 0.09) * ease((x - 0.02) / 0.07) * near(p, q.hip, 0.1, 0.2) * 0.55;
    return share(share(trunk(p), bones.thighs[q.i]!, t), bones.arms[q.i]!, a);
  };
  const pieces = [
    bind(torso(), cloth),
    bind(neck(), (p) => {
      const h = past(p, SKULL, Y, 0.03),
        n = past(p, NAPE, Y, 0.03) * (1 - h);
      return [
        [at(chest), 1 - n - h],
        [at(neckBone), n],
        [at(headBone), h],
      ];
    }),
    bind(head(), () => [[at(headBone), 1]]),
  ];
  for (const q of sides) {
    const { i } = q,
      m = (l: Pair) => l[i]!.matrixWorld,
      kneeWay = half(q.thigh, q.calf),
      elbowWay = half(q.arm, q.fore);
    pieces.push(
      bind(arm(m(bones.arms), m(bones.forearms)), (p) => {
        const w = past(p, q.hand, q.fore, 0.016),
          e = past(p, q.elbow, elbowWay, 0.034);
        return share(
          share(share(trunk(p), bones.arms[i]!, past(p, q.shoulder, q.arm, 0.055)), bones.forearms[i]!, e),
          bones.hands[i]!,
          w * 0.6,
        );
      }),
      bind(leg(m(bones.thighs), m(bones.calves)), (p) => {
        const k = past(p, q.knee, kneeWay, 0.05);
        return share(share(trunk(p), bones.thighs[i]!, past(p, q.hip, q.thigh, 0.06)), bones.calves[i]!, k);
      }),
      bind(hand(q.s), () => [[at(bones.hands[i]!), 1]]),
      bind(shoe().applyMatrix4(m(bones.feet)), (p) => {
        const k = past(p, q.ankle, q.calf, 0.03);
        return [
          [at(bones.calves[i]!), 1 - k],
          [at(bones.feet[i]!), k],
        ];
      }),
    );
  }
  const geometry = mergeGeometries(pieces);
  // From the eyes, only calves, feet and hands are seen: their triangles go last, in a group of their own.
  const seen = new Set([bones.calves, bones.feet, bones.hands].flat().map(at)),
    I = geometry.getAttribute('skinIndex'),
    idx = geometry.index!,
    front: number[] = [],
    after: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    (t.every((k) => seen.has(I.getX(k))) ? after : front).push(...t);
  }
  geometry.setIndex([...front, ...after]);
  geometry.addGroup(0, front.length, 0);
  geometry.addGroup(front.length, after.length, 1);
  geometry.boundingSphere = new Sphere(v(0, 0.95, -0.05), 1.15);
  const skeleton = new Skeleton(list);
  const local = [-1, 1].map((s) => SHOULDER(s).sub(CHEST));
  return {
    geometry,
    skeleton,
    bones,
    /** Where a shoulder is with the back as it is now. */
    shoulder(s) {
      pelvis.updateMatrixWorld(true);
      return local[s < 0 ? 0 : 1]!.clone().applyMatrix4(chest.matrixWorld);
    },
    settle: () => root.updateMatrixWorld(true),
  };
}
/** A mesh over that skeleton. It is measured by hand: three would take the box of the first pose for good. */
export function dressBones(
  geometry: BufferGeometry,
  skeleton: Skeleton,
  material: ConstructorParameters<typeof SkinnedMesh>[1],
): SkinnedMesh {
  const o = new SkinnedMesh(geometry, material);
  o.bindMode = DetachedBindMode;
  o.bind(skeleton, new Matrix4());
  o.boundingSphere = geometry.boundingSphere!.clone();
  return o;
}
