import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three';
import { GROUND } from '../world/build';
import type { World } from '../world/world';
import { widthAt, pointAt, type Reference, type Route } from '../route/route';
import { inValley } from './light';

const VIEW_SPAN = 420,
  BACK = 40;
/** Font size at which the text fits in the road sign, with its margin. */
export function font(text: string, width: number, largest: number, measure: (t: string, px: number) => number): number {
  let px = largest;
  while (px > 14 && measure(text, px) > width) px -= 2;
  return px;
}
/** Meters to the right of the centerline: off the roadway and the sidewalk. */
export const lateral = (r: Route, m: number) => widthAt(r, m) / 2 + 2.3;

function plate(r: Reference): CanvasTexture {
  const c = document.createElement('canvas'),
    f = c.getContext('2d')!,
    village = r.kind === 'village';
  c.width = village ? 512 : 128;
  c.height = 160;
  const source = (px: number) => `600 ${px}px "Helvetica Neue", Arial, sans-serif`;
  f.fillStyle = village ? '#f3f3ee' : '#f0c93a';
  f.fillRect(0, 0, c.width, c.height);
  f.strokeStyle = '#1a1c1d';
  f.lineWidth = village ? 9 : 5;
  f.strokeRect(9, 9, c.width - 18, c.height - 18);
  const px = font(r.name, c.width - 60, 84, (t, q) => {
    f.font = source(q);
    return f.measureText(t).width;
  });
  f.font = source(px);
  f.fillStyle = '#15181a';
  f.textAlign = 'center';
  f.textBaseline = 'middle';
  f.fillText(r.name, c.width / 2, c.height / 2 + 4);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** Village signs and milestones, only the nearby ones. They face whoever is arriving. */
export function createRoadSigns(route: Route, world: World) {
  const group = new Group();
  group.name = 'roadSigns';
  const placedItems = new Map<Reference, Group>(),
    post = new CylinderGeometry(0.035, 0.035, 1, 8),
    table = new BoxGeometry(1, 1, 0.03);
  const grey = inValley(new MeshLambertMaterial({ color: 0x8c9294 }), world.shared, { keyName: 'post' });
  const put = (r: Reference) => {
    let q = lateral(route, r.m),
      p = pointAt(route, r.m, q);
    for (let k = 0; k < 5 && world.ground(p.x, p.z) === GROUND.roadway; k++) p = pointAt(route, r.m, (q += 2)); // if there's another street there, on the other side
    const ground = world.height(p.x, p.z);
    if (!Number.isFinite(ground)) return; // its chunk hasn't arrived yet
    const g = new Group(),
      village = r.kind === 'village',
      w = village ? 1.6 : 0.4,
      h = 0.5,
      high = village ? 1.95 : 0.75,
      face = inValley(new MeshLambertMaterial({ map: plate(r) }), world.shared, { keyName: 'plate' });
    const t = new Mesh(table, [grey, grey, grey, grey, face, grey]);
    t.scale.set(w, h, 1);
    t.position.set(0, high, 0.05);
    t.castShadow = true;
    g.add(t);
    for (const x of village ? [-0.55, 0.55] : [0]) {
      const o = new Mesh(post, grey);
      o.scale.y = high + 0.45;
      o.position.set(x, (high + 0.45) / 2 - 0.4, 0);
      o.castShadow = true;
      g.add(o);
    }
    g.position.set(p.x, ground, p.z);
    g.rotation.y = -p.heading;
    group.add(g);
    placedItems.set(r, g);
  };
  const remove = (r: Reference) => {
    const g = placedItems.get(r)!;
    group.remove(g);
    const m = (g.children[0] as Mesh).material as MeshLambertMaterial[];
    m[4]!.map!.dispose();
    m[4]!.dispose();
    placedItems.delete(r);
  };
  return {
    group,
    refresh(m: number): void {
      for (const r of route.references) {
        const near = r.m > m - BACK && r.m < m + VIEW_SPAN;
        if (near && !placedItems.has(r)) put(r);
        else if (!near && placedItems.has(r)) remove(r);
      }
    },
    closeUp(): void {
      for (const r of [...placedItems.keys()]) remove(r);
      post.dispose();
      table.dispose();
      grey.dispose();
    },
  };
}
