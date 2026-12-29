import { expect, test } from 'vitest';
import { widthAt, lane, mountRoute, type Route } from '../src/route/route';
import { TWO_WAY, LENGTH, readLife, Traffic, type Vehicle } from '../src/world/traffic';
import { meta, real } from './madeUp';

/** 12 km straight, with whatever width is asked for at each meter. */
const straightLine = (width: (m: number) => number = () => 6): Route => {
  const e = new Float32Array(6001 * 5);
  for (let i = 0; i <= 6000; i++) e.set([500, 100, 14000 - i * 2, 0, width(i * 2)], i * 5);
  return mountRoute(meta({ extent: 12000 }), e, real());
};
const rng =
  (s = 7) =>
  () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
const rollOn = (r: Route, kmh: number, minutes: number, every: (v: readonly Vehicle[], m: number) => void, seed = 7, start = 500) => {
  const t = new Traffic(r, 'normal', rng(seed));
  let m = start;
  for (let i = 0; i < minutes * 60 * 20; i++) {
    m += (kmh / 3.6) * 0.05;
    if (m > r.extent - 10) break;
    every(t.move(m, kmh, 0.05), m);
  }
  return t;
};

test('goes through everything, and nothing comes on top of the bike', () => {
  const seenOnes = new Map<number, Vehicle>(),
    passing = new Set<number>();
  let near = Infinity;
  const r = straightLine();
  for (const s of [1, 2, 3])
    rollOn(
      r,
      27,
      22,
      (v, m) => {
        for (const q of v) {
          seenOnes.set(s * 1e6 + q.id, q);
          if (Math.abs(q.s - m) < 3.2) {
            if (q.dir > 0) passing.add(s * 1e6 + q.id);
            const gap = Math.abs(q.lat - lane(r, m)) - (q.kind === 'car' ? 0.9 : 0.4) - 0.35;
            near = Math.min(near, gap - (q.kind === 'car' ? 1.1 : 0.35));
          }
        }
      },
      s,
    );
  const v = [...seenOnes.values()];
  for (const t of ['car', 'motorbike', 'bike'] as const)
    for (const d of [1, -1] as const)
      expect(
        v.some((q) => q.kind === t && q.dir === d),
        `${t} ${d}`,
      ).toBe(true);
  expect(passing.size).toBeGreaterThan(15);
  expect(near).toBeGreaterThan(0);
});
test('nobody appears or disappears in plain sight', () => {
  const bikes = new Set<number>();
  let before = new Map<number, number>();
  rollOn(straightLine(), 25, 20, (v, m) => {
    const now = new Map(v.map((q) => [q.id, q.s - m]));
    for (const [k, d] of now) if (!before.has(k)) expect(d < -50 || d > 300).toBe(true);
    for (const [k, d] of before) if (!now.has(k)) expect(d < -50 || d > (bikes.has(k) ? 188 : 300), String(d)).toBe(true);
    for (const q of v) if (q.kind === 'bike' && q.dir > 0) bikes.add(q.id);
    before = now;
  });
});
test('two going at the same speed do not pass through each other', () => {
  rollOn(
    straightLine(),
    22,
    22,
    (v) => {
      for (const a of v)
        for (const b of v)
          if (a !== b && a.dir === b.dir && Math.abs(a.lat - b.lat) < 0.8) expect(Math.abs(a.s - b.s)).toBeGreaterThan(1.5);
    },
    11,
  );
});
test('a car overtaking does not collide with an oncoming one', () => {
  for (const s of [4, 5, 6])
    rollOn(
      straightLine(),
      27,
      22,
      (v) => {
        for (const a of v)
          for (const b of v)
            if (a.dir > 0 && b.dir < 0 && Math.abs(a.s - b.s) < 3 && a.kind !== 'bike' && b.kind !== 'bike')
              expect(Math.abs(a.lat - b.lat)).toBeGreaterThan(1.7);
      },
      s,
    );
});
test('on a one-way road nobody comes the other way or overtakes', () => {
  const r = straightLine((m) => (m > 3000 && m < 5000 ? 4.2 : 6));
  let n = 0;
  rollOn(
    r,
    27,
    22,
    (v, m) => {
      for (const q of v)
        if (widthAt(r, q.s) < TWO_WAY - 0.1) {
          n++;
          expect(q.dir).toBe(1);
          if (q.kind !== 'bike' && q.overtakes && q.s < m && m - q.s < 5) expect(widthAt(r, q.s)).toBeGreaterThan(5);
        }
    },
    3,
  );
  expect(n).toBeGreaterThan(0);
});
test('stopped on the shoulder or doing 60 downhill it also works, and with no life there is nobody', () => {
  for (const kmh of [0, 60]) {
    let max = 0;
    rollOn(straightLine(), kmh, 10, (v) => {
      max = Math.max(max, v.length);
      for (const q of v) expect(Number.isFinite(q.s + q.lat + q.v)).toBe(true);
    });
    expect(max).toBeGreaterThan(0);
    expect(max).toBeLessThanOrEqual(8);
  }
  const t = new Traffic(straightLine(), 'nothing');
  for (let i = 0; i < 3000; i++) t.move(1000, 25, 0.1);
  expect(t.vehicles).toHaveLength(0);
  expect(readLife({ getItem: () => 'x' })).toBe('normal');
});
test('an oncoming cyclist waves and gets a wave back', () => {
  let them = false,
    rider = false;
  const r = straightLine(),
    t = new Traffic(r, 'normal', rng(2));
  let m = 500;
  for (let i = 0; i < 20000 && m < 11900; i++) {
    m += 0.35;
    const v = t.move(m, 25, 0.05);
    them ||= v.some((q) => q.greets);
    rider ||= t.greeting;
  }
  expect(them).toBe(true);
  expect(rider).toBe(true);
});

test('with a solid line no car or motorbike overtakes, and nobody stays stuck behind forever', () => {
  const r = { ...straightLine(), solidLines: [[2000, 5000]] as [number, number][] };
  let inside = 0,
    outside = 0,
    tail = 0,
    worst = 0;
  for (const s of [1, 2, 3, 4]) {
    const sides = new Map<number, number>();
    rollOn(
      r,
      25,
      22,
      (v, m) => {
        let exists = false;
        for (const q of v) {
          if (q.dir < 0 || q.kind === 'bike') continue;
          const a = sides.get(q.id),
            b = q.s - m;
          if (a !== undefined && a < 0 && b >= 0) {
            if (m > 2010 && m < 4990) inside++;
            else outside++;
          }
          sides.set(q.id, b);
          if (b > -30 && b < 0) exists = true;
        }
        tail = exists ? tail + 0.05 : 0;
        worst = Math.max(worst, tail);
      },
      s,
    );
  }
  expect(inside).toBe(0);
  expect(outside).toBeGreaterThan(5);
  expect(worst).toBeLessThan(150);
});
test('at 100 km/h nobody is passed through, and whoever overtakes is out of sight in under a minute', () => {
  const r = straightLine();
  for (const s of [1, 2, 3, 4, 5]) {
    const t = new Traffic(r, 'normal', rng(s));
    let m = 500;
    for (let i = 0; i < 2400; i++) {
      m += (25 / 3.6) * 0.05;
      t.move(m, 25, 0.05);
    }
    for (let i = 0; i < 3000 && m < 11900; i++) {
      m += (100 / 3.6) * 0.05;
      for (const q of t.move(m, 100, 0.05))
        if (q.dir > 0)
          expect(
            Math.abs(q.s - m) > LENGTH[q.kind] / 2 + 0.9 || Math.abs(q.lat - lane(r, m)) > 1.2,
            `${q.kind} a ${(q.s - m).toFixed(1)} m, ${(q.lat - lane(r, m)).toFixed(1)} de lado`,
          ).toBe(true);
    }
  }
  const start = new Map<number, number>();
  let t = 0,
    worst = 0;
  rollOn(
    r,
    25,
    22,
    (v, m) => {
      t += 0.05;
      for (const q of v)
        if (q.dir > 0 && q.s > m) {
          start.set(q.id, start.get(q.id) ?? t);
          worst = Math.max(worst, t - start.get(q.id)!);
        }
    },
    9,
  );
  expect(worst).toBeGreaterThan(5);
  expect(worst).toBeLessThan(60);
});

/** The way the rider rides: at 20, a 30 s stop with traffic passing, and a surge up to 45. */
const inJerks = (r: Route, seed: number, every: (v: readonly Vehicle[], m: number, dt: number, t: Traffic) => void) => {
  const t = new Traffic(r, 'normal', rng(seed)),
    dt = 1 / 30;
  let m = 500,
    v = 0;
  for (let i = 0; m < r.extent - 500 && i < (60 * 16) / dt; i++) {
    const s = (i * dt) % 160,
      meta = (s < 60 ? 20 : s < 90 ? 0 : 45) / 3.6;
    v += Math.max(-3 * dt, Math.min(1.2 * dt, meta - v));
    m += v * dt;
    every(t.move(m, v * 3.6, dt), m, dt, t);
  }
};
test('nobody moves further than their speed allows', () => {
  let worst = 0,
    what = '';
  for (const s of [1, 2, 3, 4, 5, 6]) {
    let before = new Map<number, number>();
    inJerks(straightLine(), s, (v, m, dt) => {
      for (const q of v) {
        const a = before.get(q.id);
        if (a === undefined) continue;
        const extra = Math.abs(q.s - a) - q.v * dt;
        if (extra > worst) {
          worst = extra;
          what = `${q.kind} a ${(q.s - m).toFixed(1)} m`;
        }
      }
      before = new Map(v.map((q) => [q.id, q.s]));
    });
  }
  expect(worst, what).toBeLessThan(0.05);
});
test('vehicles do not merge into each other even if you stop and accelerate', () => {
  const badSamples = new Set<string>();
  for (let s = 1; s <= 12; s++)
    inJerks(
      {
        ...straightLine(),
        solidLines: [
          [1500, 3000],
          [4500, 7000],
        ],
      },
      s,
      (v, m) => {
        for (const a of v)
          for (const b of v)
            if (
              a.id < b.id &&
              a.dir === b.dir &&
              Math.abs(a.lat - b.lat) < 1.2 &&
              Math.abs(a.s - b.s) < (LENGTH[a.kind] + LENGTH[b.kind]) / 2
            )
              badSamples.add(`${s}: ${a.kind} ${a.id} y ${b.kind} ${b.id}, a ${Math.round(a.s - m)} m`);
      },
    );
  expect([...badSamples]).toEqual([]);
});
test('whoever dropped back returns to their pace when overtaking you', () => {
  const r = { ...straightLine(), solidLines: [[0, 2500]] as [number, number][] },
    slowFrames: string[] = [];
  for (let s = 1; s <= 8; s++) {
    const start = new Map<number, number>();
    inJerks(r, s, (v, m, dt) => {
      for (const q of v)
        if (q.kind === 'car' && q.dir > 0 && q.s - m > 60) {
          const t = v.some((o) => o !== q && o.dir > 0 && o.s > q.s && o.s - q.s < 60) ? 0 : (start.get(q.id) ?? 0) + dt;
          start.set(q.id, t);
          if (t > 8 && q.v < 8) slowFrames.push(`${s}: ${q.id} a ${q.v.toFixed(1)} m/s`);
        }
    });
  }
  expect([...new Set(slowFrames)].slice(0, 5)).toEqual([]);
});
test('whoever is already on top of you finishes overtaking; whoever can still brake waits', () => {
  const tryOut = (gap: number) => {
    const r = straightLine(),
      t = new Traffic(r, 'normal', rng(1));
    for (let i = 0; i < 5; i++) t.move(3000, 25, 0.05);
    const base = { kind: 'car' as const, vlat: 0, greets: false, cuts: false, waiting: 0 },
      q: Vehicle = {
        ...base,
        id: 901,
        dir: 1,
        s: 3000 - gap,
        v: 15.3,
        wants: 15.3,
        taste: 15.3,
        lat: lane(r, 3000) - 2.7,
        overtakes: true,
      };
    t.vehicles = [q, { ...base, id: 902, dir: -1, s: 3090, v: 15, wants: 15, taste: 15, lat: -1.5, overtakes: false }];
    t.move(3000, 25, 0.05);
    return q.overtakes;
  };
  expect(tryOut(10)).toBe(true);
  expect(tryOut(40)).toBe(false);
});
