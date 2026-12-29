import { addUp, type Metric, type Period, type Segment } from '../workout/history';
import { sessions, type SavedSession } from '../workout/saved';
import { store } from '../metrics/store';
import type { Mount } from '../navigation';
import { locale, t as tx } from '../i18n';
import { icon } from '../widgets/icons';
import { withFocus, segmented } from '../widgets/list';
import { summit, tabs } from '../widgets/tabs';
import { whole, one } from '../widgets/texts';
import { paintDone } from './done';

/** Each metric, with its color: that of the chosen card, the chart and the glow. */
export const METRIC: Record<
  Metric,
  { readonly n: string; portions: (v: number) => [digit: string, unit: string][]; centerline: (v: number) => string; scale: number }
> = {
  timeValue: {
    get n() {
      return tx('screens.time');
    },
    portions: (v) => {
      const m = Math.round(v / 60);
      return m >= 60
        ? [
            [String(Math.floor(m / 60)), 'h'],
            [String(m % 60).padStart(2, '0'), 'min'],
          ]
        : [[String(m), 'min']];
    },
    centerline: (v) => `${one(v / 3600).replace(/[.,]0$/, '')} h`,
    scale: 3600,
  },
  distance: {
    get n() {
      return tx('screens.distance');
    },
    portions: (v) => [[one(v / 1000), 'km']],
    centerline: (v) => `${one(v / 1000).replace(/[.,]0$/, '')} km`,
    scale: 1000,
  },
  climb: {
    get n() {
      return tx('screens.ascent');
    },
    portions: (v) => [[whole(v), 'm']],
    centerline: (v) => `${whole(v)} m`,
    scale: 1,
  },
  energy: {
    get n() {
      return tx('screens.energy');
    },
    portions: (v) => [[whole(v), 'kJ']],
    centerline: (v) => `${whole(v)} kJ`,
    scale: 1,
  },
};
export const digit = (k: Metric, v: number) =>
  METRIC[k]
    .portions(v)
    .map(([c, u]) => `<b>${c}</b><i>${u}</i>`)
    .join(' ');
/** Round upper limit for the axis, with a half that is also round. */
export function cap(v: number, unit = 1): number {
  const q = v / unit;
  if (!(q > 0)) return unit;
  const e = 10 ** Math.floor(Math.log10(q));
  return ([1, 2, 3, 4, 6, 8, 10].find((k) => k * e >= q - 1e-9) ?? 10) * e * unit;
}
const W = 1000,
  A = 120,
  B = 120;
/** As it goes inside a sentence: Spanish writes the months in lowercase. */
const name = (t: Segment, p: Period) => {
  const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale(), o),
    finale = new Date(t.until.getTime() - 43_200_000);
  return p === 'year'
    ? String(t.start.getFullYear())
    : p === 'month'
      ? f(t.start, { month: 'long', year: 'numeric' })
      : tx('screens.weekRange', {
          start: f(t.start, { day: 'numeric', month: t.start.getMonth() === finale.getMonth() ? undefined : 'short' }),
          end: f(finale, { day: 'numeric', month: 'short', year: 'numeric' }),
        });
};
/** A 31-day month against a 28-day one: the excess is added to the last day, so the chart says the same as the card. */
export const fold = (v: readonly number[], n: number): number[] =>
  v.length <= n ? [...v] : [...v.slice(0, n - 1), v.slice(n - 1).reduce((a, b) => a + b, 0)];
/** Running total on top and bars below, with the previous period in grey. */
export function chart(t: Segment, before: Segment, k: Metric, p: Period, today: Date): string {
  const v = t.bars.map((b) => b.total[k]),
    n = v.length,
    u = fold(
      before.bars.map((b) => b.total[k]),
      n,
    ),
    accum = (q: number[]) => {
      let s = 0;
      return q.map((x) => (s += x));
    },
    a = accum(v),
    c = accum(u),
    until = t.bars.filter((b) => b.from <= today).length;
  const axisMax = cap(Math.max(a[n - 1] ?? 0, c[c.length - 1] ?? 0), METRIC[k].scale),
    axisMaxB = cap(Math.max(...v, ...u), METRIC[k].scale),
    x = (i: number) => ((i + 0.5) / n) * W,
    y = (q: number, m: number, h: number) => h - (q / m) * (h - 6),
    line = (q: number[]) => q.map((z, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(z, axisMax, A).toFixed(1)}`).join('');
  const w = Math.min(38, (W / n) * 0.5),
    barShape = (q: number, i: number, category: string, dx: number) =>
      q > 0
        ? `<rect class="${category}" x="${(x(i) - w / 2 + dx).toFixed(1)}" y="${y(q, axisMaxB, B).toFixed(1)}" width="${w.toFixed(1)}" height="${(B - y(q, axisMaxB, B)).toFixed(1)}" rx="5"/>`
        : '';
  const axles = t.bars.map((b, i) =>
      p === 'week' || p === 'year'
        ? b.from.toLocaleDateString(locale(), p === 'week' ? { weekday: 'narrow' } : { month: 'narrow' }).toUpperCase()
        : i === 0 || (i + 1) % 5 === 0
          ? String(i + 1)
          : '',
    ),
    marks = (m: number) =>
      `<span style="top:0">${METRIC[k].centerline(m)}</span><span style="top:50%">${METRIC[k].centerline(m / 2)}</span>`;
  const said = METRIC[k].portions(t.total[k]).flat().join(' '),
    prior = METRIC[k].portions(before.total[k]).flat().join(' ');
  return `<figure class="history" role="img" aria-label="${tx('screens.chartSays', { metric: METRIC[k].n, now: said, before: prior })}"><div class="accumulated"><svg viewBox="0 0 ${W} ${A}" preserveAspectRatio="none"><path class="stripe" d="M0 .5H${W}M0 ${A / 2}H${W}"/><path class="prior" d="${line(c)}"/><path class="now" d="${line(a.slice(0, Math.max(1, until)))}"/></svg>${marks(axisMax)}</div>
    <div class="bars"><svg viewBox="0 0 ${W} ${B}" preserveAspectRatio="none"><path class="stripe" d="M0 .5H${W}M0 ${B / 2}H${W}M0 ${B - 0.5}H${W}"/>${u.map((q, i) => barShape(q, i, 'prior', -w * 0.28)).join('')}${v.map((q, i) => barShape(q, i, 'now', w * 0.12)).join('')}</svg>${marks(axisMaxB)}</div><p class="days" style="grid-template-columns:repeat(${n},1fr)">${axles.map((q, i) => `<span${t.bars[i]!.from <= today && today < t.bars[i]!.to ? ' class="today"' : ''}>${q}</span>`).join('')}</p></figure>`;
}
const arrow = (a: number, b: number) => (Math.abs(a - b) < 1e-9 ? 'same' : a > b ? 'wentUp' : 'lowPart');

export const mountSessions: Mount = (root, goBack, goTo) => {
  root.innerHTML = `<main class="sheet sessions" data-tone="timeValue">${summit('sessions')}<section class="summary-p" hidden><div class="remotes-p"></div><div class="onFrame"></div><div class="metrics" role="radiogroup" aria-label="${tx('screens.chartMetric')}"></div></section><section class="finishedOnes"></section></main>`;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!,
    today = new Date();
  let alive = true,
    behind = 0,
    all: SavedSession[] = [],
    p = (localStorage.getItem('sessions.period') ?? 'month') as Period,
    k = (localStorage.getItem('sessions.metric') ?? 'timeValue') as Metric;
  if (!METRIC[k]) k = 'timeValue';
  if (!['week', 'month', 'year'].includes(p)) p = 'month';
  tabs(root, (q) => (q === 'menu' ? goBack() : goTo(q)));
  const paint = () =>
    withFocus(root, () => {
      const t = addUp(all, p, today, behind),
        before = addUp(all, p, today, behind + 1);
      $('main').dataset.tone = k;
      const m = $('.remotes-p'),
        navBar = document.createElement('div'),
        step = (i: string, sign: string, d: number, no: boolean) => {
          const b = document.createElement('button');
          b.className = 'round';
          b.innerHTML = icon(i);
          b.setAttribute('aria-label', sign);
          b.disabled = no;
          b.addEventListener('click', () => {
            behind += d;
            paint();
          });
          return b;
        },
        which = document.createElement('p');
      which.innerHTML = `<b></b><small></small>`;
      which.querySelector('b')!.textContent = name(t, p).replace(/^./, (c) => c.toUpperCase());
      which.querySelector('small')!.textContent = tx('screens.inGrey', { period: name(before, p) });
      navBar.className = 'step-p';
      navBar.append(
        step('behind', tx('screens.previousPeriod'), 1, false),
        which,
        step('goesOn', tx('screens.nextPeriod'), -1, behind === 0),
      );
      m.replaceChildren(
        segmented(
          tx('screens.period'),
          [
            { k: 'week', n: tx('screens.week') },
            { k: 'month', n: tx('screens.month') },
            { k: 'year', n: tx('screens.year') },
          ],
          p,
          (q) => {
            p = q as Period;
            behind = 0;
            localStorage.setItem('sessions.period', p);
            paint();
          },
        ),
        navBar,
      );
      $('.onFrame').innerHTML = chart(t, before, k, p, today);
      $('.metrics').replaceChildren(
        ...(Object.keys(METRIC) as Metric[]).map((q) => {
          const b = document.createElement('button'),
            v = arrow(t.total[q], before.total[q]);
          b.className = 'metric';
          b.dataset.tone = q;
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', String(q === k));
          b.innerHTML = `<span>${METRIC[q].n}</span><em class="${v}">${icon(v)}</em><strong>${digit(q, t.total[q])}</strong><small>${digit(q, before.total[q])}</small>`;
          b.setAttribute(
            'aria-label',
            tx('screens.metricSays', {
              metric: METRIC[q].n,
              now: METRIC[q].portions(t.total[q]).flat().join(' '),
              before: METRIC[q].portions(before.total[q]).flat().join(' '),
            }),
          );
          b.addEventListener('click', () => {
            k = q;
            localStorage.setItem('sessions.metric', q);
            paint();
          });
          return b;
        }),
      );
    });
  void sessions(store)
    .catch(() => [] as SavedSession[])
    .then(async (s) => {
      if (!alive) return;
      all = s;
      const exists = s.some((g) => g.closedShut && !g.simulatedOne);
      $('.summary-p').hidden = !exists;
      if (exists) paint();
      await paintDone($('.finishedOnes'), goTo);
      if (!alive || $('.finishedOnes').childElementCount) return;
      const v = document.createElement('div'),
        b = document.createElement('button');
      v.className = 'no-nothing';
      v.innerHTML = `${icon('sessions')}<h2>${tx('screens.noSessions')}</h2><p>${tx('screens.noSessionsText')}</p>`;
      b.className = 'primary';
      b.textContent = tx('screens.chooseRoute');
      b.addEventListener('click', goBack);
      v.append(b);
      $('.finishedOnes').replaceChildren(v);
    });
  return () => {
    alive = false;
  };
};
