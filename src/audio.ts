/** Synthesized sounds: no audio files to download or cache. */
import { data } from './storage';

let ctx: AudioContext | null = null;

function tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0) {
  if (!data.settings.sound) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state !== 'running') void ctx.resume();
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  } catch { /* no audio available */ }
}

export const sfx = {
  snap: () => { tone(190, 0.05, 'square', 0.05); tone(420, 0.04, 'triangle', 0.08, 0.025); },
  done: () => tone(660, 0.09, 'triangle', 0.1),
  allDone: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i === 4 ? 0.5 : 0.16, 'triangle', 0.2, i * 0.09)),
};
