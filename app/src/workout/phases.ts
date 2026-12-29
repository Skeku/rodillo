import { CAP } from './target';

export type Phase = 'warm' | 'route' | 'calm';
export type Extras = { warm: boolean; calm: boolean };
export const DURATION = 300,
  GENTLE = 90;
/** Watts of a phase at `t` seconds: from 90 to the target at the current point, or from the last target down to 90. */
export function phaseWatts(phase: 'warm' | 'calm', t: number, meta: number): number {
  const k = Math.min(1, Math.max(0, t / DURATION)),
    from = phase === 'warm' ? Math.min(GENTLE, meta) : meta,
    a = phase === 'warm' ? meta : Math.min(GENTLE, meta);
  return Math.min(CAP.watts, Math.round(from + (a - from) * k));
}
