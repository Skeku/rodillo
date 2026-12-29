import { t as text, type Key } from '../i18n';
import { needle } from '../workout/target';
import { blocks } from './strip';
import { icon } from './icons';
import { distance, one } from './texts';
import { row, group, toggleSwitch, segmented } from './list';

/** How the riding data is laid out: an arc with a needle at the top or a card on the left. */
export type Shape = 'dial' | 'computer';
export type SizeName = 1 | 2 | 3;
/** The map is shown or hidden, but doesn't change size. */
export type Dashboard = { shape: Shape; sizeName: SizeName; mapView: boolean };
const NAME: Record<SizeName, Key> = { 1: 'widgets.small', 2: 'widgets.medium', 3: 'widgets.large' };
type Box = Pick<Storage, 'getItem' | 'setItem'>;
export function readDashboard(bounds: Pick<Box, 'getItem'> = localStorage): Dashboard {
  const t = Number(bounds.getItem('data.sizeName'));
  return {
    shape: bounds.getItem('data.shape') === 'computer' ? 'computer' : 'dial',
    sizeName: t === 1 || t === 2 ? t : 3,
    mapView: bounds.getItem('data.mapView') !== 'false',
  };
}
export const saveDashboard = (q: Dashboard, bounds: Pick<Box, 'setItem'> = localStorage) => {
  bounds.setItem('data.shape', q.shape);
  bounds.setItem('data.sizeName', String(q.sizeName));
  bounds.setItem('data.mapView', String(q.mapView));
};
export const dress = (o: HTMLElement, q = readDashboard()) => {
  o.dataset.shape = q.shape;
  o.dataset.sizeName = String(q.sizeName);
  o.dataset.mapView = q.mapView ? 'yes' : 'no';
};

const P = (g: number, r: number) => {
    const a = ((g - 90) * Math.PI) / 180;
    return `${(200 + r * Math.cos(a)).toFixed(1)} ${(196 + r * Math.sin(a)).toFixed(1)}`;
  },
  arch = (a: number, b: number, category: string) => `<path class="${category}" d="M${P(a, 176)}A176 176 0 0 1 ${P(b, 176)}"/>`;
/** The same widgets for both layouts; the stylesheet says where each one goes. */
const dataHtml =
  () => `<div class="data"><div class="power"><svg class="arch" viewBox="0 0 400 196" aria-hidden="true">${arch(-80, 80, 'outside')}${arch(-54, 54, 'near-of')}${arch(-27, 27, 'inside')}<g class="needle"><path class="edge" d="M200 38V2"/><path d="M200 38V2"/></g></svg><p class="watts"><b data-d="w">--</b><small>W</small></p><p class="target"><span data-d="obj"></span><span data-d="detour"></span></p></div>
  <div class="heartRate"><b data-d="ppm">--</b><small>${text('widgets.heartRateUnit')}<span data-d="expected"></span></small></div><div class="cadence"><b data-d="rpm">--</b><small>rpm<span data-d="asks"></span></small></div>
  <div class="segment"><p class="line"><b data-d="remains"></b><span class="then_"><i></i><span data-d="then_"></span></span></p><div class="strip"></div></div>
  <div class="pace"><div><b data-d="kmh">${one(0)}</b><small>km/h</small></div><div><b data-d="gradient">${one(0)}</b><small>%</small></div></div>
  <div class="leftoverPart"><div><b data-d="remaining"></b><small>${text('widgets.left')}</small></div><div><b data-d="timeValue">0:00</b><small>${text('widgets.time')}</small></div></div></div>
  <div class="near"><p data-d="village"></p><p class="climb" data-d="climb"></p><p data-d="other"></p></div>`;
/** For use inside a template: it is written in the language of that moment. */
export const DATA = { toString: dataHtml };

/** Moves the needle. Without a reference there's no bullseye: the arc stays grey. */
export function noteIn(root: HTMLElement, watts: number | null, reference: number | null, judges: boolean): void {
  const a = root.querySelector<SVGElement>('.arch')!,
    g = root.querySelector<SVGElement>('.needle')!;
  a.dataset.state = reference === null ? 'free' : judges ? 'judges' : 'waiting';
  const spin = watts === null || reference === null ? null : needle(watts, reference);
  g.style.visibility = spin === null ? 'hidden' : '';
  if (spin !== null) g.style.transform = `rotate(${spin.toFixed(1)}deg)`;
}

const example = (): Record<string, string> => ({
  w: '163',
  ppm: '156',
  expected: text('widgets.sampleHeartRate', { from: 152, to: 170 }),
  rpm: '88',
  remains: '1:35',
  then_: text('widgets.then', { next: '110 W' }),
  kmh: one(22.3),
  gradient: one(0.8),
  remaining: distance(25400),
  timeValue: '6:23',
  village: text('widgets.sampleVillage', { left: distance(290) }),
});
/** The riding screen in miniature, with the same stylesheet and the measurements of this window. */
function sample() {
  const bounds = document.createElement('div'),
    m = document.createElement('div');
  bounds.className = 'glance';
  bounds.inert = true;
  bounds.setAttribute('aria-hidden', 'true');
  m.className = 'valley riding';
  m.innerHTML = `${DATA}<i class="mapView"></i><span class="round fixes">${icon('pause')}</span>`;
  for (const [k, v] of Object.entries(example())) m.querySelector(`[data-d=${k}]`)!.textContent = v;
  const t = [130, 165, 110, 175, 110, 160, 105, 190, 105, 195, 90, 140, 90, 210].map((watts, i) => ({ start: i, until: i + 1, watts }));
  m.querySelector('.strip')!.innerHTML = `<svg viewBox="0 0 1000 100" preserveAspectRatio="none">${blocks(t.length, t, 200)
    .map((b) => `<rect class="z${b.zone}" x="${b.x}" y="${100 - b.h}" width="${b.w}" height="${b.h}"/>`)
    .join('')}</svg>`;
  m.querySelector<HTMLElement>('.power')!.dataset.tone = m.querySelector<HTMLElement>('.heartRate')!.dataset.tone = 'okay';
  m.querySelector<HTMLElement>('.then_')!.dataset.z = '1';
  noteIn(m, 163, 165, true);
  bounds.append(m);
  const measure = () => {
    const w = bounds.clientWidth;
    if (!w) return;
    m.style.width = `${innerWidth}px`;
    m.style.height = `${innerHeight}px`;
    m.style.transform = `scale(${w / innerWidth})`;
    bounds.style.aspectRatio = `${innerWidth} / ${innerHeight}`;
  };
  new ResizeObserver(measure).observe(bounds);
  return {
    bounds,
    dress: (q: Dashboard) => {
      dress(m, q);
      m.querySelector<HTMLElement>('.mapView')!.hidden = !q.mapView;
      m.querySelector('[data-d=obj]')!.textContent = targetText(q.shape, 165);
      m.querySelector('[data-d=detour]')!.textContent = q.shape === 'computer' ? text('widgets.onTarget') : '';
    },
  };
}
export const targetText = (f: Shape, v: number | null) =>
  v === null
    ? text(f === 'computer' ? 'widgets.free' : 'widgets.freeWatts')
    : text(f === 'computer' ? 'widgets.ofTarget' : 'widgets.target', { watts: v });

/** Choose layout, size and map, with the sample alongside. Created once per screen: rebuilding it would drop the slider mid-drag. */
export function chooseDashboard(): HTMLElement {
  let q = readDashboard();
  const m = sample(),
    bounds = document.createElement('div'),
    d = document.createElement('div');
  d.className = 'sizeName';
  d.innerHTML = `<label for="sizeName-data">${text('widgets.size')}</label><input id="sizeName-data" type="range" min="1" max="3" step="1"><div class="steps" aria-hidden="true">${([1, 2, 3] as const).map((n) => `<span>${text(NAME[n])}</span>`).join('')}</div>`;
  const i = d.querySelector('input')!,
    put = (n: Partial<typeof q>) => {
      q = { ...q, ...n };
      saveDashboard(q);
      paint();
    };
  const shapes = segmented(
    text('widgets.onScreen'),
    [
      { k: 'dial', n: text('widgets.dial') },
      { k: 'computer', n: text('widgets.computer') },
    ],
    q.shape,
    (k) => put({ shape: k as Shape }),
  );
  bounds.append(shapes);
  const mapView = toggleSwitch(text('widgets.map'), q.mapView, () => put({ mapView: !q.mapView }));
  const paint = () => {
    m.dress(q);
    [...shapes.children].forEach((b, n) => b.setAttribute('aria-checked', String((n ? 'computer' : 'dial') === q.shape)));
    mapView.setAttribute('aria-checked', String(q.mapView));
    i.value = String(q.sizeName);
    i.setAttribute('aria-valuetext', text(NAME[q.sizeName]));
  };
  i.addEventListener('input', () => put({ sizeName: Number(i.value) as SizeName }));
  paint();
  return group(text('widgets.onScreen'), [bounds, m.bounds, d, row(text('widgets.map'), '', mapView)]);
}
