import { openChunk } from '../route/container';
import { transferables, COVER_CELLS, buildChunk, GROUND, type SceneObjects, type ChunkParts } from './build';

export type ChunkReady = ChunkParts & {
  heights: Uint16Array;
  landCover: Uint8Array;
  objects: SceneObjects;
  /** 100 × 100: woodland, meadow, other */ mapView: Uint8Array;
  shadow: Uint8Array;
  color: ImageBitmap | null;
  yields: Transferable[];
};

/** Land cover smoothed to 5 m: R woodland, G meadow, B the rest, A paving next to houses. */
export function groundMap(c: Uint8Array): Uint8Array {
  const n = COVER_CELLS / 2,
    d = new Uint8Array(n * n * 4);
  for (let f = 0; f < n; f++)
    for (let k = 0; k < n; k++) {
      let woodland = 0,
        meadow = 0,
        other = 0,
        pavement = 0;
      for (const o of [0, 1, COVER_CELLS, COVER_CELLS + 1]) {
        const v = c[f * 2 * COVER_CELLS + k * 2 + o]!;
        if (v === GROUND.woodland) woodland++;
        else if (v === GROUND.meadow || v === GROUND.edge) meadow++;
        else if (v !== GROUND.scrub) {
          other++;
          if (v === GROUND.built) pavement++;
        }
      }
      // The roadway is covered by its asphalt; where that does not reach (a side street, the edge), the ground is like that beside it: sidewalk in the village, grass in the countryside.
      let valid = 4;
      for (const o of [0, 1, COVER_CELLS, COVER_CELLS + 1]) if (c[f * 2 * COVER_CELLS + k * 2 + o] === GROUND.roadway) valid--;
      if (!valid) {
        pavement = 0;
        for (let y = Math.max(0, f * 2 - 2); y < Math.min(COVER_CELLS, f * 2 + 4); y++)
          for (let x = Math.max(0, k * 2 - 2); x < Math.min(COVER_CELLS, k * 2 + 4); x++) {
            const v = c[y * COVER_CELLS + x]!;
            if (v === GROUND.roadway) continue;
            valid++;
            if (v === GROUND.built) pavement++;
          }
      }
      d.set([woodland * 63.75, meadow * 63.75, other * 63.75, valid ? (255 * pavement) / valid : 0], (f * n + k) * 4);
    }
  return d;
}
export async function prepare(keyName: string, data: ArrayBuffer, centerline: Float32Array): Promise<ChunkReady> {
  const p = await openChunk(data),
    objects = JSON.parse(new TextDecoder().decode(p['objects.json']!)) as SceneObjects,
    heights = new Uint16Array(p['heights.u16']!.buffer as ArrayBuffer),
    landCover = p['landCover.u8']!;
  const parts = buildChunk({ keyName, heights, landCover, canopy: p['canopy.u8'], forest: p['forest.u8'], objects, centerline }),
    mapView = groundMap(landCover),
    shadow = p['shadow.u8']!;
  let color: ImageBitmap | null = null;
  try {
    color = await createImageBitmap(new Blob([p['color.webp']! as Uint8Array<ArrayBuffer>], { type: 'image/webp' }), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
  } catch {
    /* without a photo the ground shows by its type */
  }
  return {
    ...parts,
    heights,
    landCover,
    objects,
    mapView,
    shadow,
    color,
    yields: [
      ...transferables(parts),
      heights.buffer as ArrayBuffer,
      landCover.buffer as ArrayBuffer,
      mapView.buffer as ArrayBuffer,
      shadow.buffer as ArrayBuffer,
      ...(color ? [color] : []),
    ],
  };
}
