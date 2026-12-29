import { t } from '../i18n';

/** Where you look from: behind, the rider's eyes or a drone. Only math here; `scene.ts` uses it. */
export type View = 'after' | 'firstOne' | 'drone';
/** Meters above the bike. */
export const HEIGHTS = [15, 35, 60, 110] as const;
/** From this height upwards the bike can't be made out: it carries a mark on top. */
export const WITH_MARK = 25;
const LOW = 2.25,
  /** [height, meters behind] */ BACK = [
    [LOW, 5.6],
    [15, 24],
    [35, 45],
    [60, 70],
    [110, 95],
  ] as const,
  CAP = 30;
export type Locale = { x: number; y: number; z: number };
type Box = Pick<Storage, 'getItem' | 'setItem'>;

export const next = (v: View): View => (({ after: 'firstOne', firstOne: 'drone', drone: 'after' }) as const)[v];
export const otherHeight = (h: number): number => HEIGHTS[(HEIGHTS.indexOf(h as 15) + 1) % HEIGHTS.length]!;
/** What the view button says for each view, in the language of the moment. */
export const SIGN: Record<View, string> = {
  get after() {
    return t('valley.viewBehind');
  },
  get firstOne() {
    return t('valley.viewFirstPerson');
  },
  get drone() {
    return t('valley.viewDrone');
  },
};
/** The last choice. Before, only whether it was first person was saved. */
export function readView(bounds: Pick<Storage, 'getItem'> = localStorage): { view: View; height: number } {
  const v = bounds.getItem('valley.view') as View | null,
    h = Number(bounds.getItem('valley.height'));
  return {
    view: v && v in SIGN ? v : bounds.getItem('valley.firstOne') === 'true' ? 'firstOne' : 'after',
    height: (HEIGHTS as readonly number[]).includes(h) ? h : HEIGHTS[0],
  };
}
export function saveView(v: { view: View; height: number }, bounds: Box = localStorage): void {
  bounds.setItem('valley.view', v.view);
  bounds.setItem('valley.height', String(v.height));
}

export function behind(h: number): number {
  for (let i = 1; i < BACK.length; i++) {
    const [a, x] = BACK[i - 1]!,
      [b, y] = BACK[i]!;
    if (h <= b) return x + (y - x) * Math.max(0, (h - a) / (b - a));
  }
  return BACK[BACK.length - 1]![1];
}
/** Meters the look-at point is lowered so the camera doesn't tilt with the climb: if it follows it, the road always looks the same and it isn't noticeable.
 *  `climbs`: how much the roadway rises over `extent`. Capped: on a steep descent the bike would go behind the figures and, in first person, the handlebars off screen. */
export function levelOut(climbs: number, extent: number, firstOne = false): number {
  const cap = (firstOne ? 0.05 : 0.09) * extent;
  return cap * Math.tanh(climbs / cap);
}
/** Side of the shadow square: from higher up more ground is seen. */
export const shadowFrame = (h: number): number => (h <= 15 ? 42 : h <= 35 ? 70 : h <= 60 ? 95 : 130);

/** Camera that follows the bike from above, with a lag: on a tight bend it turns slowly and doesn't make you dizzy. */
export class Drone {
  /** Current height. At `LOW` it is where the usual camera is. */
  h = LOW;
  private heading: number | null = null;
  private extra = 0;
  private before: Locale | null = null;
  get outside(): boolean {
    return this.h < LOW + 0.3;
  }
  /** How much it prevails over the usual camera, from 0 to 1. */
  get weight(): number {
    const t = Math.min(1, Math.max(0, (this.h - LOW) / 8));
    return t * t * (3 - 2 * t);
  }
  /** `height` null: goes back down. `free`: minimum height the eye must have at that point to see the bike. `still`: without transition. */
  move(
    p: Locale & { heading: number },
    height: number | null,
    dt: number,
    free: (x: number, z: number) => number,
    still = false,
  ): { eye: Locale; looks: Locale } {
    const jump = !this.before || Math.hypot(p.x - this.before.x, p.z - this.before.z) > 60;
    this.before = { x: p.x, y: p.y, z: p.z };
    if (jump || this.heading === null) {
      this.heading = p.heading;
      this.extra = 0;
    }
    const d = Math.atan2(Math.sin(p.heading - this.heading), Math.cos(p.heading - this.heading));
    this.heading += d * (1 - Math.exp(-dt / 1.4));
    this.h += ((height ?? LOW) - this.h) * (still ? 1 : 1 - Math.exp(-dt / 0.45));
    const b = behind(this.h),
      sx = Math.sin(this.heading),
      cz = Math.cos(this.heading),
      x = p.x - sx * b,
      z = p.z + cz * b,
      missing = Math.min(CAP, Math.max(0, free(x, z) - p.y - this.h)) * this.weight;
    this.extra = jump ? missing : this.extra + (missing - this.extra) * (1 - Math.exp(-dt / (missing > this.extra ? 0.5 : 2.2))); // rises fast to clear, drops slowly
    const c = Math.max(9, b * 0.45);
    return { eye: { x, y: p.y + this.h + this.extra, z }, looks: { x: p.x + sx * c, y: p.y + 1.25 * (1 - this.weight), z: p.z - cz * c } };
  }
}
/** Height the eye at `o` needs for the line to the bike to pass above every obstruction. */
export function clearUp(bike: Locale, o: { x: number; z: number }, cover: (x: number, z: number) => number): number {
  let y = cover(o.x, o.z) + 3;
  const y0 = bike.y + 1.2;
  for (let t = 0.25; t < 1; t += 0.125) {
    const h = cover(bike.x + (o.x - bike.x) * t, bike.z + (o.z - bike.z) * t) + 0.8;
    if (h > y0) y = Math.max(y, y0 + (h - y0) / t);
  }
  return y;
}
