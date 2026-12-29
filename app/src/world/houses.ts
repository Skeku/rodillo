/** Houses from Catastro data: real footprint and floors, year, use, party walls and roof color.
 *  The types come from looking at the valley's streets: brick blocks with glazed bay windows and commercial ground floors, colored terraces with garages,
 *  old rendered houses and sheet-metal industrial sheds. Windows are drawn by the shader; here it is decided where they go. */
import { ShapeUtils, Vector2 } from 'three';
import { groundFloors, hangers, grille, distribute, type ShopUnit, Siding, type Plate } from './groundFloors';
import type { MeshPart } from './build';

/** `sides`, one code per wall: c street, l free, m party wall, 1 to 9 or z floor up to which another volume of the same house covers it. */
export type Edificio = {
  id: string;
  house: number;
  footprint: [number, number][];
  sides: string;
  n: number;
  usage: string;
  year: number;
  elevation: number;
  roof?: string;
  color?: string;
  /** From its facade photo: r plaster, l brick, p stone, c sheet metal. */ wall?: string;
  /** Ground floor color, if different. */ lowPart?: string;
  /** g glazed gallery, b balconies, k gallery corridor, t shop, v old, o and w dark or white joinery, z bands. */ traits?: string;
  /** How much it is stretched to reach its laser-measured height. Same for every volume of the house. */ q?: number;
  /** Faces a detailed street: ground floors, doorways and downpipes with volume. */ detailed?: 1;
  /** Its businesses, where the sign goes. */ shopUnits?: ShopUnit[];
};
type P2 = [number, number];
type P3 = [number, number, number];
/** Floor height. The shader uses the same. */
export const FLOOR = 2.9;
export const WALL = { plaster: 0, brick: 1, sheetMetal: 2, stone: 3, awning: 5, plain: 6, roofTile: 10, roofing: 11 } as const;
export const GROUND_FLOOR = { windows: 0, shop: 1, house: 2, warehouse: 3, blind: 4, glazedBalcony: 5 } as const;

const rng = (seed: number) => {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const toLinear = (h: string): P3 => [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2) as P3;
const BRICK: P3[] = [
  [0.36, 0.15, 0.1],
  [0.44, 0.21, 0.12],
  [0.3, 0.13, 0.09],
  [0.5, 0.33, 0.2],
  [0.4, 0.18, 0.12],
];
/** Whites and creams half the time; otherwise the ochres, greens, maroons and blues seen in the villages. */
const PLASTER: P3[] = [
  [0.74, 0.72, 0.67],
  [0.78, 0.76, 0.72],
  [0.7, 0.63, 0.5],
  [0.72, 0.68, 0.58],
  [0.68, 0.5, 0.2],
  [0.5, 0.58, 0.42],
  [0.38, 0.09, 0.08],
  [0.6, 0.36, 0.26],
  [0.46, 0.54, 0.62],
  [0.48, 0.46, 0.42],
  [0.62, 0.42, 0.22],
];

export class Houses {
  /** Whatever rises from `ground` is stretched by `factor`: that way the house reaches its measured height without moving its windows. */
  stretch(start: number, ground: number, factor: number): void {
    for (let i = start * 3 + 1; i < this.pos.length; i += 3)
      if (this.pos[i]! > ground) this.pos[i] = ground + (this.pos[i]! - ground) * factor;
  }
  readonly plates: Plate[] = [];
  /** A doorway number, two centimeters off the wall. */
  plate(p: Siding, u: number, y: number, num: string): void {
    const n = Number(num);
    if (!(n > 0 && n < 256)) return;
    const [x, z] = p.en(u, 0.02);
    this.plates.push({ p: [x, y, z], n: p.n, num: n });
  }
  get points(): number {
    return this.pos.length / 3;
  }
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private house: number[] = [];
  private facadeData: number[] = [];
  private idx: number[] = [];
  private detail: number[] = [];
  /** Whatever is added while this is true is only drawn up close. */
  fine = false;
  /** Flat convex polygon. `facadeData`: bay width, ground floor height, height with windows, and ground floor type plus seed. */
  face(
    vs: readonly (readonly [number, number, number, number, number])[],
    n: P3,
    tint: P3,
    wall: number,
    facadeData: readonly number[] = [0, 0, 0, GROUND_FLOOR.blind],
  ): void {
    const b = this.pos.length / 3;
    for (const [x, y, z, u, v] of vs) {
      this.pos.push(x, y, z);
      this.nor.push(...n);
      this.uv.push(u, v);
      this.house.push(...tint, wall);
      this.facadeData.push(...facadeData);
    }
    for (let k = 1; k < vs.length - 1; k++) (this.fine ? this.detail : this.idx).push(b, b + k, b + k + 1);
  }
  /** Curved surface: one normal and one color per point, so light slides over it instead of looking faceted. */
  gentle(vs: readonly P3[], normalsList: readonly P3[], tints: readonly P3[], tris: readonly number[], wall: number = WALL.plain): void {
    const b = this.pos.length / 3;
    vs.forEach((v, i) => {
      this.pos.push(...v);
      this.nor.push(...normalsList[i]!);
      this.uv.push(0, 0);
      this.house.push(...tints[i]!, wall);
      this.facadeData.push(0, 0, 0, GROUND_FLOOR.blind);
    });
    for (const t of tris) (this.fine ? this.detail : this.idx).push(b + t);
  }
  triangles(
    vs: readonly (readonly [number, number, number, number, number])[],
    tris: readonly number[],
    n: P3,
    tint: P3,
    wall: number,
  ): void {
    const b = this.pos.length / 3;
    for (const [x, y, z, u, v] of vs) {
      this.pos.push(x, y, z);
      this.nor.push(...n);
      this.uv.push(u, v);
      this.house.push(...tint, wall);
      this.facadeData.push(0, 0, 0, GROUND_FLOOR.blind);
    }
    for (const t of tris) this.idx.push(b + t);
  }
  mesh(): MeshPart | undefined {
    return this.idx.length + this.detail.length
      ? {
          pos: new Float32Array(this.pos),
          nor: new Float32Array(this.nor),
          uv: new Float32Array(this.uv),
          house: new Float32Array(this.house),
          facadeData: new Float32Array(this.facadeData),
          idx: new Uint32Array(this.idx.concat(this.detail)),
          basic: this.idx.length,
        }
      : undefined;
  }
}

/** Plane h = a·x + b·z + c. The roof is the minimum of a few of them: two make a gable roof and four a hip roof. */
type Flat = readonly [a: number, b: number, c: number];
const en = (p: Flat, x: number, z: number) => p[0] * x + p[1] * z + p[2];
export const roofHeight = (ps: readonly Flat[], x: number, z: number): number => Math.min(...ps.map((p) => en(p, x, z)));

/** Ridge direction: along the street if there are party walls, otherwise along the longer side of the house. */
export function roofPlanes(p: readonly P2[], sides: string, slope: number, hipRoof: boolean): Flat[] {
  let best: P2 = [1, 0],
    extent = 0;
  const items = p.map((a, i) => {
    const b = p[(i + 1) % p.length]!,
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz) || 1e-6;
    if (l > extent) {
      extent = l;
      best = [dx / l, dz / l];
    }
    return { d: [dx / l, dz / l] as P2, l, m: sides[i] === 'm' };
  });
  const another: P2 = [-best[1], best[0]],
    width = (d: P2): [number, number] => {
      let lo = Infinity,
        hi = -Infinity;
      for (const q of p) {
        const v = q[0] * d[0] + q[1] * d[1];
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return [lo, hi];
    };
  const siding = (d: P2) => items.reduce((s, e) => s + (e.m ? e.l * Math.abs(e.d[0] * -d[1] + e.d[1] * d[0]) : 0), 0),
    mA = siding(best),
    mB = siding(another),
    [a0, a1] = width(best),
    [b0, b1] = width(another);
  const alongA = Math.abs(mA - mB) > 3 ? mA > mB : a1 - a0 >= b1 - b0,
    r = alongA ? best : another,
    s = alongA ? another : best,
    [r0, r1] = alongA ? [a0, a1] : [b0, b1],
    [s0, s1] = alongA ? [b0, b1] : [a0, a1];
  const k = Math.min(slope, 3.2 / Math.max(0.5, (s1 - s0) / 2)),
    flatPlane = (d: P2, edge: number, signOf: number, q: number): Flat => [-d[0] * signOf * q, -d[1] * signOf * q, edge * signOf * q];
  const out = [flatPlane(s, s1, 1, k), flatPlane(s, s0, -1, k)];
  if (hipRoof)
    for (const [edge, signOf] of [
      [r1, 1],
      [r0, -1],
    ] as const) {
      const free = !p.some((a, i) => {
        const b = p[(i + 1) % p.length]!,
          u = ((a[0] + b[0]) * r[0] + (a[1] + b[1]) * r[1]) / 2;
        return sides[i] !== 'l' && sides[i] !== 'c' && Math.abs(u - edge) < 0.6;
      });
      if (free && r1 - r0 > (s1 - s0) * 0.6) out.push(flatPlane(r, edge, signOf, k));
    }
  return out;
}

/** Clips a polygon by the half-plane g(x, z) ≤ 0. */
function trimTo(p: readonly P2[], g: Flat): P2[] {
  const out: P2[] = [];
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length]!,
      u = en(g, a[0], a[1]),
      v = en(g, b[0], b[1]);
    if (u <= 0) out.push(a);
    if (u <= 0 !== v <= 0) {
      const t = u / (u - v);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  });
  return out;
}
/** Pushes each wall out by its own amount: the eaves overhang. */
export function fly(p: readonly P2[], overhang: readonly number[]): { p: P2[]; from: number[] } {
  const N = p.length,
    out: P2[] = [],
    from: number[] = [],
    nor = p.map((a, i): P2 => {
      const b = p[(i + 1) % N]!,
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    });
  p.forEach((q, i) => {
    const h = (i + N - 1) % N,
      n0 = nor[h]!,
      n1 = nor[i]!,
      d0 = overhang[h]!,
      d1 = overhang[i]!,
      detailed = n0[0] * n1[1] - n0[1] * n1[0];
    if (Math.abs(detailed) > 0.2) {
      const x = (d0 * n1[1] - d1 * n0[1]) / detailed,
        z = (d1 * n0[0] - d0 * n1[0]) / detailed;
      if (Math.hypot(x, z) < 1.6) {
        out.push([q[0] + x, q[1] + z]);
        from.push(i);
        return;
      }
    }
    if (Math.abs(d0 - d1) > 0.01 || Math.abs(detailed) > 0.2) {
      out.push([q[0] + n0[0] * d0, q[1] + n0[1] * d0]);
      from.push(-1);
    }
    out.push([q[0] + n1[0] * d1, q[1] + n1[1] * d1]);
    from.push(i);
  });
  return { p: out, from };
}

export type Traces = {
  high: (n: number) => number;
  lowPart: number;
  wall: number;
  tint: P3;
  groundFloorType: number;
  step: number;
  glazedBalcony: number;
  roofing: number;
  slope: number;
  four: boolean;
  seed: number;
  /** Ground floor color, if different. */ groundTint?: P3 | undefined;
};
/** Which house it is. Same for all its volumes: `floors` is the tallest. */
function invent(e: Edificio, floors: number, area: number): Traces {
  const r = rng(e.house),
    a = [r(), r(), r(), r(), r(), r(), r()] as const,
    year = e.year || 1955,
    c = e.roof ? e.roof.match(/../g)!.map((h) => parseInt(h, 16)) : null,
    red = !c || c[0]! - c[2]! > 11;
  const warehouse = e.usage === 'industrial' && area > 110,
    church = e.usage === 'church',
    agricultural = e.usage === 'agricultural' || e.usage === 'garage' || (e.usage === 'industrial' && !warehouse);
  const brick = !warehouse && !church && !agricultural && year >= 1955 && a[0] < (floors >= 4 ? 0.74 : floors === 3 ? 0.36 : 0.1);
  const wall = warehouse
    ? a[0] < 0.7
      ? WALL.sheetMetal
      : WALL.plaster
    : church || (agricultural && year < 1940 && a[0] < 0.5)
      ? WALL.stone
      : brick
        ? WALL.brick
        : WALL.plaster;
  const shop = !agricultural && !warehouse && !church && (e.usage === 'commerce' || (floors >= 3 && a[1] < 0.72)),
    lowPart = warehouse ? (floors === 1 ? 6.2 : 4.2) : church ? 6.5 : shop ? 3.4 : agricultural ? 2.7 : FLOOR;
  const whites = floors >= 4 ? 0.55 : 0.5,
    tint = e.color
      ? toLinear(e.color)
      : brick
        ? BRICK[Math.floor(a[2] * BRICK.length)]!
        : wall === WALL.sheetMetal
          ? (
              [
                [0.62, 0.64, 0.64],
                [0.4, 0.44, 0.47],
                [0.66, 0.63, 0.55],
                [0.22, 0.3, 0.38],
              ] as P3[]
            )[Math.floor(a[2] * 4)]!
          : wall === WALL.stone
            ? ([0.4, 0.34, 0.25] as P3)
            : PLASTER[
                a[2] < whites ? Math.floor((a[2] / whites) * 4) : 4 + Math.floor(((a[2] - whites) / (1 - whites)) * (PLASTER.length - 4))
              ]!;
  return {
    high: (n) => lowPart + (n - 1) * (warehouse ? 3.4 : FLOOR) + (warehouse || agricultural ? 0.1 : 0.35),
    lowPart,
    wall,
    tint,
    groundFloorType: warehouse ? GROUND_FLOOR.warehouse : church ? GROUND_FLOOR.blind : shop ? GROUND_FLOOR.shop : GROUND_FLOOR.house,
    step: warehouse ? 5.5 : agricultural ? 3.6 : brick ? 2.9 + a[3] * 0.5 : 2.7 + a[3] * 0.9,
    glazedBalcony: brick || floors >= 4 ? a[4] : 0,
    roofing: warehouse || (!red && (floors >= 4 || a[5] < 0.7)) ? WALL.roofing : WALL.roofTile,
    slope: warehouse ? 0.16 : church ? 0.55 : !red && floors >= 4 ? 0.12 : agricultural ? 0.32 : 0.4,
    four: !warehouse && !agricultural && a[6] < (floors >= 3 ? 0.7 : 0.35),
    seed: Math.min(0.998, a[3] * (year < 1950 ? 1 : 0.71)),
  }; // from 0.72, old render
}
/** What is seen in its facade photo wins over what was made up. */
export function traces(e: Edificio, floors: number, area: number): Traces {
  const t = invent(e, floors, area),
    what = { r: WALL.plaster, l: WALL.brick, p: WALL.stone, c: WALL.sheetMetal }[e.wall ?? ''];
  if (what === undefined) return t;
  const q = e.traits ?? '',
    u = (e.house % 97) / 97,
    oldOne = q.includes('v') && what === WALL.plaster,
    warehouse = t.groundFloorType === GROUND_FLOOR.warehouse,
    homemade = !warehouse && t.groundFloorType !== GROUND_FLOOR.blind;
  // The seed also carries the joinery: up to 0.45 white, from 0.5 to 0.71 dark and from 0.72 flaking render. On brick, from 0.4 there are light bands.
  const seed = oldOne
    ? 0.73 + u * 0.25
    : what === WALL.brick
      ? q.includes('z')
        ? 0.42 + (q.includes('o') ? 0.1 : 0) + u * 0.06
        : u * 0.38
      : q.includes('o')
        ? 0.5 + u * 0.2
        : q.includes('w')
          ? u * 0.44
          : t.seed > 0.71
            ? u * 0.7
            : t.seed;
  const shop =
      homemade && e.usage !== 'agricultural' && e.usage !== 'garage'
        ? q.includes('t') || (e.usage === 'commerce' && !q)
        : t.groundFloorType === GROUND_FLOOR.shop,
    lowPart = shop ? 3.4 : t.groundFloorType === GROUND_FLOOR.shop ? FLOOR : t.lowPart,
    climbs = lowPart - t.lowPart;
  return {
    ...t,
    wall: what,
    seed,
    lowPart,
    high: (n) => t.high(n) + climbs,
    groundFloorType: shop ? GROUND_FLOOR.shop : t.groundFloorType === GROUND_FLOOR.shop ? GROUND_FLOOR.house : t.groundFloorType,
    glazedBalcony: q.includes('g') || q.includes('k') ? 0.9 : q.includes('b') ? 0.4 : 0,
    groundTint: e.lowPart ? toLinear(e.lowPart) : undefined,
  };
}
function roofTint(e: Edificio, roofing: number): P3 {
  const c = e.roof ? toLinear(e.roof) : null,
    base: P3 = roofing === WALL.roofTile ? [0.33, 0.125, 0.065] : [0.3, 0.3, 0.29];
  if (!c) return base;
  const l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2],
    k = roofing === WALL.roofTile ? 0.45 : 0.75,
    q = Math.min(1.25, Math.max(0.6, l / 0.33));
  // The photo gives each roof's tone, but washed out by sun and haze: the color is restored.
  return base.map((b, i) => Math.min(0.7, Math.max(0.02, b * (1 - k) * q + (l + (c[i]! - l) * 2.4) * 0.62 * k))) as P3;
}

/** `far`: meters from the route. Only close ones get eaves with thickness, bay windows and chimneys. */
export function house(
  m: Houses,
  datum: Edificio,
  floors: number,
  x0: number,
  z0: number,
  height: (x: number, z: number) => number,
  far: number,
): void {
  const start = m.points,
    q = Number(datum.q),
    Q = q > 0 ? Math.min(1.25, Math.max(0.8, q)) : 1;
  liftUp(m, datum, floors, x0, z0, height, far, Q);
  if (Q !== 1) m.stretch(start, datum.elevation, Q);
}
/** The minimum height of a ground floor: below that the door does not fit. */
const DOOR = 2.3,
  SHOP_MIN = 2.5;
function liftUp(
  m: Houses,
  datum: Edificio,
  floors: number,
  x0: number,
  z0: number,
  height: (x: number, z: number) => number,
  far: number,
  Q: number,
): void {
  const e = { ...datum, n: Math.min(60, Math.max(1, Math.round(datum.n) || 1)) };
  let p = e.footprint.map(([x, z]) => [x - x0, z - z0] as P2),
    sides = e.sides;
  if (p.length < 3 || sides.length !== p.length) return;
  let area = 0;
  p.forEach((a, k) => {
    const b = p[(k + 1) % p.length]!;
    area += (a[0] * b[1] - b[0] * a[1]) / 2;
  });
  if (Math.abs(area) < 4) return;
  if (area < 0) {
    p = p.reverse();
    const l = [...sides].reverse();
    sides = [...l.slice(1), l[0]!].join('');
    area = -area;
  } // going the other way round, wall i becomes the previous one
  const t = traces(e, floors, area),
    high = t.high(e.n),
    roof = e.elevation + high,
    lowPart = Math.min(e.elevation, ...p.map(([x, z]) => height(x, z))) - 1.2,
    near = far < 120,
    middle = far < 450;
  const flatPlanes = roofPlanes(p, sides, t.slope, t.four),
    f = (q: P2) => roofHeight(flatPlanes, q[0], q[1]),
    cover = (k: string) => (k === 'z' ? 10 : k >= '1' && k <= '9' ? Number(k) : 0),
    withStreet = sides.includes('c');
  const cuts = (a: P2, b: P2): number[] => {
    const s = [0, 1];
    for (let i = 0; i < flatPlanes.length; i++)
      for (let j = i + 1; j < flatPlanes.length; j++) {
        const g = flatPlanes[i]!.map((v, k) => v - flatPlanes[j]![k]!) as unknown as Flat,
          u = en(g, a[0], a[1]),
          v = en(g, b[0], b[1]);
        if (u * v < 0) s.push(u / (u - v));
      }
    return s.sort((x, y) => x - y);
  };
  const point = (a: P2, b: P2, u: number): P2 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const iDoor = withStreet ? -1 : sides.indexOf('l');
  /** From the drawn elevation to the one after stretching the house, and back. */
  const real = (y: number) => (y > e.elevation ? e.elevation + (y - e.elevation) * Q : y),
    drawing = (y: number) => (y > e.elevation ? e.elevation + (y - e.elevation) / Q : y);

  p.forEach((a, k) => {
    const b = p[(k + 1) % p.length]!,
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz),
      code = sides[k]!,
      floor = cover(code);
    if (l < 0.05 || floor > e.n || (code === 'm' && !middle)) return; // from far away the party wall is not seen
    const n: P3 = [dz / l, 0, -dx / l],
      ts = cuts(a, b),
      y0 = floor ? e.elevation + Math.min(t.high(floor), floor * FLOOR + 0.35) - 0.5 : lowPart,
      isOpen = code !== 'm' && l > 1.7 && floor < e.n;
    const bays = !isOpen || t.groundFloorType === GROUND_FLOOR.blind ? 0 : Math.max(1, Math.floor(l / t.step)),
      width = bays ? l / bays : 0;
    // Shops only face the street; at the back, windows.
    const kind = !bays
      ? GROUND_FLOOR.blind
      : t.groundFloorType === GROUND_FLOOR.shop
        ? code === 'c'
          ? GROUND_FLOOR.shop
          : GROUND_FLOOR.windows
        : t.groundFloorType === GROUND_FLOOR.house
          ? code === 'c' || k === iDoor
            ? GROUND_FLOOR.house
            : GROUND_FLOOR.windows
          : t.groundFloorType;
    // Each wall sits on the ground in front of it: a house on a slope or between two streets has no single elevation. If the offset exceeds half a floor, the door moves up or down a floor.
    const ground = (u: number) => height(a[0] + (dx / l) * u + n[0] * 0.6, a[1] + (dz / l) * u + n[2] * 0.6) + 0.02,
      minimum = kind === GROUND_FLOOR.shop ? SHOP_MIN : DOOR,
      rests = !!bays && middle && !floor;
    const street = !rests
      ? e.elevation
      : kind === GROUND_FLOOR.house
        ? ground(width / 2)
        : kind === GROUND_FLOOR.windows
          ? Math.max(ground(l * 0.2), ground(l / 2), ground(l * 0.8))
          : ground(l / 2);
    const climbs =
        !rests || kind === GROUND_FLOOR.warehouse
          ? 0
          : Math.min(e.n - 1, Math.max(-4, Math.ceil((drawing(street + minimum) - e.elevation - t.lowPart) / FLOOR - 1e-6))),
      cut = e.elevation + t.lowPart + climbs * FLOOR,
      base = rests ? Math.min(street, real(cut) - minimum) : e.elevation;
    const facadeData = [width, t.lowPart, high - 0.3 - climbs * FLOOR, kind + t.seed],
      below = [width, real(cut) - base, real(roof) - base - 0.3, kind + t.seed],
      deep = Math.min(y0, base - 0.6),
      goes = (y: number) => y - e.elevation - climbs * FLOOR;
    const siding = [
        [a[0], y0, a[1], 0, y0 - e.elevation],
        ...ts.map((u) => {
          const q = point(a, b, u),
            y = roof + f(q);
          return [q[0], y, q[1], l * u, y - e.elevation] as const;
        }),
        [b[0], y0, b[1], l, y0 - e.elevation],
      ] as const,
      raised = [
        [a[0], cut, a[1], 0, t.lowPart],
        ...ts.map((u) => {
          const q = point(a, b, u),
            y = roof + f(q);
          return [q[0], y, q[1], l * u, goes(y)] as const;
        }),
        [b[0], cut, b[1], l, t.lowPart],
      ] as const;
    // A business may face a side that is not a street on the map: with a sign, it gets a shop window too.
    const businesses =
      e.detailed && near
        ? (e.shopUnits ?? [])
            .map((q) => {
              const x = q.p[0] - x0 - a[0],
                z = q.p[1] - z0 - a[1];
              return { u: (x * dx + z * dz) / l, d: Math.abs(x * n[0] + z * n[2]), w: q.w, g: q.g, n: q.n };
            })
            .filter((q) => q.d < 0.6 && q.u > 0 && q.u < l)
        : [];
    const detail = !!e.detailed && near && (code === 'c' || (code === 'l' && businesses.length > 0)) && l > 1.7 && !floor,
      r = detail ? rng(e.house * 31 + k) : null;
    if (detail && t.groundFloorType === GROUND_FLOOR.shop && roof > cut + 0.5) {
      groundFloors(
        m,
        a,
        b,
        deep,
        cut,
        t.groundTint ?? t.tint,
        t.groundTint && t.wall === WALL.brick ? WALL.plaster : t.wall,
        distribute(l, businesses, r!, !!e.shopUnits?.some((q) => q.n)),
        height,
        real,
        drawing,
      );
      m.face(raised, n, t.tint, t.wall, facadeData);
    } else if (rests ? roof > cut : t.groundTint && middle && y0 < cut - 0.5 && roof > cut + 0.5) {
      // the ground floor, sometimes in another color, and the rest
      const two = t.groundTint && roof > cut + 0.5,
        h = rests ? deep : y0,
        v = rests ? below : facadeData,
        high1 = v[1]!;
      m.face(
        [
          [a[0], h, a[1], 0, h - base],
          [a[0], cut, a[1], 0, high1],
          [b[0], cut, b[1], l, high1],
          [b[0], h, b[1], l, h - base],
        ],
        n,
        two ? t.groundTint! : t.tint,
        two && t.wall === WALL.brick ? WALL.plaster : t.wall,
        v,
      );
      m.face(raised, n, t.tint, t.wall, facadeData);
    } else m.face(siding, n, t.tint, t.wall, facadeData);
    // In a house without a shop the shader draws the door in the first bay: the plate goes beside it.
    if (detail && code === 'c' && t.groundFloorType === GROUND_FLOOR.house && width > 1.7) {
      const q = businesses.find((v) => v.n);
      if (q) m.plate(new Siding(m, a, b), width / 2 + 0.78, base + 1.75, q.n!);
    }
    if (detail) hangers(m, a, b, cut, roof, e.n - climbs, FLOOR, width, r!, height);
    if (!near || !bays || code !== 'c' || t.glazedBalcony < 0.3 || e.n < 3 || l < 5) return;
    // Bay windows and balconies: one column in every two or three, from the first floor to the top one.
    m.fine = true;
    const every = 2 + (e.house % 2),
      out = 0.75,
      glazed = t.glazedBalcony > 0.5,
      w = Math.min(width * 0.86, 2.9),
      lightTone: P3 = [0.62, 0.6, 0.55];
    const bounds = (
      u0: number,
      u1: number,
      v0: number,
      v1: number,
      background: number,
      tint: P3,
      wall: number,
      facadeAttr: readonly number[],
    ) => {
      const q = (u: number, d: number): P2 => [a[0] + (dx / l) * u + n[0] * d, a[1] + (dz / l) * u + n[2] * d],
        A = q(u0, 0),
        B = q(u0, background),
        C = q(u1, background),
        D = q(u1, 0),
        side = (P: P2, Q: P2, normal2: P3, extent: number) =>
          m.face(
            [
              [P[0], v0, P[1], 0, v0 - e.elevation],
              [P[0], v1, P[1], 0, v1 - e.elevation],
              [Q[0], v1, Q[1], extent, v1 - e.elevation],
              [Q[0], v0, Q[1], extent, v0 - e.elevation],
            ],
            normal2,
            tint,
            wall,
            facadeAttr,
          ),
        T: P3 = [dx / l, 0, dz / l];
      side(B, C, n, u1 - u0);
      side(A, B, [-T[0], 0, -T[2]], background);
      side(C, D, T, background);
      m.face(
        [
          [A[0], v0, A[1], 0, 0],
          [B[0], v0, B[1], 0, 0],
          [C[0], v0, C[1], 0, 0],
          [D[0], v0, D[1], 0, 0],
        ],
        [0, -1, 0],
        lightTone,
        WALL.plain,
      );
      m.face(
        [
          [A[0], v1, A[1], 0, 0],
          [D[0], v1, D[1], 0, 0],
          [C[0], v1, C[1], 0, 0],
          [B[0], v1, B[1], 0, 0],
        ],
        [0, 1, 0],
        lightTone,
        WALL.plain,
      );
    };
    for (let i = e.house % every; i < bays; i += every) {
      const u = (i + 0.5) * width,
        start = Math.max(1, floor, 1 + climbs);
      if (start >= e.n) continue;
      if (glazed)
        bounds(
          u - w / 2,
          u + w / 2,
          e.elevation + t.lowPart + (start - 1) * FLOOR - 0.12,
          e.elevation + t.lowPart + (e.n - 1) * FLOOR - 0.1,
          out,
          t.tint,
          t.wall,
          [w, t.lowPart, high - 0.3, GROUND_FLOOR.glazedBalcony + t.seed],
        );
      else
        for (let g = start; g < e.n; g++) {
          const y = e.elevation + t.lowPart + (g - 1) * FLOOR;
          bounds(u - w / 2, u + w / 2, y - 0.1, y + 0.06, out + 0.2, lightTone, WALL.plain, [0, 0, 0, GROUND_FLOOR.blind]);
          if (detail && t.wall !== WALL.brick && e.house % 3)
            grille(m, a, b, u - w / 2 + 0.04, u + w / 2 - 0.04, y + 0.06, out + 0.16, e.house);
          else
            bounds(
              u - w / 2,
              u + w / 2,
              y + 0.06,
              y + 0.95,
              out + 0.16,
              t.wall === WALL.brick ? t.tint : lightTone,
              t.wall === WALL.brick ? WALL.brick : WALL.plain,
              [0, 0, 0, GROUND_FLOOR.blind],
            );
        }
    }
    m.fine = false;
  });

  // Roof: one face per plane, with the eaves sticking out.
  const flies = [...sides].map((c) => (!middle || c === 'm' || cover(c) >= e.n ? 0 : t.roofing === WALL.roofTile ? 0.5 : 0.25)),
    { p: edge, from } = fly(p, flies),
    tint = roofTint(e, t.roofing),
    thickness = 0.17;
  // A footprint with recesses is split into triangles first: clipping it whole left roof over the street.
  const convex = edge.every((a, i) => {
    const b = edge[(i + 1) % edge.length]!,
      d = edge[(i + 2) % edge.length]!;
    return (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) > -1e-6;
  });
  const portions: P2[][] = convex
    ? [edge]
    : (
        ShapeUtils.triangulateShape(
          edge.map(([x, z]) => new Vector2(x, z)),
          [],
        ) as [number, number, number][]
      ).map((k) => k.map((j) => edge[j]!));
  flatPlanes.forEach((q, i) =>
    portions.forEach((portion) => {
      let c: P2[] = portion;
      flatPlanes.forEach((o, j) => {
        if (j !== i && c.length > 2) c = trimTo(c, q.map((v, k) => v - o[k]!) as unknown as Flat);
      });
      if (c.length < 3) return;
      const l = Math.hypot(q[0], 1, q[1]),
        n: P3 = [-q[0] / l, 1 / l, -q[1] / l],
        h = Math.hypot(q[0], q[1]) || 1,
        descends: P2 = [-q[0] / h, -q[1] / h];
      const vs = c.map(
          ([x, z]) => [x, roof + en(q, x, z), z, x * -descends[1] + z * descends[0], (x * descends[0] + z * descends[1]) * l] as const,
        ),
        tris: number[] = [];
      for (let k = 1; k < c.length - 1; k++) {
        const A = c[0]!,
          B = c[k]!,
          E = c[k + 1]!,
          s = (B[0] - A[0]) * (E[1] - A[1]) - (E[0] - A[0]) * (B[1] - A[1]);
        if (Math.abs(s) > 1e-6) tris.push(...(s > 0 ? [0, k + 1, k] : [0, k, k + 1]));
      }
      m.triangles(vs, tris, n, tint, t.roofing);
    }),
  );
  if (!near) return;
  m.fine = true;
  const rim: P3 = t.roofing === WALL.roofTile ? (e.house % 3 ? [0.6, 0.58, 0.53] : [0.13, 0.07, 0.04]) : [0.45, 0.46, 0.46];
  edge.forEach((A, i) => {
    const k = from[i]!;
    if (k < 0 || !flies[k]) return;
    const B = edge[(i + 1) % edge.length]!,
      a = p[k]!,
      b = p[(k + 1) % p.length]!,
      l = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (l < 0.1) return;
    const ts = cuts(A, B),
      n: P3 = [(B[1] - A[1]) / l, 0, -(B[0] - A[0]) / l];
    for (let j = 0; j < ts.length - 1; j++) {
      const P = point(A, B, ts[j]!),
        Q = point(A, B, ts[j + 1]!),
        R = point(a, b, ts[j]!),
        S = point(a, b, ts[j + 1]!),
        yP = roof + f(P),
        yQ = roof + f(Q);
      m.face(
        [
          [P[0], yP - thickness, P[1], 0, 0],
          [P[0], yP, P[1], 0, thickness],
          [Q[0], yQ, Q[1], l, thickness],
          [Q[0], yQ - thickness, Q[1], l, 0],
        ],
        n,
        rim,
        WALL.plain,
      );
      m.face(
        [
          [P[0], yP - thickness, P[1], 0, 0],
          [Q[0], yQ - thickness, Q[1], 0, 0],
          [S[0], yQ - thickness, S[1], 0, 0],
          [R[0], yP - thickness, R[1], 0, 0],
        ],
        [0, -1, 0],
        rim,
        WALL.plain,
      );
    }
  });
  if (t.groundFloorType !== GROUND_FLOOR.warehouse && t.groundFloorType !== GROUND_FLOOR.blind && area > 45 && e.n > 1) {
    const c = p.reduce((s, v) => [s[0] + v[0] / p.length, s[1] + v[1] / p.length] as P2, [0, 0] as P2);
    let inside = false;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length]!;
      if (a[1] > c[1] !== b[1] > c[1] && c[0] < ((b[0] - a[0]) * (c[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    });
    if (inside) {
      const w = 0.32,
        y0 = roof + f(c) - 0.5,
        y1 = roof + f(c) + 0.95,
        E: P2[] = [
          [-w, -w],
          [w, -w],
          [w, w],
          [-w, w],
        ];
      E.forEach((q, i) => {
        const r = E[(i + 1) % 4]!,
          n: P3 = [(r[1] - q[1]) / (2 * w), 0, -(r[0] - q[0]) / (2 * w)];
        m.face(
          [
            [c[0] + q[0], y0, c[1] + q[1], 0, 0],
            [c[0] + q[0], y1, c[1] + q[1], 0, 1.4],
            [c[0] + r[0], y1, c[1] + r[1], 0.64, 1.4],
            [c[0] + r[0], y0, c[1] + r[1], 0.64, 0],
          ],
          n,
          BRICK[1]!,
          WALL.brick,
        );
      });
      m.face(
        [
          [c[0] - w, y1, c[1] - w, 0, 0],
          [c[0] - w, y1, c[1] + w, 0, 0],
          [c[0] + w, y1, c[1] + w, 0, 0],
          [c[0] + w, y1, c[1] - w, 0, 0],
        ],
        [0, 1, 0],
        [0.4, 0.38, 0.35],
        WALL.plain,
      );
    }
  }
  m.fine = false;
}
