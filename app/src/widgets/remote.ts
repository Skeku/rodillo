/** What can be requested without touching the screen. */
export type Action = 'pause' | 'view' | 'plusSign' | 'menos';
/** A page turner or a Bluetooth remote arrives as a keyboard. Two buttons are enough: forward changes camera and back pauses. */
const KEYSTROKE: Record<string, Action> = {
  ' ': 'pause',
  Enter: 'pause',
  ArrowLeft: 'pause',
  PageUp: 'pause',
  ArrowRight: 'view',
  PageDown: 'view',
  ArrowUp: 'plusSign',
  ArrowDown: 'menos',
};
export const fromKey = (k: string): Action | null => KEYSTROKE[k] ?? null;

type Media = { setActionHandler(a: MediaSessionAction, f: (() => void) | null): void; metadata: MediaMetadata | null };
export const withAirpods = () => localStorage.getItem('remote.airpods') === 'true';
export const saveAirpods = (yes: boolean) => localStorage.setItem('remote.airpods', String(yes));

/** Ten seconds with nothing to hear. iPadOS only sends AirPods taps to the app that is playing sound. */
function silence(): Blob {
  const hz = 8000,
    n = hz * 10,
    d = new DataView(new ArrayBuffer(44 + n * 2)),
    letters = (en: number, t: string) => [...t].forEach((c, i) => d.setUint8(en + i, c.charCodeAt(0)));
  letters(0, 'RIFF');
  d.setUint32(4, 36 + n * 2, true);
  letters(8, 'WAVEfmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, hz, true);
  d.setUint32(28, hz * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  letters(36, 'data');
  d.setUint32(40, n * 2, true);
  return new Blob([d.buffer as ArrayBuffer], { type: 'audio/wav' });
}
/** Listens to keys and, if requested, the AirPods. Returns how to stop doing so. */
export function listenRemote(make: (a: Action) => void, title: string, airpods = withAirpods()): () => void {
  const keystroke = (e: KeyboardEvent) => {
    const a = fromKey(e.key),
      o = e.target instanceof Element ? e.target : null;
    if (!a || e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.veil')) return;
    // Whoever moves by keyboard through the buttons, or through the pause profile, still uses those keys for that.
    if (o?.closest('input, [role=slider]') || ((e.key === ' ' || e.key === 'Enter') && o?.closest('button')?.matches(':focus-visible')))
      return;
    e.preventDefault();
    make(a);
  };
  document.addEventListener('keydown', keystroke);
  const remove = [() => document.removeEventListener('keydown', keystroke)];
  const media = (navigator as { mediaSession?: Media }).mediaSession;
  if (airpods && media) {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession,
      dir = URL.createObjectURL(silence()),
      s = new Audio(dir);
    let alive = true;
    s.loop = true;
    if (session) session.type = 'playback';
    const playSound = () => {
        if (alive && s.paused) void s.play().catch(() => {});
      },
      seen = () => {
        if (!document.hidden) playSound();
      };
    // It always plays, even when paused: if it went silent, the tap to resume would go to another app.
    const f: [MediaSessionAction, () => void][] = [
      [
        'play',
        () => {
          playSound();
          make('pause');
        },
      ],
      [
        'pause',
        () => {
          playSound();
          make('pause');
        },
      ],
      ['nexttrack', () => make('view')],
    ];
    for (const [a, h] of f) media.setActionHandler(a, h);
    if (typeof MediaMetadata !== 'undefined') media.metadata = new MediaMetadata({ title: title, artist: 'Rodillo' });
    playSound();
    document.addEventListener('pointerdown', playSound);
    document.addEventListener('visibilitychange', seen);
    remove.push(() => {
      alive = false;
      for (const [a] of f) media.setActionHandler(a, null);
      media.metadata = null;
      s.pause();
      s.removeAttribute('src');
      URL.revokeObjectURL(dir);
      if (session) session.type = 'ambient';
      document.removeEventListener('pointerdown', playSound);
      document.removeEventListener('visibilitychange', seen);
    });
  }
  return () => remove.forEach((q) => q());
}
