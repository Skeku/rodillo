import { t as text } from '../i18n';
import type { Workout } from '../workout/workout';
import { wattsZone, type Settings } from '../workout/target';
import { climbProfile, type Climb } from '../workout/climbs';
import { drawIntervals } from './intervals';
import { pointAt, type Route, type Segment } from '../route/route';

export const WIDTH = 1000,
  HIGH = 100;
/** Blocks for the segments in strip units. Height gives the watts and color the zone. */
export function blocks(extent: number, segments: readonly Segment[], ftp: number): { x: number; w: number; h: number; zone: number }[] {
  const max = Math.max(1, ...segments.map((t) => t.watts)),
    gap = Math.min(2.5, (WIDTH / Math.max(1, segments.length)) * 0.15);
  return segments.map((t) => {
    const x = (t.start / extent) * WIDTH,
      f = (t.until / extent) * WIDTH;
    return { x, w: Math.max(0.5, f - x - gap), h: 16 + 62 * (t.watts / max), zone: wattsZone(t.watts, ftp) };
  });
}
/** Color for the slope, the same as the zones: green, yellow, orange, red and purple. The percentage is always written on top. */
export const slopeColor = (pct: number): number => (pct < 3 ? 3 : pct < 6 ? 4 : pct < 9 ? 5 : pct < 12 ? 6 : 7);
type Span = Pick<Climb, 'start' | 'until'>;
/** A single climb, full width: height gives the elevation gained, color and figure the slope of each block. */
function drawSlope(r: Route, s: Span): { html: string; says: string } {
  const b = climbProfile(r, s),
    lo = Math.min(...b.map((q) => Math.min(q.y0, q.y1))),
    high = Math.max(1, Math.max(...b.map((q) => Math.max(q.y0, q.y1))) - lo),
    k = (m: number) => ((m - s.start) / (s.until - s.start)) * WIDTH,
    y = (v: number) => (46 - ((v - lo) / high) * 44).toFixed(1);
  const shapes = b
    .map((q, i) => {
      const x0 = k(q.start).toFixed(1),
        x1 = (k(q.until) - (i === b.length - 1 ? 0 : 3)).toFixed(1);
      return `<polygon class="z${slopeColor(q.pct)}" points="${x0},${HIGH} ${x0},${y(q.y0)} ${x1},${y(q.y1)} ${x1},${HIGH}"/>`;
    })
    .join('');
  return {
    html: `<svg viewBox="0 0 ${WIDTH} ${HIGH}" preserveAspectRatio="none" aria-hidden="true">${shapes}<rect class="done" x="0" y="0" width="0" height="${HIGH}"/></svg>${b.map((q) => `<b style="left:${(k((q.start + q.until) / 2) / 10).toFixed(2)}%">${Math.round(q.pct) || 0}</b>`).join('')}`,
    says: text('widgets.climbBlocks', { list: b.map((q) => text('widgets.percent', { v: Math.round(q.pct) || 0 })).join(', ') }),
  };
}
/** Route profile and watt segments in a single widget, with the position. */
export function createStrap(root: HTMLElement, r: Route) {
  const N = 240,
    ys = Array.from({ length: N + 1 }, (_, i) => pointAt(r, (i / N) * r.extent).y),
    lo = Math.min(...ys),
    high = Math.max(30, Math.max(...ys) - lo);
  const line = ys.map((y, i) => `${((i / N) * WIDTH).toFixed(1)},${(HIGH - 6 - ((y - lo) / high) * 70).toFixed(1)}`).join(' ');
  root.innerHTML = `<svg viewBox="0 0 ${WIDTH} ${HIGH}" preserveAspectRatio="none" aria-hidden="true"><g class="segments"></g><rect class="done" x="0" y="0" width="0" height="${HIGH}"/><polyline class="profile" points="${line}" vector-effect="non-scaling-stroke"/></svg><div class="slope" role="img" hidden></div><div class="slope blocks" role="img" aria-label="${text('widgets.workoutBlocks')}" hidden></div><i class="here"></i><p class="keyName"><span class="asks">${text('widgets.targetWatts')}</span><span class="elevation">${text('widgets.elevation')}</span></p>`;
  const g = root.querySelector('.segments')!,
    done = root.querySelector('.done')!,
    here = root.querySelector<HTMLElement>('.here')!,
    asks = root.querySelector<HTMLElement>('.asks')!;
  let before = '';
  const climbs = root.querySelector<HTMLElement>('.slope')!;
  const bounds = root.querySelector<HTMLElement>('.blocks')!;
  let span: Span | null = null,
    duration = 0,
    drawing = '';
  return {
    segments(t: readonly Segment[], ftp: number): void {
      const s = blocks(r.extent, t, ftp)
        .map(
          (b) =>
            `<rect class="z${b.zone}" x="${b.x.toFixed(2)}" y="${(HIGH - b.h).toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}"/>`,
        )
        .join('');
      if (s !== before) g.innerHTML = before = s;
      asks.hidden = !t.length;
    },
    /** While a climb lasts, only that climb is shown. Null, the whole route. */
    slope(s: Span | null): void {
      if (s?.start === span?.start && s?.until === span?.until) return;
      span = s;
      root.classList.toggle('climbs', !!s || !!duration);
      climbs.hidden = !s;
      if (!s) return;
      const q = drawSlope(r, s);
      climbs.innerHTML = q.html;
      climbs.setAttribute('aria-label', q.says);
    },
    /** The workout blocks instead of the route. Null, the route. */
    workout(e: Workout | null, intensity: number, a: Settings): void {
      duration = e ? e.steps.reduce((s, p) => s + p.duration, 0) : 0;
      const s = e ? drawIntervals(e, intensity, a) : '';
      if (s !== drawing) bounds.innerHTML = drawing = s;
      bounds.hidden = !e;
      root.classList.toggle('climbs', !!e || !!span);
    },
    /** `t`: workout seconds, if that's what is shown. */
    place3(m: number, t = 0): void {
      if (duration) {
        const q = Math.min(1, t / duration);
        bounds.querySelector('.done')!.setAttribute('width', String(q * WIDTH));
        here.style.left = `${q * 100}%`;
        return;
      }
      if (span) {
        const q = Math.min(1, Math.max(0, (m - span.start) / (span.until - span.start)));
        climbs.querySelector('.done')!.setAttribute('width', String(q * WIDTH));
        here.style.left = `${q * 100}%`;
        return;
      }
      const k = Math.min(1, Math.max(0, m / r.extent));
      done.setAttribute('width', String(k * WIDTH));
      here.style.left = `${k * 100}%`;
    },
  };
}
