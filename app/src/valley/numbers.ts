import { CanvasTexture, DataTexture, MeshLambertMaterial, SRGBColorSpace, type Texture } from 'three';
import { COLUMNS, ROWS_N } from '../world/groundFloors';
import { inValley, type Commons } from './light';

/** The doorway number plates, from 1 to 255, in a single texture: each chunk is one draw call however many it has. */
export function createNumbers(c: Commons): MeshLambertMaterial {
  let t: Texture;
  const l = typeof document === 'undefined' ? null : document.createElement('canvas'),
    f = l?.getContext('2d');
  if (l && f) {
    const W = 64,
      H = 48;
    l.width = W * COLUMNS;
    l.height = H * ROWS_N;
    f.fillStyle = '#f2f1ea';
    f.fillRect(0, 0, l.width, l.height);
    f.textAlign = 'center';
    f.textBaseline = 'middle';
    for (let n = 1; n < COLUMNS * ROWS_N; n++) {
      const x = (n % COLUMNS) * W,
        y = Math.floor(n / COLUMNS) * H;
      f.strokeStyle = '#1d3f7d';
      f.lineWidth = 3;
      f.strokeRect(x + 5, y + 5, W - 10, H - 10);
      f.fillStyle = '#1d3f7d';
      f.font = `700 ${n > 99 ? 25 : 31}px "Helvetica Neue", Arial, sans-serif`;
      f.fillText(String(n), x + W / 2, y + H / 2 + 2);
    }
    t = new CanvasTexture(l);
    t.anisotropy = 4;
  } else {
    t = new DataTexture(new Uint8Array([240, 240, 232, 255]), 1, 1);
    t.needsUpdate = true;
  }
  t.colorSpace = SRGBColorSpace;
  return inValley(new MeshLambertMaterial({ map: t }), c, { keyName: 'sign' });
}
