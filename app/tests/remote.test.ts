// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { listenRemote, type Action } from '../src/widgets/remote';

let finishedOnes: Action[], closeUp: () => void;
const presses = (key: string, o: EventTarget = document.body, plusSign: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...plusSign });
  o.dispatchEvent(e);
  return e.defaultPrevented;
};
beforeEach(() => {
  finishedOnes = [];
  document.body.innerHTML = '<button>x</button><input><div role="slider"></div>';
});
afterEach(() => {
  closeUp();
  vi.unstubAllGlobals();
});

test('with two buttons you pause and change camera; holding down does not repeat', () => {
  closeUp = listenRemote((a) => finishedOnes.push(a), 'Route', false);
  for (const k of ['PageDown', 'PageUp', 'ArrowRight', 'ArrowLeft', ' ', 'ArrowUp', 'ArrowDown']) expect(presses(k)).toBe(true);
  expect(finishedOnes).toEqual(['view', 'pause', 'view', 'pause', 'pause', 'plusSign', 'menos']);
  presses(' ', document.body, { repeat: true });
  presses('a');
  expect(finishedOnes).toHaveLength(7);
});
test('it does not take keys from a field, the profile on the pause screen or an open question, and goes quiet on close', () => {
  closeUp = listenRemote((a) => finishedOnes.push(a), 'Route', false);
  presses('ArrowRight', document.querySelector('input')!);
  presses('ArrowRight', document.querySelector('[role=slider]')!);
  const v = document.createElement('div');
  v.className = 'veil';
  document.body.append(v);
  presses(' ');
  v.remove();
  closeUp();
  presses(' ');
  expect(finishedOnes).toEqual([]);
});
test('AirPods: one tap pauses or resumes, two change camera, and on exit they are released', () => {
  const spots = new Map<string, (() => void) | null>(),
    audio = {
      paused: true,
      loop: false,
      play: vi.fn(() => {
        audio.paused = false;
        return Promise.resolve();
      }),
      pause: vi.fn(),
      removeAttribute: vi.fn(),
    },
    session = { type: 'ambient' };
  vi.stubGlobal('navigator', {
    mediaSession: { metadata: null, setActionHandler: (a: string, f: () => void) => spots.set(a, f) },
    audioSession: session,
  });
  vi.stubGlobal('Audio', function () {
    return audio;
  });
  vi.stubGlobal('URL', { createObjectURL: () => 'x', revokeObjectURL: () => {} });
  closeUp = listenRemote((a) => finishedOnes.push(a), 'Route', true);
  expect(audio.play).toHaveBeenCalledTimes(1);
  expect(session.type).toBe('playback');
  audio.paused = true;
  spots.get('pause')!();
  spots.get('play')!();
  spots.get('nexttrack')!();
  expect(finishedOnes).toEqual(['pause', 'pause', 'view']);
  expect(audio.play).toHaveBeenCalledTimes(2);
  closeUp();
  expect([...spots.values()]).toEqual([null, null, null]);
  expect(session.type).toBe('ambient');
  expect(audio.pause).toHaveBeenCalled();
});
