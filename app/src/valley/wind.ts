import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, type Object3D } from 'three';

const N = 34,
  LENGTH = 9,
  START = 34,
  EVERYTHING = 52;
export const force = (kmh: number): number => {
  const t = Math.min(1, Math.max(0, (kmh - START) / (EVERYTHING - START)));
  return t * t * (3 - 2 * t);
};
/** Air streaks at the sides of the cyclist. Only at good speed, and never in front of the face. */
export function createWind(where: Object3D) {
  const pos = new Float32Array(N * 6),
    col = new Float32Array(N * 6),
    g = new BufferGeometry(),
    m = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }),
    l = new LineSegments(g, m);
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  l.frustumCulled = false;
  l.visible = false;
  l.renderOrder = 25;
  l.name = 'wind';
  where.add(l);
  const thread = Array.from({ length: N }, () => ({ x: 0, y: 0, z: Math.random() * LENGTH, k: 1 })),
    toss = (h: (typeof thread)[number]) => {
      const side = Math.random() < 0.5 ? -1 : 1;
      h.x = side * (0.42 + Math.random() ** 1.6 * 2.6);
      h.y = 0.25 + Math.random() * 2.1;
      h.k = 0.7 + Math.random() * 0.6;
    };
  thread.forEach(toss);
  return {
    move(kmh: number, dt: number): void {
      const f = force(kmh);
      m.opacity = 0.34 * f;
      l.visible = f > 0.01;
      if (!l.visible) return;
      const v = kmh / 3.6,
        extent = 0.25 + v * 0.075;
      thread.forEach((h, i) => {
        h.z += v * 1.15 * h.k * dt;
        if (h.z > LENGTH) {
          h.z %= LENGTH;
          toss(h);
        }
        const z = h.z - 5.2,
          edge = Math.min(1, h.z / 1.5, (LENGTH - h.z) / 1.5);
        pos.set([h.x, h.y, z, h.x, h.y, z + extent], i * 6);
        col.set([edge, edge, edge, 0, 0, 0], i * 6);
      });
      g.getAttribute('position').needsUpdate = g.getAttribute('color').needsUpdate = true;
    },
    closeUp(): void {
      g.dispose();
      m.dispose();
    },
  };
}
