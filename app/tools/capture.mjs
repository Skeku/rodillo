// Takes a picture of a page of the app with the real GPU, through the Chrome DevTools Protocol and with no dependencies.
//   node app/tools/capture.mjs <url> <out.png> [--size=1194x834] [--wait=9000] [--cover=meter,height] [--eval=js] [--lang=es]
// With --record=seconds, <out> is a folder: the frames and `frames.txt`, ready for `ffmpeg -f concat -i frames.txt`.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, ...rest] = process.argv.slice(2);
const option = (k, d) => rest.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const [width, height] = option('size', '1194x834').split('x').map(Number);
const chromePath = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const profile = mkdtempSync(join(tmpdir(), 'capture-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gpu = process.platform === 'darwin' ? ['--use-angle=metal'] : [];
const chrome = spawn(
  chromePath,
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--enable-gpu', '--ignore-gpu-blocklist', ...gpu, `--lang=${option('lang', 'en')}`, `--window-size=${width},${height}`, 'about:blank'],
  { stdio: 'ignore' },
);

/** Hides the interface and the rider and raises the camera over the road. */
const cover = (m, h) => `(async () => {
  const css = document.createElement('style'); css.textContent = '.valley::before, .valley::after, main > :not(canvas.scene) { display: none !important }'; document.head.append(css);
  const { rider, world, cameraRig: c, scene } = window.valley;
  await __demo.at(${m});
  for (let k = 0; k < 400 && world.pending; k++) { rider.place({ m: ${m}, kmh: 0, rpm: 0, dt: 0.03, firstOne: false }); await new Promise((r) => setTimeout(r, 4)); }
  scene.getObjectByName('cyclist').visible = false;
  c.fov = 46; c.updateProjectionMatrix();
  const f = c.getWorldDirection(c.position.clone()).setY(0).normalize();
  c.position.y += ${h}; c.lookAt(c.position.x + f.x * 200, c.position.y - ${h} * 1.6 - 6, c.position.z + f.z * 200); c.updateMatrixWorld();
  rider.draw();
})()`;

try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try {
      port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    } catch {
      /* Chrome is still starting */
    }
  }
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    pending.get(m.id)?.(m);
    if (m.method === 'Runtime.exceptionThrown') console.error('exception:', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.error(`${m.params.type}:`, m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 1500));
  });
  const send = (method, params = {}) => new Promise((r) => (pending.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  const run = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setLocaleOverride', { locale: option('lang', 'en') });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'languages', { get: () => ['${option('lang', 'en')}'] })` });
  await send('Page.navigate', { url });
  await sleep(Number(option('wait', 9000)));
  const c = option('cover');
  if (c) await run(cover(...c.split(',').map(Number)));
  const seconds = Number(option('record', 0));
  const frames = [];
  if (seconds) {
    mkdirSync(out, { recursive: true });
    ws.addEventListener('message', ({ data }) => {
      const m = JSON.parse(data);
      if (m.method !== 'Page.screencastFrame') return;
      frames.push([m.params.metadata.timestamp, m.params.data]);
      void send('Page.screencastFrameAck', { sessionId: m.params.sessionId });
    });
    await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height });
  }
  const e = option('eval');
  if (e) console.log(await run(e));
  if (seconds) {
    await sleep(seconds * 1000);
    await send('Page.stopScreencast');
    frames.sort((a, b) => a[0] - b[0]); // they do not always arrive in order
    frames.forEach(([, jpeg], i) => writeFileSync(join(out, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(jpeg, 'base64')));
    const line = ([time], i) => `file ${String(i).padStart(4, '0')}.jpg\nduration ${((frames[i + 1]?.[0] ?? time + 0.04) - time).toFixed(4)}`;
    writeFileSync(join(out, 'frames.txt'), `ffconcat version 1.0\n${frames.map(line).join('\n')}\n`);
    console.log(`${frames.length} frames in ${(frames.at(-1)[0] - frames[0][0]).toFixed(1)} s`);
  } else {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  }
} finally {
  chrome.kill('SIGKILL');
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
}
