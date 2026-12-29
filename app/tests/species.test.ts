import { expect, test } from 'vitest';
import { HIGH, SPECIES, species, GROUND, type Mix } from '../src/world/build';

const count = (mix: Mix | null, high = 12, ground: number = GROUND.woodland, riparian = false): number[] => {
  const n = HIGH.map(() => 0);
  let s = 7;
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) n[species(r() * 20000, r() * 20000, high, ground, riparian, mix, r(), r())]!++;
  return n.map((v) => v / 20000);
};
test('each forest respects the proportions in the forest map', () => {
  const n = count([
    [SPECIES.chestnut, 7],
    [SPECIES.birch, 3],
  ]);
  expect(n[SPECIES.chestnut]).toBeCloseTo(0.7, 1);
  expect(n[SPECIES.birch]).toBeCloseTo(0.3, 1);
  expect(n[SPECIES.chestnut]! + n[SPECIES.birch]!).toBeCloseTo(1, 5);
});
test('without a map no planted species appear: no eucalyptus and no pines', () => {
  for (const n of [count(null), count(null, 25), count(null, 12, GROUND.meadow)]) {
    expect(n[SPECIES.eucalyptus]).toBe(0);
    expect(n[SPECIES.pine]).toBe(0);
  }
});
test('gorse does not grow on lawns or in the city, and plane trees only grow there', () => {
  expect(count(null, 1.5, GROUND.edge)[SPECIES.gorse]).toBe(0);
  expect(count(null, 1.5, GROUND.built)[SPECIES.gorse]).toBe(0);
  expect(count(null, 1.5, GROUND.scrub)[SPECIES.gorse]).toBeGreaterThan(0.4);
  expect(count(null, 12, GROUND.built)[SPECIES.planeTree]).toBeGreaterThan(0.5);
  expect(count(null)[SPECIES.planeTree]).toBe(0);
});
test('a stand is a single species: neighbours match more than by chance', () => {
  const m: Mix = [
    [SPECIES.chestnut, 5],
    [SPECIES.oak, 5],
  ];
  let s = 3,
    same = 0;
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) {
    const x = r() * 9000,
      z = r() * 9000;
    if (species(x, z, 12, GROUND.woodland, false, m, r(), r()) === species(x + 5, z, 12, GROUND.woodland, false, m, r(), r())) same++;
  }
  expect(same / 4000).toBeGreaterThan(0.62);
});
