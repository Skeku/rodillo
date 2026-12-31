import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  Group,
  Mesh,
  type Material,
  MeshStandardMaterial,
  Quaternion,
  type Skeleton,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  bend,
  createBody,
  dressBones,
  elbowPole,
  HAND,
  HIP,
  kneePole,
  orient,
  PELVIS,
  THIGH,
  CALF,
  ARM,
  FOREARM,
  type Bones,
} from './body';
import { inValley, type Commons } from './light';
import { C, color, hoop, Part, v } from './parts';

const CENTERLINE = v(0, 0.275, 0.07),
  WHEEL = 0.34,
  CRANK = 0.1725,
  REAR_WHEEL = 0.485,
  FRONT_WHEEL = -0.5;
const DOWN_HAND = (s: number) => v(s * 0.212, 0.845, -0.395);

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
  /** Lean in the bend, in radians; positive, to the right. */ lean?: number;
};
export function createCyclist(
  shared: Commons,
  ghost = false,
  clothing: Clothing = {},
  /** Color of the light that outlines them, in space. */ rim?: { value: Color },
): {
  group: Group;
  /** In the rider's own space, not the world's. */ bones: Bones;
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
  const mesh = (rawFile: BufferGeometry, where: Group = group, skeleton?: Skeleton) => {
    const g = dressed.has(rawFile) ? rawFile : dress(rawFile, clothing);
    dressed.add(g);
    const make = (m: MeshStandardMaterial) =>
        skeleton ? dressBones(g, skeleton, m) : new Mesh<BufferGeometry, Material | Material[]>(g, m),
      o = make(mat);
    o.castShadow = o.receiveShadow = !ghost;
    if (ghost) {
      const p = make(nothing2);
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
  const illuminate = ghost ? null : rearLight(bike),
    { geometry, skeleton, bones, shoulder, settle } = createBody(),
    skin = mesh(geometry, group, skeleton),
    withoutBody = [nothing, mat];
  const SIDES = [
    [0, -1],
    [1, 1],
  ] as const;
  let phase = 0.6,
    foot = 0,
    aero = 0,
    lean = 0,
    /** 1, without pedaling */ coasts = 0,
    greets = 0,
    waves = 0,
    fist = 0;
  const DOWN = v(0, -1, 0),
    Q = new Quaternion(),
    X = v(1, 0, 0),
    Z = v(0, 0, 1);
  const place = () => {
    crank.rotation.x = -phase;
    const gentle = (t: number) => t * t * (3 - 2 * t),
      P = gentle(foot),
      A = gentle(aero) * (1 - P),
      sway = Math.sin(phase);
    bike.rotation.z = -0.105 * P * sway;
    const onBike = (q: Vector3) => q.applyQuaternion(bike.quaternion);
    // Standing, the pelvis rises and moves forward, and bounces a little twice per revolution.
    const { pelvis, lumbar, chest, neck, head } = bones;
    pelvis.position.set(0.018 * P * sway, PELVIS.y + P * (0.058 - 0.012 * Math.cos(2 * phase)), PELVIS.z - 0.165 * P);
    // The hips rock with each leg and the chest turns the other way: the shoulders stay almost still.
    const rock = Math.sin(phase + 0.4),
      turn = sway * (0.02 + 0.045 * P);
    pelvis.quaternion
      .setFromAxisAngle(X, -(0.13 * A + 0.02 * P))
      .multiply(Q.setFromAxisAngle(DOWN, turn))
      .multiply(Q.setFromAxisAngle(Z, rock * 0.026 + 0.05 * P * sway));
    // Down on the drops the back flattens from the waist; standing, it arches.
    lumbar.quaternion
      .setFromAxisAngle(X, 0.05 - 0.15 * A - 0.05 * P)
      .multiply(Q.setFromAxisAngle(Z, -rock * 0.012 - 0.02 * P * sway - lean * 0.12));
    chest.quaternion
      .setFromAxisAngle(X, -0.05 - 0.07 * A + 0.07 * P)
      .multiply(Q.setFromAxisAngle(DOWN, -turn * 0.8))
      .multiply(Q.setFromAxisAngle(Z, -rock * 0.01 - 0.015 * P * sway - lean * 0.12));
    // Eyes on the road and level, whatever the back and the bike do.
    neck.quaternion.setFromAxisAngle(X, 0.17 * A).multiply(Q.setFromAxisAngle(Z, -lean * 0.3));
    head.quaternion.setFromAxisAngle(X, 0.15 * A).multiply(Q.setFromAxisAngle(Z, -lean * 0.3 - 0.015 * P * sway));
    for (const [i, s] of SIDES) {
      const a = phase + (s > 0 ? Math.PI : 0),
        pedal = v(s * 0.112, CENTERLINE.y + CRANK * Math.cos(a), CENTERLINE.z - CRANK * Math.sin(a)),
        tip = -0.24 - 0.17 * Math.cos(a + 0.5) - 0.1 * P, // the toe drops further on the upstroke
        foot = bones.feet[i];
      foot.quaternion.setFromAxisAngle(X, tip);
      const ankle = onBike(PEDAL_TO_ANKLE.clone().applyQuaternion(foot.quaternion).add(pedal));
      foot.quaternion.premultiply(bike.quaternion);
      foot.position.copy(ankle);
      // Coasting into a bend, the inside knee opens.
      const opens = coasts * Math.max(0, lean * s - 0.08) * 1.6,
        hip = HIP(s).applyQuaternion(pelvis.quaternion).add(pelvis.position),
        knee = bend(hip, ankle, THIGH, CALF, kneePole(s, s * opens));
      orient(bones.thighs[i], hip, knee);
      orient(bones.calves[i], knee, ankle);
    }
    const descends = v(0, (DOWN_HAND(1).y - HAND(1).y) * A, (DOWN_HAND(1).z - HAND(1).z) * A);
    for (const [i, s] of SIDES) {
      const from = shoulder(s),
        hand = HAND(s).add(descends),
        o = bones.hands[i];
      o.quaternion.identity();
      let out = 0.12 * P;
      if (s < 0 && greets > 0.001) {
        const k = gentle(greets),
          goes = Math.sin(waves * 8.5) * (1 - 0.75 * fist),
          raised = v(-0.46 + 0.05 * goes + 0.16 * fist, 1.46 + (0.24 + 0.045 * Math.sin(waves * 11)) * fist, -0.4 + 0.06 * fist)
            .add(pelvis.position)
            .sub(PELVIS);
        hand.lerp(raised, k);
        hand.y += 0.05 * Math.sin(k * Math.PI);
        o.quaternion.setFromAxisAngle(Z, 0.28 * goes * k).multiply(Q.setFromAxisAngle(X, 1.45 * k));
        out += 0.5 * k;
        from.y += 0.02 * k;
      }
      onBike(hand);
      o.quaternion.premultiply(bike.quaternion);
      o.position.copy(hand);
      // The shoulder goes a little after a hand that is far away.
      const reach = hand.clone().sub(from),
        l = reach.length();
      from.addScaledVector(reach, Math.max(0, Math.min(0.035, (l - 0.455) * 0.6)) / l);
      const elbow = bend(from, hand, ARM, FOREARM, elbowPole(s, out));
      orient(bones.arms[i], from, elbow);
      orient(bones.forearms[i], elbow, hand);
    }
    settle();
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
    bones,
    /** Created the first time it's needed. */ markUp(yes) {
      if (yes) mark ??= putMark();
      if (mark) mark.visible = yes;
    },
    /** From the eyes you see handlebar, hands and wheel: the rest would cover the road. */
    firstOne(yes) {
      skin.material = yes ? withoutBody : mat;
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
        lean += ((pose.lean ?? 0) - lean) * k;
      }
      if (rpm > 0) phase = (phase + (rpm / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
      else if (pose) {
        // Without pedaling the feet end up level; in a bend, with the outside one down, which is the one that carries the weight.
        const turns = Math.PI * 2,
          wants = Math.abs(lean) > 0.1 ? (lean > 0 ? Math.PI : 0) : phase % turns < Math.PI ? Math.PI / 2 : Math.PI * 1.5,
          missing = ((((wants - phase + Math.PI) % turns) + turns) % turns) - Math.PI;
        phase = (phase + Math.sign(missing) * Math.min(Math.abs(missing), 1.6 * dt) + turns) % turns;
      }
      coasts += ((rpm > 0 ? 0 : 1) - coasts) * k;
      if (phase !== before || pose) place();
    },
  };
}
