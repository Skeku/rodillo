import { num, t, tn } from '../i18n';
import { Quality, preference } from '../metrics/quality';
import { store } from '../metrics/store';
import { readEnvironment, keepScreenOn } from '../metrics/environment';
import { LOAD_LIMIT } from '../metrics/meter';
import { ValleyTest } from '../metrics/trial';
import { choice, type Mount } from '../navigation';
import { sensors } from '../trainer/sensors';
import { library } from '../route/library';
import { listenRemote } from '../widgets/remote';
import { trainerGradient, type Route } from '../route/route';
import { withPrompt } from '../touches';
import { saveView, readView, otherHeight, SIGN, next } from './camera';
import { createScene, type SceneView } from './scene';

const FPS = 30,
  STROLL = [25, 50, 100],
  LOAD = 100;
/** One decimal, never "-0.0". */
const one = (v: number) => num(Math.abs(v) < 0.05 ? 0 : v, 1);

/** Go along the route at fixed speed: to look at it and to benchmark. Riding has its own screen. */
export const mountValley: Mount = (root, goBack) => {
  root.innerHTML = `<main class="valley loading"><canvas class="scene"></canvas><div class="fade"></div>
    <section class="effort"><p class="intrial" role="status" hidden></p></section>
    <section class="motion"><div><b data-d="kmh">0</b><span>km/h</span></div><div><b data-d="gradient">${one(0)}</b><span>%</span></div></section>
    <div class="timeValue" data-d="km">${one(0)} km</div>
    <canvas class="mapView" role="img" aria-label="${t('valley.minimap')}"></canvas>
    <nav class="remotes"><button data-m="behind" aria-label="${t('valley.back1km')}">${t('valley.back1kmShort')}</button><button data-m="forward" aria-label="${t('valley.forward1km')}">${t('valley.forward1kmShort')}</button><button data-m="speed"></button><button data-m="view"></button><button data-m="height" hidden></button><button data-m="sound"></button><button data-m="sharpness"></button><button data-m="trial"></button><button data-m="exit">${t('valley.exit')}</button><span class="technical" data-d="technical"></span></nav>
    <section class="result" role="dialog" aria-label="${t('valley.trialResult')}" hidden></section>
    <p class="waiting" role="status">${t('valley.loadingValley')}</p></main>`;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const put = (q: string, v: string) => {
    const o = $(`[data-d=${q}]`);
    if (o.textContent !== v) o.textContent = v;
  };
  const saved = (k: string, d: boolean) => (localStorage.getItem(k) ?? String(d)) === 'true',
    looks = new URLSearchParams(import.meta.env.DEV ? location.search : '');
  const cameraRig = readView();
  let sound = saved('valley.sound', true),
    level = new Quality(choice.measure.quality ? preference({ getItem: () => choice.measure.quality! }) : preference()).current,
    minutes = choice.measure.minutes ?? LOAD_LIMIT.minutes,
    scale: number = level.sharpness,
    speed = Number(looks.get('v')) || STROLL[0]!;
  let route: Route | null = null,
    e: SceneView | null = null,
    trial: ValleyTest | null = null,
    alive = true,
    stopped = false,
    moving = false,
    animationId = 0,
    m = Number(looks.get('m')) || 0;
  let before = performance.now(),
    drawn = before;
  const remotes = $('.remotes'),
    fade = $('.fade');
  const testSign = () => t(trial ? 'valley.endTrial' : 'valley.startTrial');
  const drawSign = () => {
    $('[data-m=speed]').textContent = t('valley.atSpeed', { speed });
    $('[data-m=view]').textContent = SIGN[next(cameraRig.view)];
    $('[data-m=height]').hidden = cameraRig.view !== 'drone';
    $('[data-m=height]').textContent = t('valley.droneAt', { height: cameraRig.height });
    $('[data-m=sound]').textContent = t(sound ? 'valley.soundOff' : 'valley.soundOn');
    $('[data-m=sharpness]').textContent = t('valley.sharpness', { scale: num(scale, 2) });
    $('[data-m=trial]').textContent = testSign();
    for (const k of ['sharpness', 'speed', 'behind', 'forward']) $<HTMLButtonElement>(`[data-m=${k}]`).disabled = !!trial;
  };
  // The controls hide themselves: the screen is for the scenery. A tap brings them back.
  let hide = 0;
  const peekOut = () => {
    remotes.classList.remove('concealed');
    clearTimeout(hide);
    hide = window.setTimeout(() => remotes.classList.add('concealed'), 7000);
  };
  root.firstElementChild!.addEventListener('pointerdown', peekOut);
  drawSign();
  peekOut();
  const waiting = (text: string) => {
    const p = $('.waiting');
    p.textContent = text;
    p.hidden = !text;
  };
  const skip = async (a: number) => {
    if (!e || !route || moving) return;
    moving = true;
    const notice = setTimeout(() => waiting(t('valley.loadingScenery')), 300);
    fade.style.opacity = '0.6';
    m = Math.min(route.extent - 50, Math.max(0, a));
    await e.goTo(m);
    clearTimeout(notice);
    waiting('');
    fade.style.opacity = '0';
    before = drawn = performance.now();
    moving = false;
  };
  const al = (k: string, f: () => void) =>
    $(`[data-m=${k}]`).addEventListener('click', () => {
      f();
      drawSign();
    });
  al('behind', () => void skip(m - 1000));
  al('forward', () => void skip(m + 1000));
  al('speed', () => {
    speed = STROLL[(STROLL.indexOf(speed) + 1) % STROLL.length]!;
  });
  al('view', () => {
    cameraRig.view = next(cameraRig.view);
    saveView(cameraRig);
  });
  al('height', () => {
    cameraRig.height = otherHeight(cameraRig.height);
    saveView(cameraRig);
  });
  al('sound', () => {
    sound = !sound;
    localStorage.setItem('valley.sound', String(sound));
    e?.sound(sound);
  });
  al('sharpness', () => {
    scale = scale >= 1.5 ? 1 : scale + 0.25;
    e?.sharpness(scale);
  });
  const inTrial = () => !!trial,
    stop = (yes: boolean) => {
      stopped = yes;
      $('main').classList.toggle('stopped', yes);
      keepScreenOn(!yes);
      e?.sound(!yes && sound);
      if (!yes) {
        before = drawn = performance.now();
        peekOut();
      }
    };
  /** AirPods and remotes work here too: pause, camera and speed. Not during a benchmark. */
  let hush = () => {},
    idleState = false;
  const send = (q: 'pause' | 'view' | 'plusSign' | 'menos') => {
    if (trial || !e || moving || !$('.result').hidden) return;
    if (q === 'pause') {
      idleState = !idleState;
      peekOut();
    } else if (q === 'view') {
      $('[data-m=view]').click();
      peekOut();
    } else {
      speed = STROLL[Math.min(STROLL.length - 1, Math.max(0, STROLL.indexOf(speed) + (q === 'plusSign' ? 1 : -1)))]!;
      drawSign();
      peekOut();
    }
  };
  let failed = false;
  const failure = () => {
    failed = true;
    $('.result').hidden = false;
    $('.result').textContent = t('valley.saveFailed');
  };
  let lateCount0 = 0,
    charges0 = 0;
  const extra = () => {
    const lateCount = (e?.world.lateCount ?? 0) - lateCount0;
    return {
      data: {
        route: route?.id,
        lateCount,
        charges: (e?.world.charges ?? 0) - charges0,
        worker: e?.world.inWorker,
        kmh: LOAD,
        ultra: level.ultra,
        sharpness: scale,
      },
      failures: lateCount ? [tn('valley.lateChunks', lateCount)] : [],
    };
  };
  const conclude = () => {
    const p = trial;
    if (!p?.result) return;
    trial = null;
    drawSign();
    stop(true);
    const r = $('.result'),
      create = <K extends keyof HTMLElementTagNameMap>(q: K, content: string) => {
        const o = document.createElement(q);
        o.textContent = content;
        return o;
      };
    const text = create('p', p.result.reasons.slice(0, 3).join('. ') || t('valley.stableMinutes', { minutes })),
      exportTo = create('button', t('valley.export')),
      closeUp = create('button', t('valley.keepInValley'));
    exportTo.className = 'primary';
    exportTo.onclick = () => {
      store.share(p.log.name).catch(() => {
        text.textContent = t('valley.shareFailed');
      });
    };
    closeUp.onclick = () => {
      r.hidden = true;
      stop(false);
    };
    r.replaceChildren(
      create('h2', t(p.result.passes ? 'valley.trialPassed' : 'valley.trialFailed')),
      text,
      create('p', t('valley.savedOnIpad', { summary: p.summary() }).trim()),
      exportTo,
      closeUp,
    );
    r.hidden = false;
  };
  const begin = () => {
    lateCount0 = e?.world.lateCount ?? 0;
    charges0 = e?.world.charges ?? 0;
    trial = new ValleyTest(store, () => readEnvironment(scale), undefined, { ...LOAD_LIMIT, minutes }, extra);
    $('.result').hidden = true;
    drawSign();
  };
  withPrompt($<HTMLButtonElement>('[data-m=exit]'), inTrial, () => t('valley.exit'), goBack);
  withPrompt($<HTMLButtonElement>('[data-m=trial]'), inTrial, testSign, () => {
    if (trial) void trial.end().then(conclude, failure);
    else if (e) void skip(0).then(begin);
  });
  const hiddenOne = () => {
    if (document.hidden) trial?.gap('background');
    else before = drawn = performance.now();
  };
  document.addEventListener('visibilitychange', hiddenOne);
  const lost = () => {
    if (!alive) return;
    if (trial) {
      trial.failNow(t('valley.graphicsCut'));
      void trial.end().then(conclude, failure);
    } else {
      $('.result').hidden = false;
      $('.result').textContent = t('valley.graphicsCutRetry');
    }
  };
  $('.scene').addEventListener('webglcontextlost', lost);
  const heartRate = setInterval(() => {
    const q = $('.intrial');
    q.hidden = !trial;
    if (trial) q.textContent = t('valley.trialRunning', { minute: Math.floor(trial.minutes), minutes });
    void sensors
      .tick()
      .catch(() => {})
      .then(() => trial?.tick())
      .then(() => {
        if (failed) {
          failed = false;
          $('.result').hidden = true;
        }
        if (trial?.finished) conclude();
      }, failure);
  }, 1000);

  const onFrame = (now: number) => {
    if (!alive) return;
    animationId = requestAnimationFrame(onFrame);
    if (stopped || moving || now - drawn < 1000 / FPS - 4) return;
    const ms = now - drawn,
      dt = Math.min(0.1, (now - before) / 1000),
      v = trial ? LOAD : idleState ? 0 : speed;
    drawn = before = now;
    m += (v / 3.6) * dt;
    if (m >= route!.extent) {
      void skip(0);
      return;
    }
    e!.place({
      m,
      kmh: v,
      rpm: v ? 80 : 0,
      dt,
      firstOne: cameraRig.view === 'firstOne',
      drone: cameraRig.view === 'drone' ? cameraRig.height : null,
    });
    const { calls, triangles } = e!.draw();
    trial?.videoFrame(ms, m);
    put('kmh', String(v));
    put('gradient', one(trainerGradient(route!, m)));
    put('km', `${one(m / 1000)} km`);
    const u = trial?.last;
    put(
      'technical',
      (u ? `${t('valley.lastMinute', { p95: u.p95, thermal: u.thermal })} · ` : '') +
        t('valley.technical', {
          ms: ms.toFixed(0),
          calls,
          triangles: Math.round(triangles / 1000),
          chunks: e!.world.chunks,
          pending: e!.world.pending,
        }),
    );
  };
  void (async () => {
    const id = choice.route || (await library.listItems())[0]?.id;
    if (!id) throw new Error(t('valley.noRoute'));
    const isOpen = await library.open(id);
    if (!alive) return;
    route = isOpen.route;
    m = Math.min(Math.max(0, (choice.trial && choice.measure.start) || m), route.extent - 50);
    const newRecord = await createScene($<HTMLCanvasElement>('.scene'), $<HTMLCanvasElement>('.mapView'), route, isOpen.read, {
      level,
      sharpness: scale,
      sound,
      start: m,
      alive: () => alive,
    });
    if (!alive) {
      newRecord.closeUp();
      return;
    }
    e = newRecord;
    waiting('');
    root.firstElementChild!.classList.remove('loading');
    peekOut();
    before = drawn = performance.now();
    animationId = requestAnimationFrame(onFrame);
    hush = listenRemote(send, route.name);
    if (choice.trial) {
      choice.trial = false;
      begin();
    }
    if (import.meta.env.DEV)
      Object.assign(window, {
        __demo: {
          ready: true,
          route,
          stop,
          scene: newRecord,
          async at(x: number, p = false) {
            stopped = true;
            m = x;
            await newRecord.goTo(x);
            for (let i = 0; i < 4; i++) newRecord.place({ m: x, kmh: 25, rpm: 80, dt: 0.03, firstOne: p });
            put('km', `${one(x / 1000)} km`);
            put('gradient', one(trainerGradient(isOpen.route, x)));
            return { ...newRecord.draw(), chunks: newRecord.world.chunks };
          },
        },
      });
  })().catch((x: unknown) => {
    if (alive) waiting(x instanceof Error ? x.message : t('valley.openFailed'));
  });

  return () => {
    alive = false;
    hush();
    keepScreenOn(true);
    cancelAnimationFrame(animationId);
    clearInterval(heartRate);
    clearTimeout(hide);
    document.removeEventListener('visibilitychange', hiddenOne);
    void trial?.end().catch(() => {});
    e?.closeUp();
  };
};
