import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  Quaternion,
  Scene,
  Sphere,
  SRGBColorSpace,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { HIGH, TREE, corner, type ChunkParts } from '../world/build';
import { inValley, type Commons } from './light';
import type { Textures } from './materials';

const NEAR = 42,
  MID = 118,
  FADE = 7; // m: full tree, light tree, billboard
function rngFrom(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cells of hojas.webp (tools/hojas.py), left to right and top to bottom. */
const CELL = {
  chestnut: 0,
  oak: 1,
  birch: 2,
  beech: 3,
  riparian: 4,
  pine: 5,
  eucalyptus: 6,
  hazel: 7,
  grass: 8,
  dry: 9,
  fern: 10,
  bramble: 11,
  dryFern: 12,
  gorse: 13,
  planeTree: 14,
  laurel: 15,
} as const;
/** Trunk color, in the third number of `aLeaf`: leaves carry 1. */
const WOOD = { brown: 0, birch: 0.1, grey: 0.2, pale: 0.3, pine: 0.4 } as const;
/** The same trunk seen from afar. */
const FROM_AFAR: Record<number, [number, number, number]> = {
  0: [0.1, 0.085, 0.066],
  1: [0.52, 0.51, 0.47],
  2: [0.2, 0.2, 0.18],
  3: [0.36, 0.33, 0.27],
  4: [0.2, 0.125, 0.085],
};
class MeshPart {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  point(p: Vector3, n: Vector3, u: number, v: number, light: number, sway: number, sheet = 1) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.col.push(light, sway, sheet);
    return this.pos.length / 3 - 1;
  }
  /** Card resting on `base`, growing towards `above`. The caller decides the normal: it gives the canopy volume. */
  tile(cell: number, base: Vector3, above: Vector3, side: Vector3, normal: (p: Vector3) => Vector3, light: number, sway: [number, number]) {
    const u0 = (cell % 4) / 4,
      v0 = 1 - Math.floor(cell / 4) / 4,
      k: number[] = [];
    for (const [a, b] of [
      [-0.5, 0],
      [0.5, 0],
      [0.5, 1],
      [-0.5, 1],
    ] as const) {
      const p = base.clone().addScaledVector(side, a).addScaledVector(above, b);
      k.push(this.point(p, normal(p), u0 + (a + 0.5) / 4, v0 - 0.25 + b / 4, light * (0.78 + 0.22 * b), sway[b]));
    }
    this.idx.push(k[0]!, k[1]!, k[2]!, k[0]!, k[2]!, k[3]!);
  }
  torso(a: Vector3, b: Vector3, ra: number, rb: number, faces: number, sway: [number, number], light: number, wood = 0) {
    const centerline = b.clone().sub(a).normalize(),
      x = new Vector3(0, 0, 1).cross(centerline);
    if (x.lengthSq() < 0.01) x.set(1, 0, 0);
    x.normalize();
    const z = centerline.clone().cross(x),
      i0 = this.pos.length / 3;
    for (let i = 0; i <= faces; i++)
      for (const [p, r, w] of [
        [a, ra, sway[0]],
        [b, rb, sway[1]],
      ] as const) {
        const n = x
          .clone()
          .multiplyScalar(Math.cos((i / faces) * 6.2832))
          .addScaledVector(z, Math.sin((i / faces) * 6.2832));
        this.point(p.clone().addScaledVector(n, r), n, 0.0029, 0.9971, light, w, wood); // the grey, opaque patch in the corner of the sheet
      }
    for (let i = 0; i < faces; i++) {
      const q = i0 + i * 2;
      this.idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  }
  geo(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aLeaf', new BufferAttribute(new Float32Array(this.col), 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Habit of each species, in the order of `SPECIES` (build.ts) and with the height in `HIGH`. */
type Build = {
  canopy: [centre: number, radius: number, middle: number];
  gridCells: number[];
  /** Meters of each branch. */ size: number;
  radius: number;
  /** Branches at close and medium range. */ n: [number, number];
  wood: number;
  /** Clumps of the canopy; `floors`: branches in tiers around the trunk; `bush`: several stems from the ground. */ clumps?: number;
  floors?: boolean;
  bush?: boolean;
  /** The branches hang. */ falls?: number;
};
const BUILDS: Build[] = [
  { canopy: [7.6, 4.5, 5.0], gridCells: [CELL.chestnut], size: 2.5, radius: 0.3, n: [130, 30], wood: WOOD.brown, clumps: 13 }, // chestnut: wide, round canopy
  { canopy: [7.0, 4.7, 4.5], gridCells: [CELL.oak], size: 2.3, radius: 0.3, n: [125, 30], wood: WOOD.grey, clumps: 10 }, // oak: open and uneven
  { canopy: [7.4, 2.3, 5.2], gridCells: [CELL.birch], size: 1.9, radius: 0.13, n: [95, 26], wood: WOOD.birch, clumps: 12, falls: 0.75 }, // birch: slender, you can see through it
  { canopy: [9.4, 4.4, 6.9], gridCells: [CELL.beech], size: 2.5, radius: 0.32, n: [150, 34], wood: WOOD.grey, clumps: 15 }, // beech: tall and dense
  { canopy: [7.2, 2.9, 5.2], gridCells: [CELL.riparian], size: 2.0, radius: 0.18, n: [110, 28], wood: WOOD.brown, clumps: 13 }, // alder and ash
  { canopy: [10.4, 3.5, 7.4], gridCells: [CELL.pine], size: 2.5, radius: 0.24, n: [135, 32], wood: WOOD.pine, floors: true }, // pine
  { canopy: [14.2, 3.0, 6.6], gridCells: [CELL.eucalyptus], size: 2.3, radius: 0.24, n: [85, 24], wood: WOOD.pale, clumps: 9, falls: 0.55 }, // eucalyptus: sparse, tall canopy
  { canopy: [2.5, 2.0, 2.0], gridCells: [CELL.hazel], size: 1.5, radius: 0.05, n: [46, 13], wood: WOOD.grey, bush: true }, // hazel
  { canopy: [0.6, 0.9, 0.9], gridCells: [CELL.gorse], size: 1.3, radius: 0, n: [11, 5], wood: 0, bush: true }, // gorse and broom
  { canopy: [7.6, 4.2, 4.4], gridCells: [CELL.planeTree], size: 2.4, radius: 0.27, n: [115, 28], wood: WOOD.pale, clumps: 12 }, // London plane for promenades
  { canopy: [2.7, 1.7, 2.5], gridCells: [CELL.laurel], size: 1.5, radius: 0.05, n: [52, 14], wood: WOOD.brown, bush: true }, // laurel and holly
];
function createTree(e: Build, seed: number, tiles: number, large: number, faces: number): BufferGeometry {
  const r = rngFrom(seed),
    m = new MeshPart(),
    [yc, rx, ry] = e.canopy,
    centre = new Vector3(0, yc, 0),
    R = new Vector3(rx, ry, rx);
  const normal = (p: Vector3) =>
    p
      .clone()
      .sub(centre)
      .divide(R)
      .add(new Vector3(0, 0.25, 0))
      .normalize();
  /** A branch at `p` growing outwards. `deep`: 0 at the heart of the canopy and 1 at the edge. */
  const branch = (p: Vector3, grows: Vector3, t: number) => {
    const deep = Math.min(1, p.clone().sub(centre).divide(R).length()),
      side = new Vector3(r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5).cross(grows).normalize();
    m.tile(
      e.gridCells[Math.floor(r() * e.gridCells.length)]!,
      p.clone().addScaledVector(grows, -t * 0.5),
      grows.clone().multiplyScalar(t),
      side.multiplyScalar(t),
      normal,
      (0.36 + 0.64 * deep ** 1.5) * (0.8 + (0.26 * ((p.y - yc) / ry + 1)) / 2 + 0.1 * r()),
      [0.35, 1],
    );
  };
  if (e.bush) {
    if (e.radius)
      for (let i = 0; i < (faces > 3 ? 7 : 3); i++) {
        const a = i * 2.4 + r(),
          k = rx * (0.3 + 0.4 * r());
        m.torso(
          new Vector3(Math.cos(a) * 0.15, -0.3, Math.sin(a) * 0.15),
          new Vector3(Math.cos(a) * k, yc + ry * 0.4 * r(), Math.sin(a) * k),
          e.radius,
          e.radius * 0.4,
          3,
          [0, 0.3],
          1.6,
          e.wood,
        );
      }
    for (let i = 0; i < tiles; i++) {
      const a = i * 2.4 + r() * 0.8,
        t = e.size * large * (0.75 + 0.5 * r()),
        y = e.radius ? ((i + r()) / tiles) ** 0.8 : 0.32,
        k = rx * Math.sqrt(1 - (y * 0.86) ** 2) * (0.45 + 0.5 * r());
      const outside = new Vector3(Math.cos(a), 0, Math.sin(a));
      branch(
        outside
          .clone()
          .multiplyScalar(e.radius ? k : k * 0.55)
          .setY(y * (yc + ry) * 0.92 + 0.15),
        outside
          .multiplyScalar(e.radius ? 0.55 : 0.28)
          .add(new Vector3(0, 1, 0))
          .normalize(),
        t,
      );
    }
    return m.geo();
  }
  const skew = e.floors ? 0.25 : 0.9,
    summit = new Vector3((r() - 0.5) * skew, yc + ry * (e.floors ? 0.88 : 0.55), (r() - 0.5) * skew),
    middle = new Vector3((r() - 0.5) * 0.5, yc - ry * 0.6, (r() - 0.5) * 0.5);
  m.torso(new Vector3(0, -0.6, 0), middle, e.radius * 1.25, e.radius * 0.8, faces, [0, 0.12], 2.6, e.wood);
  m.torso(middle, summit, e.radius * 0.8, e.radius * 0.2, faces, [0.12, 0.5], 1.9, e.wood);
  if (e.floors) {
    // blunt-tipped cone: the branches come out of the trunk, almost horizontal at the bottom and upwards at the top
    for (let i = 0; i < tiles; i++) {
      const s = ((i + r() * 0.7) / tiles) ** 0.78,
        floor = (Math.round(s * 9) / 9) * 0.65 + s * 0.35,
        y = yc - ry + floor * ry * 1.96,
        width = rx * Math.min(1, (1.06 - floor) * 1.55) * (0.72 + 0.4 * r()),
        a = i * 2.4 + r() * 0.6,
        k = width * (0.35 + 0.6 * Math.sqrt(r()));
      const outside = new Vector3(Math.cos(a), 0, Math.sin(a));
      branch(
        outside.clone().multiplyScalar(k).setY(y),
        outside.add(new Vector3(0, 0.12 + 1.5 * floor ** 3 + r() * 0.25, 0)).normalize(),
        e.size * large * (0.8 + 0.4 * r()) * (1.1 - 0.35 * floor),
      );
    }
    return m.geo();
  }
  if (faces > 3)
    for (let i = 0; i < 6; i++) {
      const a = r() * 6.28,
        y = yc - ry * (0.65 - i * 0.18);
      m.torso(
        new Vector3(0, y - 0.7, 0),
        new Vector3(Math.cos(a) * rx * 0.68, y + ry * 0.24, Math.sin(a) * rx * 0.68),
        e.radius * 0.4,
        0.03,
        4,
        [0.12, 0.5],
        1.7,
        e.wood,
      );
    }
  // Clumps: the canopy is split into groups, with gaps between them. A smooth ellipse reads as a balloon.
  const N = e.clumps ?? 13,
    clumps = Array.from({ length: N }, (_, i) => {
      if (i === 0) return centre.clone(); // the heart, so the sky isn't seen through it
      const y = 1 - ((i - 0.6) / (N - 1)) * 1.75,
        a = i * 2.4 + r() * 0.7,
        k = Math.sqrt(Math.max(0, 1 - y * y)) * (0.62 + 0.26 * r());
      return new Vector3(Math.cos(a) * rx * k, yc + y * ry * (0.7 + 0.16 * r()), Math.sin(a) * rx * k);
    });
  for (let i = 0; i < tiles; i++) {
    const b = clumps[i % N]!,
      d = new Vector3(r() - 0.5, r() - 0.45, r() - 0.5).normalize(),
      p = b.clone().add(d.multiply(new Vector3(rx, ry * 0.8, rx)).multiplyScalar(0.4 * Math.cbrt(r())));
    const grows = p
      .clone()
      .sub(centre)
      .divide(R)
      .normalize()
      .multiplyScalar(0.8)
      .add(new Vector3((r() - 0.5) * 0.9, (0.45 + r() * 0.3) * (1 - 1.7 * (e.falls ?? 0)), (r() - 0.5) * 0.9))
      .normalize();
    branch(p, grows, e.size * large * (0.75 + 0.5 * r()));
  }
  return m.geo();
}
/** Width and height of each tree's portrait, with air around it: if the canopy touches the edge, from afar it looks square. */
function frame(g: BufferGeometry): [number, number] {
  const p = g.getAttribute('position');
  let x = 0,
    y = 0;
  for (let i = 0; i < p.count; i++) {
    x = Math.max(x, Math.abs(p.getX(i)));
    y = Math.max(y, p.getY(i));
  }
  return [x * 2.12, y * 1.05];
}
function createBush(gridCells: number[], flatPlanes: number, width: number, high: number, seed: number, sway: number): BufferGeometry {
  const r = rngFrom(seed),
    m = new MeshPart();
  for (let i = 0; i < flatPlanes; i++) {
    const a = (i / flatPlanes) * Math.PI + r() * 0.5,
      d = new Vector3(Math.cos(a), 0, Math.sin(a)),
      k = 0.8 + r() * 0.4,
      tilts = new Vector3(-d.z, 0, d.x).multiplyScalar((r() - 0.5) * 0.5 * high);
    m.tile(
      gridCells[i % gridCells.length]!,
      new Vector3((r() - 0.5) * width * 0.25, -0.05, (r() - 0.5) * width * 0.25),
      new Vector3(0, high * k, 0).add(tilts),
      d.multiplyScalar(width * k),
      (p) => new Vector3(p.x * 0.4, 1, p.z * 0.4).normalize(),
      0.95,
      [0, sway],
    );
  }
  return m.geo();
}

const WIND = `{ vec4 root = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_INSTANCING
    root = instanceMatrix * root;
  #endif
  float f = uTime * 1.5 + root.x * 0.11 + root.z * 0.17, g = 0.5 + 0.5 * sin(uTime * 0.37 + root.x * 0.013);
  vec3 b = vec3(sin(f) + 0.5 * sin(f * 2.3 + position.y), 0.0, cos(f * 0.8)) * 0.045 + sin(uTime * 5.0 + position * 7.0) * 0.012;
  transformed += b * aLeaf.y * (0.35 + 0.65 * g); vLeaf = aLeaf.x; vGreen = aLeaf.z; vRoot = (modelMatrix * root).xyz; }`;
const BACKLIGHT = (howMuch: number) => `{ vec3 v = normalize(vWorld - cameraPosition); float against = pow(max(dot(v, V_SOL), 0.0), 3.0);
  gl_FragColor.rgb += diffuseColor.rgb * diffuseColor.rgb * vLeafLight * vec3(1.25, 1.05, 0.45) * (0.05 + ${howMuch.toFixed(2)} * against) * vLeaf * step(0.6, vGreen); }`;
const DITHER = 'float segment(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';

export function createVegetation(c: Commons, t: Textures, renderer: WebGLRenderer) {
  const group = new Group();
  group.name = 'vegetation';
  const material = (keyName: string, start: number, until: number, backlight: number) =>
    inValley(new MeshLambertMaterial({ map: t.leaves, alphaTest: 0.42, side: DoubleSide }), c, {
      keyName: `sheet-${keyName}`,
      vertex: ['attribute vec3 aLeaf; varying float vLeaf; varying vec3 vRoot; varying float vGreen;', WIND],
      fragment: `varying float vLeaf; varying vec3 vRoot; varying float vGreen; ${DITHER}`,
      color: `{ float d = distance(vRoot.xz, cameraPosition.xz), k = segment(gl_FragCoord.xy);
      if (${start > 0 ? `k > smoothstep(${(start - FADE).toFixed(1)}, ${start.toFixed(1)}, d) || ` : ''}k < smoothstep(${(until - FADE).toFixed(1)}, ${until.toFixed(1)}, d)) discard;
      diffuseColor.rgb *= vLeaf;
      if (vGreen < 0.6) { diffuseColor.a = 1.0; vec4 b = texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.22) / 1.3), e = texture2D(uNoise, vec2(vWorld.x - vWorld.z, vWorld.y) / 3.0); float q = b.a * 0.7 + b.b * 0.3; vec3 m0 = vec3(0.085, 0.072, 0.056), m1 = vec3(0.20, 0.185, 0.155); float moss = 0.75;
        if (vGreen > 0.35) { m0 = vec3(0.10, 0.058, 0.038); m1 = vec3(0.27, 0.165, 0.105); moss = 0.2; }
        else if (vGreen > 0.25) { q = smoothstep(0.35, 0.6, e.r); m0 = vec3(0.21, 0.19, 0.145); m1 = vec3(0.46, 0.43, 0.35); moss = 0.15; }
        else if (vGreen > 0.15) { m0 = vec3(0.12, 0.12, 0.105); m1 = vec3(0.27, 0.27, 0.24); moss = 0.6; }
        else if (vGreen > 0.05) { vec4 r = texture2D(uNoise, vec2((vWorld.x + vWorld.z) * 0.6, vWorld.y * 3.1) / 2.2); q = smoothstep(0.36, 0.46, r.b); m0 = vec3(0.05, 0.045, 0.04); m1 = vec3(0.66, 0.65, 0.60); moss = 0.1; }
        diffuseColor.rgb = mix(mix(m0, m1, q), vec3(0.075, 0.10, 0.03), smoothstep(0.5, 0.75, e.g) * moss); } }`,
      normal: 'normal = normalize(vNormal);',
      final: BACKLIGHT(backlight),
    });

  // ---------- trees ----------
  const nearMat = material('near', 0, NEAR, 1.5),
    midMat = material('middle', NEAR, MID, 1.3);
  const levels = BUILDS.map((e, i) => {
    const make = (geo: BufferGeometry, m: MeshLambertMaterial, cap: number, shadow: boolean) => {
      const x = new InstancedMesh(geo, m, cap);
      x.instanceMatrix.setUsage(DynamicDrawUsage);
      x.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      x.count = 0;
      x.frustumCulled = false;
      x.castShadow = shadow;
      x.receiveShadow = true;
      group.add(x);
      return x;
    };
    return {
      near: make(createTree(e, 11 + i, e.n[0], 1.05, 6), nearMat, 420, true),
      middle: make(createTree(e, 11 + i, e.n[1], 1.9, 3), midMat, 1500, false),
    };
  });

  // ---------- distant billboards: the tree itself, portrayed on opening ----------
  const models = BUILDS.map((e, i) => createTree(e, 11 + i, Math.round(e.n[0] * 1.7), 1, 5)),
    frames = models.map(frame),
    N = BUILDS.length,
    portrait = portray(renderer, models, frames, t);
  const farMat = inValley(new MeshLambertMaterial({ map: portrait, alphaTest: 0.55 }), c, {
    keyName: 'kdtree-far',
    vertex: [
      `attribute vec4 aTree; attribute vec3 aTint; varying vec3 vTint; varying vec2 vQ; const vec2 FRAME[${N}] = vec2[${N}](${frames.map((q) => `vec2(${q[0].toFixed(2)}, ${q[1].toFixed(2)})`).join(', ')});`,
      `
      vec2 foot = aTree.xz + modelMatrix[3].xz; vec2 towardCam = normalize(cameraPosition.xz - foot); float dCam = distance(cameraPosition.xz, foot), species = floor(aTree.w), sizeScale = fract(aTree.w) * 4.0;
      vec2 med = FRAME[int(species)];
      float see = step(${(MID - FADE).toFixed(1)}, dCam);
      transformed = aTree.xyz + (vec3(towardCam.y, 0.0, -towardCam.x) * position.x * med.x + vec3(0.0, position.y * med.y, 0.0)) * sizeScale * see;
      vTint = aTint; vQ = vec2(position.x * 2.0, position.y * 2.0 - 1.0);
      float rng = fract(aTree.x * 0.731 + aTree.z * 0.417); vMapUv = vec2((species + (rng < 0.5 ? position.x : -position.x) * 0.98 + 0.5) / ${N}.0, position.y);
      transformed.xz += vec2(towardCam.y, -towardCam.x) * position.x * med.x * sizeScale * see * (fract(rng * 7.0) * 0.36 - 0.12);
      vNormal = normalize(mat3(viewMatrix) * normalize(vec3(towardCam.x * 0.55, 0.45, towardCam.y * 0.55) + vec3(towardCam.y, 0.0, -towardCam.x) * vQ.x * 0.9 + vec3(0.0, vQ.y * 0.5, 0.0)));`,
    ],
    fragment: `varying vec3 vTint; varying vec2 vQ; ${DITHER}`,
    color: `{ float d = distance(vWorld.xz, cameraPosition.xz); if (segment(gl_FragCoord.xy) > smoothstep(${(MID - FADE).toFixed(1)}, ${MID.toFixed(1)}, d)) discard; diffuseColor.rgb *= vTint; }`,
    final: `{ vec3 v = normalize(vWorld - cameraPosition); gl_FragColor.rgb += diffuseColor.rgb * vLeafLight * vec3(1.2, 1.05, 0.5) * 0.10 * pow(max(dot(v, V_SOL), 0.0), 3.0); }`,
  });
  const base = new BufferGeometry();
  base.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  base.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  base.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  base.setIndex([0, 1, 2, 0, 2, 3]);
  // ---------- verge: grass, fern, bramble and shrub ----------
  const vergeMat = material('verge', 0, 95, 1.1);
  const shapes = [
    createBush([CELL.grass], 3, 0.95, 0.62, 1, 1),
    createBush([CELL.dry, CELL.grass], 3, 1.0, 0.85, 2, 1.2),
    createBush([CELL.fern, CELL.fern, CELL.dryFern], 3, 1.5, 1.2, 3, 0.7),
    createBush([CELL.bramble], 5, 1.7, 1.25, 4, 0.5),
    createTree(BUILDS[7]!, 31, 20, 1.15, 3).scale(0.62, 0.62, 0.62),
    createBush([CELL.dryFern, CELL.dryFern, CELL.fern], 3, 1.6, 1.25, 6, 0.7),
    createBush([CELL.gorse], 4, 1.7, 1.5, 7, 0.3),
  ];

  type Chunk = { group: Group; trees: Float32Array; x: number; z: number; verge: InstancedMesh[] };
  const chunks = new Map<string, Chunk>(),
    last = new Vector3(1e9, 0, 0),
    m = new Matrix4(),
    pos = new Vector3(),
    esc = new Vector3(),
    turnTo = new Quaternion(),
    Y = new Vector3(0, 1, 0),
    tint = new Color();
  let reach = 1;
  return {
    group,
    /** Share of the medium trees that are drawn. */
    reach(v: number): void {
      if (v !== reach) {
        reach = v;
        last.x = 1e9;
      }
    },
    put(p: ChunkParts): void {
      const [x, z] = corner(p.keyName),
        g = new Group();
      g.position.set(x, 0, z);
      g.name = `plants-${p.keyName}`;
      const n = p.trees.length / TREE;
      if (n) {
        const geo = new InstancedBufferGeometry();
        geo.index = base.index;
        for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, base.getAttribute(k));
        const a4 = new Float32Array(n * 4),
          a3 = new Float32Array(n * 3),
          a = p.trees;
        for (let i = 0; i < n; i++) {
          const o = i * TREE;
          a4.set([a[o]!, a[o + 1]!, a[o + 2]!, a[o + 6]! + a[o + 4]! / 4], i * 4);
          a3.set([a[o + 7]!, a[o + 8]!, a[o + 9]!], i * 3);
        }
        geo.setAttribute('aTree', new InstancedBufferAttribute(a4, 4));
        geo.setAttribute('aTint', new InstancedBufferAttribute(a3, 3));
        geo.instanceCount = n;
        geo.boundingSphere = new Sphere(new Vector3(250, (p.roof + p.ground) / 2, 250), Math.hypot(354, (p.roof - p.ground) / 2) + 30);
        const x = new Mesh(geo, farMat);
        x.name = 'trees-far';
        g.add(x);
      }
      const verge = p.verge.map((l) => {
        const k = l.matrices.length / 16,
          x = new InstancedMesh(shapes[l.shape]!, vergeMat, k);
        x.instanceMatrix = new InstancedBufferAttribute(l.matrices, 16);
        x.instanceColor = new InstancedBufferAttribute(l.tints, 3);
        x.boundingSphere = new Sphere(new Vector3(...l.centre), l.radius);
        x.castShadow = l.shape === 3 || l.shape === 4 || l.shape === 6;
        x.receiveShadow = true;
        x.visible = false;
        x.name = 'verge';
        g.add(x);
        return x;
      });
      group.add(g);
      chunks.set(p.keyName, { group: g, trees: p.trees, x, z, verge });
      last.x = 1e9;
    },
    remove(keyName: string): void {
      const t = chunks.get(keyName);
      if (!t) return;
      chunks.delete(keyName);
      group.remove(t.group);
      t.verge.forEach((x) => x.dispose());
      t.group.children.forEach((o) => {
        if (o.name === 'trees-far') {
          const g = (o as Mesh).geometry;
          g.index = null;
          for (const k of ['position', 'normal', 'uv']) g.deleteAttribute(k);
          g.dispose();
        }
      });
      last.x = 1e9;
    },
    /** Splits the nearby trees between the two levels. Only when the camera advances 3 m. */
    refresh(eye: Vector3): void {
      for (const t of chunks.values())
        for (const x of t.verge) {
          const c = x.boundingSphere!.center;
          x.visible = Math.hypot(c.x + t.x - eye.x, c.z + t.z - eye.z) < 95 + x.boundingSphere!.radius;
        }
      if (last.distanceTo(eye) < 3) return;
      last.copy(eye);
      const offsetX = Math.round(eye.x / 100) * 100,
        offsetZ = Math.round(eye.z / 100) * 100;
      const everybody = levels.flatMap((n) => [n.near, n.middle]);
      everybody.forEach((x) => {
        x.count = 0;
        x.position.set(offsetX, 0, offsetZ);
      });
      for (const t of chunks.values()) {
        const cap = MID + 4;
        if (eye.x < t.x - cap || eye.x > t.x + 500 + cap || eye.z < t.z - cap || eye.z > t.z + 500 + cap) continue;
        const a = t.trees,
          ex = eye.x - t.x,
          ez = eye.z - t.z;
        for (let o = 0; o < a.length; o += TREE) {
          const dx = a[o]! - ex,
            dz = a[o + 2]! - ez;
          if (dx > cap || dx < -cap || dz > cap || dz < -cap) continue;
          const d = Math.hypot(dx, dz);
          if (d > cap) continue;
          const nv = levels[a[o + 6]!]!;
          m.compose(
            pos.set(a[o]! + t.x - offsetX, a[o + 1]!, a[o + 2]! + t.z - offsetZ),
            turnTo.setFromAxisAngle(Y, a[o + 3]!),
            esc.set(a[o + 4]!, a[o + 5]!, a[o + 4]!),
          );
          tint.setRGB(a[o + 7]!, a[o + 8]!, a[o + 9]!);
          if (d < NEAR + 4 && nv.near.count < nv.near.instanceMatrix.count) {
            nv.near.setMatrixAt(nv.near.count, m);
            nv.near.setColorAt(nv.near.count++, tint);
          }
          if (
            d > NEAR - FADE - 4 &&
            (reach === 1 || d < NEAR + 8 || (o / TREE) % 10 < reach * 10) &&
            nv.middle.count < nv.middle.instanceMatrix.count
          ) {
            nv.middle.setMatrixAt(nv.middle.count, m);
            nv.middle.setColorAt(nv.middle.count++, tint);
          }
        }
      }
      // only what's used is uploaded: there are eleven species and almost all are half empty
      everybody.forEach((x) => {
        for (const q of [x.instanceMatrix, x.instanceColor!]) {
          q.clearUpdateRanges();
          if (x.count) {
            q.addUpdateRange(0, x.count * q.itemSize);
            q.needsUpdate = true;
          }
        }
      });
    },
    closeUp(): void {
      for (const k of [...chunks.keys()]) this.remove(k);
      levels.forEach((n) =>
        [n.near, n.middle].forEach((x) => {
          x.geometry.dispose();
          x.dispose();
        }),
      );
      shapes.forEach((f) => f.dispose());
      base.dispose();
      portrait.dispose();
    },
  };
}

function portray(renderer: WebGLRenderer, trees: BufferGeometry[], frames: [number, number][], t: Textures) {
  const L = 256,
    rt = new WebGLRenderTarget(L * trees.length, L * 2, {
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      colorSpace: SRGBColorSpace,
      samples: 4,
    });
  const scene = new Scene(),
    m = new MeshBasicMaterial({ map: t.leaves, alphaTest: 0.35, side: DoubleSide, vertexColors: true, toneMapped: false });
  const before = renderer.getRenderTarget(),
    alpha = renderer.getClearAlpha(),
    color = renderer.getClearColor(new Color()),
    shadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x4e5a2a, 0);
  renderer.clear();
  renderer.autoClear = false;
  trees.forEach((g, i) => {
    const h = g.getAttribute('aLeaf'),
      c = new Float32Array(h.count * 3);
    for (let k = 0; k < h.count; k++)
      if (h.getZ(k) > 0.6) c.fill(h.getX(k), k * 3, k * 3 + 3);
      else
        c.set(
          FROM_AFAR[Math.round(h.getZ(k) * 10)]!.map((v) => v / 0.216),
          k * 3,
        );
    g.setAttribute('color', new BufferAttribute(c, 3));
    const mesh = new Mesh(g, m),
      [w, a] = frames[i]!,
      cam = new OrthographicCamera(-w / 2, w / 2, a, 0, 0.1, 60);
    cam.position.set(0, 0, 30);
    scene.add(mesh);
    rt.viewport.set(i * L, 0, L, L * 2);
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    scene.remove(mesh);
    g.dispose();
  });
  renderer.autoClear = true;
  renderer.setRenderTarget(before);
  renderer.setClearColor(color, alpha);
  renderer.shadowMap.enabled = shadows;
  rt.texture.anisotropy = 4;
  return rt.texture;
}
