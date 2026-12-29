import type { Route } from '../route/route';
import type { Settings } from './target';

const KEY = 'settings',
  RANGE_OF: Record<keyof Settings, [number, number]> = {
    weight: [35, 150],
    bike: [5, 25],
    minimum: [40, 200],
    adjustment: [-15, 15],
    ftp: [80, 500],
    maxHeartRate: [120, 230],
  };
export const clampRange = (k: keyof Settings, v: number) => Math.min(RANGE_OF[k][1], Math.max(RANGE_OF[k][0], Math.round(v)));
/** Saved values win. Anything missing comes from the Edge ride and, failing that, from a typical value. `ownItems`: the rider has confirmed them at least once. */
export function readSettings(
  r: Pick<Route, 'ride'> | null,
  bounds: Pick<Storage, 'getItem'> = localStorage,
): Settings & { ownItems: boolean } {
  let g: Partial<Settings> = {};
  try {
    g = JSON.parse(bounds.getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    /* corrupt: ask again */
  }
  const s = r?.ride,
    base: Settings = {
      weight: s?.weight ?? 75,
      bike: 9,
      minimum: 90,
      adjustment: 0,
      ftp: s?.ftp ?? 200,
      maxHeartRate: s?.maxHeartRate ?? 185,
    };
  const out = { ...base };
  for (const k of Object.keys(base) as (keyof Settings)[]) out[k] = clampRange(k, Number.isFinite(g[k]) ? g[k]! : base[k]);
  return { ...out, ownItems: Number.isFinite(g.weight) };
}
export function saveSettings(a: Partial<Settings>, bounds: Pick<Storage, 'getItem' | 'setItem'> = localStorage): void {
  let g = {};
  try {
    g = JSON.parse(bounds.getItem(KEY) ?? '{}');
  } catch {
    /* get overwritten */
  }
  bounds.setItem(KEY, JSON.stringify({ ...g, ...a }));
}
