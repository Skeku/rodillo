import { expect, test } from 'vitest';
import { COVER_CELLS, GROUND } from '../src/world/build';
import { groundMap } from '../src/world/prepare';

const pavement = (m: Uint8Array, x: number, y: number) => m[((y >> 1) * (COVER_CELLS / 2) + (x >> 1)) * 4 + 3]!;
test('beside the roadway the ground matches its surroundings: sidewalk in a village, grass in the country', () => {
  const c = new Uint8Array(COVER_CELLS * COVER_CELLS).fill(GROUND.edge);
  for (let y = 0; y < COVER_CELLS; y++)
    for (let x = 0; x < COVER_CELLS; x++) {
      if (y < 100) c[y * COVER_CELLS + x] = GROUND.built;
      if (x >= 99 && x < 102) c[y * COVER_CELLS + x] = GROUND.roadway;
    }
  const m = groundMap(c);
  for (const x of [96, 98, 100, 102]) {
    expect(pavement(m, x, 40)).toBe(255);
    expect(pavement(m, x, 160)).toBe(0);
  }
});
