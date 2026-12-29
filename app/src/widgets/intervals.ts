import { t as text, tn } from '../i18n';
import { short, stepAt, stepWatts, type Workout, type Step } from '../workout/workout';
import { wattsZone, type Settings } from '../workout/target';
import { clock } from './texts';

type Measurements = Pick<Settings, 'ftp' | 'minimum' | 'adjustment'>;
const WIDTH = 1000,
  HIGH = 100;
/** Blocks across time: height shows watts and color shows zone. Those with no target are low and grey. */
export function drawIntervals(e: Pick<Workout, 'steps'>, intensity: number, a: Measurements): string {
  const extent = e.steps.reduce((s, p) => s + p.duration, 0) || 1,
    v = e.steps.map((p) => [stepWatts(p, 0, intensity, a), stepWatts(p, 1, intensity, a)] as const),
    max = Math.max(a.ftp, ...v.flatMap((q) => [q[0] ?? 0, q[1] ?? 0])),
    gap = Math.min(3, (WIDTH / Math.max(1, e.steps.length)) * 0.15),
    y = (w: number) => (HIGH - 10 - 84 * (w / max)).toFixed(1);
  let t = 0;
  const shapes = e.steps
    .map((p, i) => {
      const x0 = (t / extent) * WIDTH,
        x1 = Math.max(x0 + 0.5, ((t += p.duration) / extent) * WIDTH - (i === e.steps.length - 1 ? 0 : gap)),
        [w0, w1] = v[i]!;
      return w0 === null || w1 === null
        ? `<rect class="free" x="${x0.toFixed(1)}" y="${HIGH - 24}" width="${(x1 - x0).toFixed(1)}" height="24"/>`
        : `<polygon class="z${wattsZone((w0 + w1) / 2, a.ftp)}" points="${x0.toFixed(1)},${HIGH} ${x0.toFixed(1)},${y(w0)} ${x1.toFixed(1)},${y(w1)} ${x1.toFixed(1)},${HIGH}"/>`;
    })
    .join('');
  return `<svg class="intervals" viewBox="0 0 ${WIDTH} ${HIGH}" preserveAspectRatio="none" aria-hidden="true">${shapes}<rect class="done" x="0" y="0" width="0" height="${HIGH}"/></svg>`;
}
/** “210 W”, “95 to 160 W” or “no target”. */
export function stepText(p: Step, intensity: number, a: Measurements): string {
  const x = stepWatts(p, 0, intensity, a),
    y = stepWatts(p, 1, intensity, a);
  return x === null || y === null ? text('widgets.noTarget') : x === y ? `${x} W` : text('widgets.wattsRange', { from: x, to: y });
}
type Where = NonNullable<ReturnType<typeof stepAt>>;
/** What is left of the block and what comes next. */
export const stepRemaining = (
  q: Where,
  remaining: number,
  intensity: number,
  a: Measurements,
): { remains: string; then_: string; watts: number | null } => ({
  remains: clock(Math.max(1, Math.ceil(remaining - 0.05))),
  then_: q.next ? text('widgets.then', { next: stepText(q.next, intensity, a) }) : text('widgets.thenDone'),
  watts: q.next ? stepWatts(q.next, 0, intensity, a) : null,
});
/** Warns once per block, 10 seconds before the end or, if it is short, in its last third. */
export class StepNotice {
  private die = -1;
  watch(q: Where | null, intensity: number, a: Measurements): { text: string; isNew: boolean } | null {
    if (!q) return null;
    if (q.i < this.die) this.die = -1;
    if (q.remaining > Math.min(10, q.step.duration / 3)) return null;
    const isNew = this.die !== q.i;
    this.die = q.i;
    const next = q.next ? stepText(q.next, intensity, a) : text('widgets.workoutEnd');
    return { text: text('widgets.soon', { seconds: Math.max(1, Math.round(q.remaining)), next }), isNew };
  }
}
/** “59 min, 7 blocks, up to 250 W”. */
export function workoutSummary(e: Workout, intensity: number, a: Measurements): string {
  const s = Math.round(e.steps.reduce((q, p) => q + p.duration, 0)),
    w = e.steps.flatMap((p) => {
      const x = stepWatts(p, 0, intensity, a),
        y = stepWatts(p, 1, intensity, a);
      return x === null || y === null ? [] : [x, y];
    }),
    n = e.steps.length;
  return [
    s >= 3600
      ? `${Math.floor(s / 3600)} h${Math.round((s % 3600) / 60) ? ` ${Math.round((s % 3600) / 60)} min` : ''}`
      : s >= 600
        ? `${Math.round(s / 60)} min`
        : short(s),
    tn('widgets.blocks', n),
    ...(w.length ? [text('widgets.upTo', { watts: Math.max(...w) })] : []),
  ].join(', ');
}
