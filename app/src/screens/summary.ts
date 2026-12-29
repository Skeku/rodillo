import { writeFit } from '../workout/fit';
import { mainMode, sessions, type SavedSession } from '../workout/saved';
import { usual } from '../workout/history';
import { heartRateZone, type Mode } from '../workout/target';
import { climbList, climbsDone } from '../workout/climbs';
import { summarize } from '../workout/summary';
import { workoutName } from '../workout/workout';
import { store } from '../metrics/store';
import { choice, type Mount } from '../navigation';
import { library, coverImage } from '../route/library';
import { zonesMap } from './map';
import { distance, whole, clock, one } from '../widgets/texts';
import { locale, num, t as tx, tn, type Key } from '../i18n';
import { confirmNow } from '../widgets/alert';
import { icon } from '../widgets/icons';
import { segmented } from '../widgets/list';

export const modeName = (m: Mode) =>
  m.kind === 'erg'
    ? tx('screens.modeErg', { v: m.intensity })
    : m.kind === 'workout'
      ? m.intensity === 100
        ? workoutName(m.workout)
        : tx('screens.modeWorkout', { name: workoutName(m.workout), v: m.intensity })
      : m.kind === 'fixed'
        ? tx('screens.modeFixed', { w: m.watts })
        : tx('screens.modeGradient', { v: m.scale });
const W = 1000,
  H = 220,
  NAMES: Key[] = ['screens.zone1', 'screens.zone2', 'screens.zone3', 'screens.zone4', 'screens.zone5', 'screens.zone6', 'screens.zone7'],
  HR_NAMES: Key[] = ['screens.hrZone1', 'screens.hrZone2', 'screens.hrZone3', 'screens.hrZone4', 'screens.hrZone5'];
/** Averages per column: 90 minutes don't fit point by point. `null` where there was no data. */
export function columns(
  g: Pick<SavedSession, 'samples'>,
  n = 250,
): { t: number; w: number | null; obj: number | null; ppm: number | null; m: number }[] {
  const f = g.samples,
    k = Math.min(n, f.length),
    average = (v: (number | null)[]) => {
      const q = v.filter((x): x is number => x !== null);
      return q.length ? q.reduce((a, b) => a + b, 0) / q.length : null;
    };
  return Array.from({ length: k }, (_, i) => {
    const q = f.slice(Math.floor((i * f.length) / k), Math.max(Math.floor((i * f.length) / k) + 1, Math.floor(((i + 1) * f.length) / k)));
    return { t: q[0]!.t, m: q[0]!.m, w: average(q.map((x) => x.w)), obj: average(q.map((x) => x.obj)), ppm: average(q.map((x) => x.ppm)) };
  });
}
function strokeLine(v: (number | null)[], high: number): string {
  let s = '',
    detached = true;
  v.forEach((y, i) => {
    if (y === null) {
      detached = true;
      return;
    }
    s += `${detached ? 'M' : 'L'}${((i / Math.max(1, v.length - 1)) * W).toFixed(1)} ${(H - (y / high) * H).toFixed(1)}`;
    detached = false;
  });
  return s;
}

/** Seconds in each heart rate zone, or `null` if no strap was worn. */
export function heartRateZones(g: Pick<SavedSession, 'samples' | 'settings'>): number[] | null {
  const z = Array(5).fill(0) as number[];
  let n = 0;
  for (const x of g.samples)
    if (x.ppm) {
      z[heartRateZone(x.ppm, g.settings.maxHeartRate) - 1]!++;
      n++;
    }
  return n ? z : null;
}
const split = (v: string) => {
  const [, c, u] = /^([^a-z%/]*)(.*)$/i.exec(v)!;
  return `<b>${c!.trim()}</b>${u ? `<i>${u}</i>` : ''}`;
};
export const mountSummary: Mount = (root, goBack) => {
  const g = choice.session;
  if (!g) {
    queueMicrotask(goBack);
    return () => {};
  }
  type Summarized = ReturnType<typeof summarize>;
  const typeFigures: [string, string, ((q: Summarized) => number | null)?, ((v: number) => string)?][] = [],
    r = summarize(g),
    c = columns(g),
    high = Math.max(100, Math.ceil((Math.max(0, ...c.map((x) => Math.max(x.w ?? 0, x.obj ?? 0))) * 1.08) / 50) * 50),
    exists = c.some((x) => x.obj !== null),
    top = Math.max(0, ...r.zones),
    n = (v: number | null, u: string) => (v === null ? '--' : `${Math.round(v)}${u ? ` ${u}` : ''}`);
  /** Label, value and, if it can be compared, how to get it from another session. */
  const digits: [string, string, ((q: ReturnType<typeof summarize>) => number | null)?, ((v: number) => string)?][] = [
    [tx('screens.time'), clock(r.seconds), (q) => q.seconds, clock],
    [tx('screens.distance'), distance(r.distance), (q) => q.distance, distance],
    [tx('screens.meanPower'), n(r.watts, 'W'), (q) => q.watts, (v) => n(v, 'W')],
    ...(r.heartRate === null
      ? []
      : ([
          [
            tx('screens.meanHeartRate'),
            n(r.heartRate, tx('screens.bpm')),
            (q: typeof r) => q.heartRate,
            (v: number) => n(v, tx('screens.bpm')),
          ],
        ] as typeof typeFigures)),
    [tx('screens.meanSpeed'), `${one(r.kmh)} km/h`, (q) => q.kmh, (v) => `${one(v)} km/h`],
    [tx('screens.energy'), `${whole(r.kj)} kJ`, (q) => q.kj, (v) => `${whole(v)} kJ`],
    [tx('screens.ascent'), `${whole(r.climbed)} m`],
    ...(r.compliance === null
      ? []
      : ([
          [
            tx('screens.onTarget'),
            tx('screens.pct', { v: Math.round(r.compliance * 100) }),
            (q: typeof r) => (q.compliance === null ? null : q.compliance * 100),
            (v: number) => tx('screens.pct', { v: Math.round(v) }),
          ],
        ] as typeof typeFigures)),
  ];
  const dominantZone = r.zones.indexOf(top) + 1,
    heartRates = heartRateZones(g);
  root.innerHTML = `<main class="summary final" data-zone="${dominantZone}"><div class="background"></div><section class="body"><header><h1></h1><p class="card"></p></header>
    <section class="keyName"><h2>${tx('screens.keyFigures')}</h2><p class="against"></p><dl>${digits.map(([a, b]) => `<div><dt>${a}</dt><dd>${split(b)}</dd><small hidden></small></div>`).join('')}</dl></section>
    <section class="passesList" hidden><h2>${tx('screens.climbs')}</h2><ul></ul></section>
    <section class="chart"><p class="legend"><span class="kw">${tx('screens.yourWatts')}</span>${exists ? `<span class="fail">${tx('screens.target')}</span>` : ''}<output></output></p>
      <div class="drawingArea"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${tx('screens.wattsChart', { mean: n(r.watts, 'W'), max: n(r.maxWatts, 'W'), time: clock(r.seconds) })}"><path class="grid" d="M0 ${H / 2}H${W}M0 0.5H${W}"/>${
        exists
          ? `<path class="obj" d="${strokeLine(
              c.map((x) => x.obj),
              high,
            )}"/>`
          : ''
      }<path class="watt" d="${strokeLine(
        c.map((x) => x.w),
        high,
      )}"/></svg><i class="cursor" hidden></i><b style="top:0">${high} W</b><b style="top:50%">${high / 2} W</b></div>
      <p class="centerline"><span>0:00</span><span>${clock(r.seconds / 2)}</span><span>${clock(r.seconds)}</span></p></section>
    <footer><button class="primary" data-a="ready">${tx('screens.done')}</button><button data-a="exportTo">${tx('screens.export')}</button><button class="destructive" data-a="erase">${tx('screens.delete')}</button><p class="notice" role="status"></p></footer></section>
    <aside><div class="zones-map"></div><section class="zones"></section></aside></main>`;
  let alive = true;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!,
    notice = $('.notice');
  $('h1').textContent = g.name;
  $('.card').textContent =
    `${new Date(g.startPoint).toLocaleString(locale(), { dateStyle: 'long', timeStyle: 'short' })}, ${modeName(mainMode(g))}`;
  if (g.simulatedOne) {
    $<HTMLButtonElement>('[data-a=exportTo]').hidden = true;
    notice.textContent = tx('screens.simulatedNoExport');
  }
  const zones = (what: string) => {
    const z = what === 'heartRate' && heartRates ? heartRates : r.zones,
      total = Math.max(
        1,
        z.reduce((a, b) => a + b, 0),
      ),
      largest = Math.max(1, ...z),
      names = what === 'heartRate' ? HR_NAMES : NAMES,
      color = (i: number) => (what === 'heartRate' ? [1, 2, 3, 5, 6][i]! : i + 1);
    const t = document.createElement('div');
    t.className = 'table';
    t.innerHTML = z
      .map(
        (s, i) =>
          `<div><span>Z${i + 1} ${tx(names[i]!)}</span><i><em class="b${color(i)}" style="width:${((s / largest) * 100).toFixed(1)}%"></em></i><u>${tx('screens.pct', { v: Math.round((s / total) * 100) })}</u><b>${clock(s)}</b></div>`,
      )
      .join('');
    $('.zones').replaceChildren(
      ...(heartRates
        ? [
            segmented(
              tx('screens.zones'),
              [
                { k: 'power', n: tx('screens.power') },
                { k: 'heartRate', n: tx('screens.heartRate') },
              ],
              what,
              zones,
            ),
          ]
        : []),
      t,
    );
  };
  zones('power');
  /** Under each figure, what you usually do on this route. */
  void sessions(store)
    .then((s) => {
      const before = usual(s, g)
        ?.slice(0, 10)
        .map((q) => summarize(q));
      if (!before || !alive) return;
      $('.against').textContent = tn('screens.usual', before.length);
      root.querySelectorAll<HTMLElement>('.keyName dl > div').forEach((d, i) => {
        const [, , from, text] = digits[i]!,
          v = from ? before.map(from).filter((q): q is number => q !== null) : [],
          rider = from?.(r) ?? null;
        if (!v.length || rider === null) return;
        const m = v.reduce((a, b) => a + b, 0) / v.length,
          q = Math.abs(rider - m) < Math.abs(m) * 0.005 ? 'same' : rider > m ? 'wentUp' : 'lowPart',
          o = d.querySelector('small')!;
        o.innerHTML = `${icon(q)}<span></span>`;
        o.querySelector('span')!.textContent = text!(m);
        o.setAttribute(
          'aria-label',
          tx(q === 'same' ? 'screens.sameAsUsual' : q === 'wentUp' ? 'screens.moreThanUsual' : 'screens.lessThanUsual', { v: text!(m) }),
        );
        o.hidden = false;
      });
    })
    .catch(() => {});
  const drawingArea = $('.drawingArea'),
    cursor = $('.cursor'),
    read = $('output'),
    watch = (e: PointerEvent) => {
      if (!c.length) return;
      const q = drawingArea.getBoundingClientRect(),
        k = Math.min(1, Math.max(0, (e.clientX - q.left) / Math.max(1, q.width))),
        x = c[Math.round(k * (c.length - 1))]!;
      cursor.hidden = false;
      cursor.style.left = `${k * 100}%`;
      read.textContent = [
        clock(x.t),
        n(x.w, 'W'),
        x.obj === null ? '' : tx('screens.cursorTarget', { w: n(x.obj, 'W') }),
        x.ppm === null ? '' : n(x.ppm, tx('screens.bpm')),
        `km ${one(x.m / 1000)}`,
      ]
        .filter(Boolean)
        .join(' · ');
    };
  drawingArea.addEventListener('pointermove', watch);
  drawingArea.addEventListener('pointerdown', watch);
  drawingArea.addEventListener('pointerleave', () => {
    cursor.hidden = true;
    read.textContent = '';
  });
  $('[data-a=ready]').addEventListener('click', goBack);
  $('[data-a=exportTo]').addEventListener('click', () => {
    const f = `session-${g.startPoint.slice(0, 16).replace(/[:T]/g, '-')}.fit`;
    store
      .saveBytes(f, writeFit(g))
      .then(() => store.share(f))
      .then(
        () => {
          notice.textContent = '';
        },
        (e: unknown) => {
          notice.textContent = /cancel/i.test(String((e as { message?: string })?.message ?? e)) ? '' : tx('screens.couldNotExport');
        },
      );
  });
  $('[data-a=erase]').addEventListener('click', () => {
    void confirmNow(tx('screens.deleteSessionTitle'), tx('screens.deleteSessionText'), tx('screens.deleteSession')).then((yes) => {
      if (yes) return Promise.allSettled(['a', 'b'].map((q) => store.erase(`${g.id}-${q}.json`))).then(goBack);
    });
  });
  let photo: string | null = null; // without the route on the iPad there's no map or scenery, but the rest looks the same
  /** Each climb done in full, with what you gain or lose against your best time on it. */
  const passesList = (finishedOnes: ReturnType<typeof climbsDone>) => {
    if (!finishedOnes.length) return;
    $('.passesList').hidden = false;
    $('.passesList ul').innerHTML = finishedOnes
      .map(
        (q) =>
          `<li><span>Km ${one(q.climb.start / 1000)}<small>${tx('screens.climbSize', { distance: distance(q.climb.until - q.climb.start), pct: one(q.climb.average) })}</small></span><b>${clock(q.seconds)}</b><b>${n(q.watts, 'W')}<small>${q.watts === null ? '' : `${num(q.watts / g.settings.weight, 1)} W/kg`}</small></b><b>${whole(q.metersPerHour)} m/h</b><em data-tone="${q.wins === null ? '' : q.wins > 0 ? 'okay' : 'badly'}">${q.wins === null ? tx('screens.firstTime') : q.wins > 0 ? tx('screens.newBest', { time: clock(q.wins) }) : q.wins === 0 ? tx('screens.sameAsBest') : tx('screens.offBest', { time: clock(-q.wins) })}</em></li>`,
      )
      .join('');
  };
  void library
    .open(g.route)
    .then(async ({ route, read }) => {
      if (!alive) return;
      void sessions(store, g.route)
        .catch(() => [] as SavedSession[])
        .then((s) => {
          if (alive) passesList(climbsDone(climbList(route), g, usual(s, g) ?? []));
        });
      const q = $('.zones-map');
      q.innerHTML = zonesMap(route, g, 400, 420);
      photo = await coverImage(read);
      if (alive && photo) $('.background').style.backgroundImage = `url(${photo})`;
    })
    .catch(() => {
      if (alive) $('main').classList.add('no-map');
    });
  return () => {
    alive = false;
    if (photo) URL.revokeObjectURL(photo);
  };
};
