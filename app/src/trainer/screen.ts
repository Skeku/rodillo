import { icon } from '../widgets/icons';
import type { Mount } from '../navigation';
import { num, t, tn, type Key } from '../i18n';
import { store } from '../metrics/store';
import { Log } from '../metrics/log';
import { HeartRateBle, TrainerBle } from './ble';
import { Guided, STEPS, type Result } from './guided';
import { Strip, SimulatedHeartRate } from './heartRate';
import { Session, type Command } from './trainer';
import { sensors } from './sensors';
import { Simulated } from './simulated';
import { withPrompt } from '../touches';

const STATES: Record<Session['state'], Key> = {
  free: 'trainer.stateFree',
  connecting: 'trainer.stateConnecting',
  ready: 'trainer.stateReady',
  fallen: 'trainer.stateFallen',
  error: 'trainer.stateError',
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export const mountTrainer: Mount = (root, goBack) => {
  root.innerHTML = `<main class="trainer">
    <header><button class="goBack" aria-label="${t('trainer.back')}">${icon('behind')}<span>${t('widgets.routes')}</span></button><h1>${t('trainer.title')}</h1><span class="state"></span>
      <label class="simulated"><span>${t('trainer.simulated')}</span><input type="checkbox" role="switch"></label></header>
    <section class="readings">
      <div><b data-l="watts">0</b><span>${t('trainer.watts')}</span></div>
      <div><b data-l="rpm">0</b><span>${t('trainer.rpm')}</span></div>
      <div><b data-l="kmh">0</b><span>${t('trainer.kmh')}</span></div>
      <div><b data-l="ppm">--</b><span>${t('trainer.heartRate')}</span><button class="strip">${t('trainer.connectStrap')}</button></div>
    </section>
    <section class="panel"></section>
    <p class="notice" role="status"></p>
    <section class="below"></section></main>`;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const simulated = $<HTMLInputElement>('.simulated input');
  let session = sensors.session;
  let strip = sensors.strip;
  simulated.checked = sensors.simulatedOnes;
  let guided: Guided | null = null;
  let log: Log | null = null;
  let savedSession = false;
  let view = '';

  const content = () => ({ report: guided!.report(), csv: session!.exportTo(), simulated: sensors.simulatedOnes, detail: session!.detail });
  const button = (text: string, f: () => void, category = '') => {
    const b = document.createElement('button');
    b.textContent = text;
    b.className = category;
    b.addEventListener('click', f);
    return b;
  };
  const connect = async () => {
    await session?.closeUp();
    sensors.simulatedOnes = simulated.checked;
    session = sensors.session = new Session(simulated.checked ? new Simulated() : new TrainerBle());
    const waiting = session.connect();
    paint();
    await waiting;
    if (session.state === 'error') noteFailure(session);
    paint();
  };
  const tries: string[] = [];
  /** With no connection there's no test to save: the reason is left in Files to look at on the Mac. */
  const noteFailure = (s: Session) => {
    tries.push(`${new Date().toISOString()} ${s.notice} [${s.detail}]`);
    void store.save('connection.txt', tries.join('\n') + '\n').catch(() => {});
  };
  const disconnect = async () => {
    await session?.closeUp();
    await strip?.closeUp();
    session = sensors.session = null;
    strip = sensors.strip = null;
    sensors.simulatedOnes = false;
    paint();
  };
  const connectStrap = async () => {
    await strip?.closeUp();
    sensors.simulatedOnes = simulated.checked;
    strip = sensors.strip = new Strip(simulated.checked ? new SimulatedHeartRate(true) : new HeartRateBle());
    const waiting = strip.connect();
    paint();
    await waiting;
    paint();
  };
  const begin = () => {
    guided = new Guided(session!);
    log = new Log(store, 'trainer');
    savedSession = false;
    paint();
  };
  const send = (o: Command) => {
    void session!.send(o).then(paint);
  };

  const line = (r: Result) => {
    const p = STEPS.find((x) => x.id === r.id)!;
    const portions = [
      r.average !== undefined && t('trainer.average', { w: r.average }),
      r.stable && t('trainer.stable', { s: r.stable }),
      r.reason,
    ].filter(Boolean);
    const detail = r.state === 'skipped' ? t('trainer.skipped') : portions.join(' · ') || t('trainer.done');
    return `<li class="${r.passes ? 'okay' : r.state === 'skipped' ? '' : 'badly'}"><b>${p.title}</b> ${detail}</li>`;
  };

  const heartRateText = () => {
    const p = guided!.report().heartRate;
    return p ? tn('trainer.strapData', p.seconds, { min: p.min, max: p.max }) : t('trainer.strapNoData');
  };

  /** The structure is only rebuilt when the view changes; the figures are updated separately. */
  function paint(): void {
    const e = session?.state ?? 'free';
    const newRecord = guided
      ? guided.finished
        ? savedSession
          ? 'finale'
          : 'savingNow'
        : `step-${guided.step.id}`
      : e === 'ready' || e === 'fallen'
        ? 'manual'
        : `startPoint-${e}`;
    if (newRecord !== view) {
      view = newRecord;
      mountView(e);
    }
    $('.state').textContent = t(STATES[e]);
    $('.state').dataset.e = e;
    const d = session?.data ?? {};
    $('[data-l=watts]').textContent = String(d.watts ?? 0);
    $('[data-l=rpm]').textContent = d.rpm === undefined ? '--' : String(Math.round(d.rpm));
    $('[data-l=kmh]').textContent = num(d.kmh ?? 0, 1);
    $('[data-l=ppm]').textContent = String(strip?.ppm ?? d.ppm ?? '--');
    const b = $<HTMLButtonElement>('.strip');
    b.hidden = strip?.state === 'items' || strip?.state === 'dropout';
    b.disabled = strip?.state === 'searching';
    b.textContent = t(b.disabled ? 'trainer.scanning' : 'trainer.connectStrap');
    const count = root.querySelector('.count');
    if (count && guided) count.textContent = guided.step.mode === 'manual' ? '' : clock(guided.leftover);
    $('.notice').textContent = session?.notice || strip?.notice || (guided?.still && !guided.finished ? t('trainer.stopped') : '');
  }

  function mountView(e: Session['state']): void {
    const panel = $('.panel');
    const below = $('.below');
    panel.replaceChildren();
    below.replaceChildren();
    simulated.disabled = view !== 'startPoint-free' && view !== 'startPoint-error';
    if (view.startsWith('startPoint')) {
      panel.innerHTML = `<h2>${t('trainer.beforeTitle')}</h2><p>${t('trainer.beforeText')}</p>`;
      const b = button(t(e === 'connecting' ? 'trainer.stateConnecting' : 'trainer.connect'), () => void connect(), 'primary');
      b.disabled = e === 'connecting';
      panel.append(b);
      if (e === 'error') {
        const d = document.createElement('p');
        d.className = 'detail';
        d.textContent = t('trainer.detail', { detail: session!.detail });
        panel.append(d);
      }
    } else if (view === 'savingNow') {
      panel.innerHTML = `<h2>${t('trainer.savingTitle')}</h2><p>${t('trainer.savingText')}</p>`;
    } else if (view === 'manual') {
      panel.innerHTML = `<h2>${t('trainer.guidedTitle')}</h2><p>${t('trainer.guidedText')}</p>`;
      panel.append(button(t('trainer.start'), begin, 'primary'));
      below.innerHTML = `<h3>${t('trainer.byHand')}</h3><div class="row"></div>`;
      const row = below.querySelector('.row')!;
      [100, 150, 200].forEach((value) => row.append(button(`${value} W`, () => send({ kind: 'watts', value }))));
      [0, 3, 6].forEach((value) => row.append(button(t('trainer.percent', { n: value }), () => send({ kind: 'gradient', value }))));
      row.append(
        button(t('trainer.release'), () => send({ kind: 'gradient', value: 0 })),
        button(t('trainer.disconnect'), () => void disconnect()),
      );
    } else if (view === 'finale') {
      panel.innerHTML = `<h2>${t('trainer.finishedTitle')}</h2><p>${t('trainer.finishedText')}</p><p>${heartRateText()}</p><ul class="results">${guided!.report().steps.map(line).join('')}</ul>`;
      const name = log!.name;
      below.append(
        button(t('trainer.export'), () => void share(name), 'primary'),
        button(t('trainer.backToMenu'), goBack),
      );
    } else {
      const p = guided!.step;
      panel.innerHTML = `<p class="num">${t('trainer.step', { n: guided!.num, total: STEPS.length })}</p><h2>${p.title}</h2><p>${p.text}</p><p class="count"></p>`;
      if (p.mode === 'manual') below.append(button(t('trainer.done'), () => guided!.done(), 'primary'));
      below.append(button(t('trainer.skipStep'), () => guided!.skip()));
    }
  }

  async function share(name: string): Promise<void> {
    try {
      await store.share(name);
    } catch {
      $('.notice').textContent = t('trainer.notShared');
    }
  }
  async function second(): Promise<void> {
    await sensors.tick();
    if (strip) paint();
    if (guided?.finished && !savedSession) {
      await log!.closeUp(content());
      savedSession = true;
      paint();
    }
    if (!session || !sensors.connected) return;
    if (guided && !guided.finished) {
      const before = guided.step.id;
      await guided.tick();
      if (guided.finished) {
        await log!.closeUp(content());
        savedSession = true;
      } else if (guided.step.id !== before) await log!.save(content());
      else await log!.tick(content());
    }
    paint();
  }
  let inProgress = false;
  const heartRate = setInterval(() => {
    if (inProgress) return;
    inProgress = true;
    second()
      .catch(() => {
        $('.notice').textContent = t('trainer.notSaved');
      })
      .finally(() => {
        inProgress = false;
      });
  }, 1000);

  withPrompt(
    $<HTMLButtonElement>('.goBack'),
    () => !!guided && !guided.finished,
    () => t('trainer.back'),
    goBack,
  );
  $('.strip').addEventListener('click', () => void connectStrap());
  paint();
  return () => {
    clearInterval(heartRate);
    if (!guided || savedSession) return;
    void log!.save(content()).catch(() => {});
    if (!guided.finished) void session!.send({ kind: 'gradient', value: 0 }); // don't leave the trainer stiff
  };
};
