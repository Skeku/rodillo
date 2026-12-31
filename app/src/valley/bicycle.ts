import {
  AdditiveBlending,
  type BufferGeometry,
  DataTexture,
  type Group,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C, hoop, Part, v } from './parts';

/** The bike, on its own: where the rider touches it (saddle, hoods, drops, pedals) is what `cyclist.ts` and `body.ts` pose against. */
export const CENTERLINE = v(0, 0.275, 0.07),
  WHEEL = 0.34,
  CRANK = 0.1725,
  REAR_WHEEL = 0.485,
  FRONT_WHEEL = -0.5;
export const DOWN_HAND = (s: number) => v(s * 0.212, 0.845, -0.395);

export function bicycle(): BufferGeometry {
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
export function wheel(): BufferGeometry {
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
export function bottomBracket(): BufferGeometry {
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

/** Brightness of the rear light, from 0 to 1: two flashes in a row every 1.2 s over a faint light. */
const flash = (t: number): number => {
  const q = t % 1.2;
  return q < 0.1 || (q >= 0.25 && q < 0.35) ? 1 : 0.22;
};
/** The rear light on, with its halo: a single flat part, so as not to add draw calls. When moving it blinks; when stopped it stays steady, like real ones. */
export function rearLight(where: Group): (meters: number, dt: number) => void {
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
