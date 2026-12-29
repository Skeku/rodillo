import { createStrap } from '../widgets/strip';
import { distance, clock, one } from '../widgets/texts';
import { t as tx } from '../i18n';
import type { Route, Segment } from '../route/route';

export type PauseData = {
  m: number;
  title: string;
  reason: string;
  target: string;
  locale: string;
  seconds: number;
  done: number;
  watts: number | null;
  heartRate: number | null;
  kj: number;
  resumeRide: boolean;
};
/** Pause: drag the large profile to choose another point. The scenery changes on release, not while dragging. */
export function createPause(root: HTMLElement, r: Route, al: { goTo(m: number): void; resumeRide(): void }) {
  root.innerHTML = `<h2></h2><p class="because"></p><p class="point"></p><div class="profile"><div class="strip" role="slider" tabindex="0" aria-label="${tx('screens.routePoint')}"></div></div>
    <div class="row"><button data-p="behind">${tx('screens.kmBack')}</button><button data-p="forward">${tx('screens.kmForward')}</button></div><dl></dl><div class="row actions"><button class="primary" data-p="resumeRide">${tx('screens.resumeRide')}</button></div>`;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!,
    zone = $('.strip'),
    strip = createStrap(zone, r),
    cap = r.extent - 50,
    clampRange = (m: number) => Math.min(cap, Math.max(0, m));
  let picked: number | null = null,
    d: PauseData | null = null;
  const point = (m: number) => {
    strip.place3(m);
    zone.setAttribute('aria-valuemin', '0');
    zone.setAttribute('aria-valuemax', String(Math.round(cap)));
    zone.setAttribute('aria-valuenow', String(Math.round(m)));
    zone.setAttribute('aria-valuetext', tx('screens.kilometer', { km: one(m / 1000) }));
  };
  const en = (e: PointerEvent) => {
    const q = zone.getBoundingClientRect();
    return clampRange(((e.clientX - q.left) / Math.max(1, q.width)) * r.extent);
  };
  const preview = (m: number) => {
    picked = m;
    point(m);
    $('.point').textContent = `Km ${one(m / 1000)}`;
  };
  zone.addEventListener('pointerdown', (e) => {
    zone.setPointerCapture?.(e.pointerId);
    preview(en(e));
  });
  zone.addEventListener('pointermove', (e) => {
    if (picked !== null) preview(en(e));
  });
  zone.addEventListener('pointerup', () => {
    const m = picked;
    picked = null;
    if (m !== null) al.goTo(m);
  });
  zone.addEventListener('pointercancel', () => {
    picked = null;
    if (d) rider.paint(d);
  });
  const move = (k: number) => al.goTo(clampRange((d?.m ?? 0) + k));
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') move(100);
    else if (e.key === 'ArrowLeft') move(-100);
  });
  $('[data-p=behind]').addEventListener('click', () => move(-1000));
  $('[data-p=forward]').addEventListener('click', () => move(1000));
  $('[data-p=resumeRide]').addEventListener('click', () => al.resumeRide());
  const rider = {
    actions: $('.actions'),
    segments(t: readonly Segment[], ftp: number) {
      strip.segments(t, ftp);
    },
    paint(x: PauseData): void {
      d = x;
      const t = (q: string, v: string) => {
        const o = $(q);
        if (o.textContent !== v) o.textContent = v;
      };
      t('h2', x.title);
      t('.because', x.reason);
      $<HTMLButtonElement>('[data-p=resumeRide]').disabled = !x.resumeRide;
      $<HTMLButtonElement>('[data-p=behind]').disabled = x.m <= 0;
      $<HTMLButtonElement>('[data-p=forward]').disabled = x.m >= cap;
      if (picked === null) {
        point(x.m);
        t('.point', [`Km ${one(x.m / 1000)}`, x.locale, x.target].filter(Boolean).join(', '));
      }
      const rows = [
          [tx('screens.time'), clock(x.seconds)],
          [tx('screens.distance'), distance(x.done)],
          [tx('screens.average'), x.watts === null ? '--' : `${Math.round(x.watts)} W`],
          [tx('screens.meanHeartRate'), x.heartRate === null ? '--' : `${Math.round(x.heartRate)} ${tx('screens.bpm')}`],
          [tx('screens.work'), `${Math.round(x.kj)} kJ`],
        ],
        html = rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join(''),
        l = $('dl');
      if (l.innerHTML !== html) l.innerHTML = html;
    },
  };
  return rider;
}
