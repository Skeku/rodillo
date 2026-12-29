import { t } from '../i18n';
import type { Read, Route } from '../route/route';
import { Quality, preference } from '../metrics/quality';
import { createScene, type SceneView } from './scene';

export type List = { scene: SceneView; drawingArea: HTMLCanvasElement; mapView: HTMLCanvasElement };
/** A scene that is loading or already ready. Whoever holds it releases it; releasing it midway cancels the load. */
export type Request = { id: string; promise: Promise<List>; release(): void };
let saved: Request | null = null;
const interrupted = (l: List) => l.drawingArea.getContext('webgl2')?.isContextLost() ?? false;

export function requestScene(route: Route, read: Read, start: number, create = createScene): Request {
  const drawingArea = document.createElement('canvas'),
    mapView = document.createElement('canvas');
  drawingArea.className = 'scene';
  mapView.className = 'mapView';
  mapView.setAttribute('role', 'img');
  mapView.setAttribute('aria-label', t('valley.minimap'));
  let alive = true,
    finishedOne: SceneView | null = null;
  const promise = create(drawingArea, mapView, route, read, {
    sound: false,
    start,
    level: new Quality(preference()).current,
    alive: () => alive,
  }).then((scene) => {
    if (!alive) {
      scene.closeUp();
      throw new Error('cancelled');
    }
    finishedOne = scene;
    return { scene, drawingArea, mapView };
  });
  promise.catch(() => {});
  return {
    id: route.id,
    promise,
    release() {
      if (!alive) return;
      alive = false;
      finishedOne?.closeUp();
    },
  };
}
/** Setup leaves its scene here for riding, even if still loading: that way there are never two. */
export function lend(p: Request): void {
  release();
  saved = p;
}
/** Picked up by whoever is going to the same route. If it wasn't for them, or the iPad has already cut off its graphics, it's released. */
export async function pickUp(id: string): Promise<Request | null> {
  const p = saved;
  saved = null;
  if (!p) return null;
  if (p.id !== id) {
    p.release();
    return null;
  }
  try {
    if (!interrupted(await p.promise)) return p;
  } catch {
    /* the load failed: it's tried again */
  }
  p.release();
  return null;
}
export function release(): void {
  saved?.release();
  saved = null;
}
