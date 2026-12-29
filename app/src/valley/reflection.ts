import {
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Vector3,
  WebGLCubeRenderTarget,
  type CoordinateSystem,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { FUNCTIONS, VERTEX } from './facade';
import { graft } from './light';

/** What surrounds the bike, seen all round, for Ultra quality: windows and cars that reflect the actual street and houses that receive its bounce light. */
const SIDE = 256,
  /** Frames between one face and the next: the full turn takes 0.4 s at 30 per second. */ EVERY = 2,
  FACES = 6;
export type Reflection = ReturnType<typeof createReflection>;
export function createReflection(renderer: WebGLRenderer) {
  // Three cubes: two in view, which blend, and one being painted face by face.
  const cubes = [0, 1, 2].map(() => {
    const t = new WebGLCubeRenderTarget(SIDE, {
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
    });
    return { t, c: new CubeCamera(0.5, 9000, t), en: new Vector3() };
  });
  const uniforms = {
    uCubeA: { value: cubes[0]!.t.texture },
    uCubeB: { value: cubes[1]!.t.texture },
    uCenterA: { value: cubes[0]!.en },
    uCenterB: { value: cubes[1]!.en },
    uMix: { value: 0 },
    uMirror: { value: 0 },
  };
  let a = cubes[0]!,
    b = cubes[1]!,
    swatch = cubes[2]!,
    step = 0,
    laps = 0,
    isActive = true;
  const face = (scene: Scene, i: number) => {
    const { t, c } = swatch,
      system = renderer.coordinateSystem as CoordinateSystem;
    if (c.coordinateSystem !== system) {
      c.coordinateSystem = system;
      c.updateCoordinateSystem();
    }
    c.position.copy(swatch.en);
    c.updateMatrixWorld(true);
    // The shadows are those of the last frame: repainting them for each face would cost more than the face.
    const shadow = renderer.shadowMap.autoUpdate,
      before = renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = false;
    t.texture.mipmapsAutoUpdate = i === FACES - 1;
    try {
      renderer.setRenderTarget(t, i);
      renderer.render(scene, c.children[i] as Parameters<WebGLRenderer['render']>[1]);
    } finally {
      renderer.setRenderTarget(before);
      renderer.shadowMap.autoUpdate = shadow;
    }
  };
  const turnTo = () => {
    const free = a;
    a = b;
    b = swatch;
    swatch = free;
    uniforms.uCubeA.value = a.t.texture;
    uniforms.uCubeB.value = b.t.texture;
    uniforms.uCenterA.value = a.en;
    uniforms.uCenterB.value = b.en;
    uniforms.uMix.value = 0;
    laps++;
    if (laps > 1 && isActive) uniforms.uMirror.value = 1;
  };
  const without = (outside: readonly Object3D[], f: () => void) => {
    const v = outside.map((o) => o.visible);
    outside.forEach((o) => {
      o.visible = false;
    });
    try {
      f();
    } finally {
      outside.forEach((o, i) => {
        o.visible = v[i]!;
      });
    }
  };
  return {
    uniforms,
    get isActive() {
      return isActive;
    },
    /** Once per frame, before drawing it. `outside`: what isn't reflected (cyclist, plants, road signs). */
    move(scene: Scene, en: Vector3, outside: readonly Object3D[]): void {
      if (!isActive) return;
      if (step === 0) swatch.en.copy(en);
      if (step % EVERY === 0) without(outside, () => face(scene, step / EVERY));
      step++;
      uniforms.uMix.value = Math.min(1, step / (EVERY * FACES));
      if (step === EVERY * FACES) {
        step = 0;
        turnTo();
      }
    },
    /** All at once, on opening or on jumping to another point. */
    fill(scene: Scene, en: Vector3, outside: readonly Object3D[]): void {
      if (!isActive) return;
      step = 0;
      without(outside, () => {
        for (let v = 0; v < 2; v++) {
          swatch.en.copy(en);
          for (let i = 0; i < FACES; i++) face(scene, i);
          turnTo();
        }
      });
    },
    /** If the iPad heats up, painting stops and the usual sky comes back. */
    turnOn(yes: boolean): void {
      if (yes === isActive) return;
      isActive = yes;
      step = laps = 0;
      uniforms.uMirror.value = 0;
    },
    closeUp(): void {
      cubes.forEach((q) => q.t.dispose());
    },
  };
}

export const MIRROR = /* glsl */ `
uniform samplerCube uCubeA, uCubeB; uniform vec3 uCenterA, uCenterB; uniform float uMix, uMirror;
// The cube was painted from the bike: what is seen from this point is corrected assuming the street is about 28 m away.
vec3 fromHere(vec3 a, vec3 r) { float R = 28.0 + length(a), b = dot(a, r); return a + r * (sqrt(max(b * b - dot(a, a) + R * R, 0.0)) - b); }
vec3 mirror(vec3 r, float lod) { return min(mix(textureLod(uCubeA, fromHere(vWorld - uCenterA, r), lod).rgb, textureLod(uCubeB, fromHere(vWorld - uCenterB, r), lod).rgb, uMix), vec3(6.0)); }
vec3 bounce(vec3 n) { return mix(textureLod(uCubeA, n, 6.0).rgb, textureLod(uCubeB, n, 6.0).rgb, uMix); }`;

/** The usual facades, with the reflection separate from the wall color: it's light reaching the eye, not paint for the sun to light. */
export function facadeUltra(): { vertex: [string, string]; fragment: string; final: string; ambience: string } {
  let f = graft(FUNCTIONS, [
    [
      'vec3 pane2(',
      `varying vec3 vNorS; float vMirror = 0.0; vec3 vRef = vec3(0.0);${MIRROR}\nvec3 cover(vec3 v, vec3 c, float k) { vMirror *= 1.0 - k; return mix(v, c, k); }\nvec3 pane2(`,
    ],
    [
      'return mix(inside, sky, f);',
      `vec3 r2 = normalize(r + (vec3(rngF(id, s + 11.0), rngF(id, s + 12.0), rngF(id, s + 13.0)) - 0.5) * 0.05); // no leaf closes the same as the one next to it
  vMirror = uMirror * (0.09 + 0.86 * pow(1.0 - max(-dot(V, N), 0.0), 4.0)); vRef = mirror(r2, clamp(log2(distance(vWorld, cameraPosition) / 18.0), 0.0, 4.0)); return mix(inside, sky, f * (1.0 - uMirror));`,
    ],
    ['col = mix(col, v, gap); return', 'vMirror *= gap * smoothstep(0.16, 0.16 + aa.y, y); col = mix(col, v, gap); return'],
    [
      'v *= 0.55 + 0.45 *',
      'if (kind == 3.0 || (kind == 1.0 && rv < 0.16)) vMirror = 0.0; vMirror *= background * inside;\n      v *= 0.55 + 0.45 *',
    ],
  ]);
  f = graft(f, [['void specular(float k) {}', 'void specular(float k) { vMirror *= k; }']]);
  f = f.replaceAll('v = mix(v, ', 'v = cover(v, ').replace('v = mix(v * 0.8, woodMask,', 'v = cover(v * 0.8, woodMask,');
  return {
    vertex: [VERTEX[0] + ' varying vec3 vNorS;', VERTEX[1] + ' vNorS = normal;'],
    fragment: f,
    final: 'gl_FragColor.rgb += vRef * vMirror + vEmissive;',
    ambience: 'irradiance = mix(irradiance, 3.1416 * bounce(normalize(vNorS)), 0.55 * uMirror);',
  };
}
