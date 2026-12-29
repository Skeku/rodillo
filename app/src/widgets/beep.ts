let audio: AudioContext | null = null;
/** Two short notes before changing segment. If there's no audio, nothing happens: the alert can also be read. */
export function beep(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const t = audio.currentTime;
    [660, 880].forEach((f, i) => {
      const o = audio!.createOscillator(),
        g = audio!.createGain(),
        t0 = t + i * 0.16;
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
      o.connect(g).connect(audio!.destination);
      o.start(t0);
      o.stop(t0 + 0.16);
    });
  } catch {
    /* no audio */
  }
}
let placedOne: AudioBufferSourceNode | null = null;
/** Plays a sample; the previous one is cut off. */
export function playSound(paint: (hz: number) => Float32Array): void {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient'; // without cutting off any music that's playing
    audio ??= new AudioContext();
    void audio.resume();
    const d = paint(audio.sampleRate),
      b = audio.createBuffer(1, d.length, audio.sampleRate);
    b.getChannelData(0).set(d);
    placedOne?.stop();
    placedOne = audio.createBufferSource();
    placedOne.buffer = b;
    placedOne.connect(audio.destination);
    placedOne.start();
  } catch {
    /* no audio */
  }
}
