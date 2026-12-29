/** The ground of a detailed street: manhole covers, drains, patches and leaves along the curb. They are decals in a single mesh, stuck to the asphalt or the sidewalk. */
import type { Roadway, MeshPart } from './build';

type P3 = [number, number, number];
/** Read by the `patch` shader in `valley/materials.ts`. */
export const DECAL = { cover: 0, manhole: 1, drain: 2, patch: 3, leaves: 4 } as const;
const SQUARE = 2.15; // the parking strip, between the roadway and the sidewalk

/** `p`, the roadway already relative to the chunk; `trees`, where leaves fall. Randomness comes from the place: two loads give the same street. */
export function pave(
  roadways: readonly {
    c: Roadway;
    p: readonly P3[];
    /** Where a sidewalk is really drawn, on each side: the code only asks for it. */ sidewalk?: Record<number, boolean[]> | undefined;
  }[],
  trees: readonly (readonly [number, number])[],
  rngAt: (x: number, z: number, salVal?: number) => () => number,
): MeshPart | undefined {
  const pos: number[] = [],
    uv: number[] = [],
    house: number[] = [],
    idx: number[] = [];
  for (const { c, p, sidewalk } of roadways) {
    if (!c.detailed || c.bridge || c.tunnel) continue;
    const M = c.width / 2;
    for (let i = 0; i < p.length - 1; i++) {
      if (c.detailed[i] !== '1' || c.detailed[i + 1] !== '1') continue;
      const a = p[i]!,
        b = p[i + 1]!,
        l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (l < 1.2) continue;
      const tx = (b[0] - a[0]) / l,
        tz = (b[2] - a[2]) / l,
        nx = -tz,
        nz = tx,
        r = rngAt(a[0], a[2], 71),
        junction = [c.right[i], c.left[i], c.right[i + 1], c.left[i + 1]].includes('4');
      /** Rectangle along the street: `s0..s1` meters from the point, `d0..d1` to the right. */
      const decal = (what: number, s0: number, s1: number, d0: number, d1: number, climbs: number, seed: number) => {
        const k = pos.length / 3;
        for (const [s, d] of [
          [s0, d0],
          [s1, d0],
          [s1, d1],
          [s0, d1],
        ] as const) {
          pos.push(a[0] + tx * s + nx * d, a[1] + ((b[1] - a[1]) * s) / l + climbs, a[2] + tz * s + nz * d);
          uv.push(d, s);
          house.push(what, d0, s0, seed);
        }
        idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
      };
      const T = DECAL,
        en = (m: number) => r() * Math.max(0, l - m);
      if (r() < 0.24) {
        const s = en(0.7),
          d = (r() - 0.5) * (c.width - 1.6);
        decal(T.cover, s, s + 0.66, d - 0.33, d + 0.33, 0.02, r());
      }
      if (r() < 0.2 && l > 3) {
        const extent = 1.5 + r() * (l - 1.6),
          width = 0.7 + r() * 1.5,
          d = (r() - 0.5) * (c.width - width - 0.3),
          s = en(extent);
        decal(T.patch, s, s + extent, d - width / 2, d + width / 2, 0.012, r());
      }
      for (const g of [1, -1] as const) {
        const code = (g > 0 ? c.right : c.left)[i],
          nextCode = (g > 0 ? c.right : c.left)[i + 1];
        if ((code !== '3' && code !== '7') || nextCode !== code || (sidewalk && !(sidewalk[g]?.[i] && sidewalk[g]?.[i + 1]))) continue;
        const edge = M + (code === '7' ? SQUARE : 0),
          clamp = (x: number, y: number): [number, number] => (g > 0 ? [x, y] : [-y, -x]);
        const foliage = trees.reduce((q, [x, z]) => Math.max(q, 1 - Math.hypot(x - a[0], z - a[2]) / 24), 0),
          density = 0.22 + 0.6 * foliage + 0.15 * r();
        decal(T.leaves, 0, l, ...clamp(edge - 1.25, edge - 0.01), 0.026, Math.min(0.99, density) * g);
        if (r() < 0.16) {
          const s = en(0.8);
          decal(T.drain, s, s + 0.75, ...clamp(edge - 0.36, edge - 0.03), 0.022, r());
        }
        if (!junction && r() < 0.34) {
          const s = en(0.5),
            d = edge + 0.45 + r() * 0.75;
          decal(T.manhole, s, s + 0.44, ...clamp(d, d + 0.44), 0.165, r());
        }
      }
    }
  }
  if (!idx.length) return undefined;
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  return { pos: new Float32Array(pos), nor, uv: new Float32Array(uv), house: new Float32Array(house), idx: new Uint32Array(idx) };
}
