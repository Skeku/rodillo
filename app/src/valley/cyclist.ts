import {
  BufferGeometry,
  CanvasTexture,
  Color,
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
import { bicycle, bottomBracket, CENTERLINE, CRANK, DOWN_HAND, FRONT_WHEEL, REAR_WHEEL, rearLight, WHEEL, wheel } from './bicycle';
import { inValley, type Commons } from './light';
import { C, color, v } from './parts';
import { SHINE } from './shine';

const PEDAL_TO_ANKLE = v(0, 0.092, 0.098); // the cleat goes under the metatarsal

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
              ...SHINE,
              keyName: 'cyclist-rim',
              fragment: `${SHINE.fragment} uniform vec3 uRim;`,
              uniforms: { uRim: rim },
              final: 'gl_FragColor.rgb += uRim * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.5) * 0.5;',
            }
          : { ...SHINE, keyName: 'cyclist-shine' },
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
