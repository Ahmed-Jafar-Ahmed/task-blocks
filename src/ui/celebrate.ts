import { COLORS } from '../model';
import { h } from './dom';

/** A banner and a burst of falling bricks. Never blocks taps, and skips the bricks under Reduce Motion. */
export function celebrate(title: string, detail: string) {
  document.querySelector('.party')?.remove();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const el = h('div', { class: 'party' },
    ...Array.from({ length: still ? 0 : 36 }, (_, i) => h('i', {
      'aria-hidden': 'true', '--c': COLORS[i % COLORS.length], '--x': `${rand(0, 100)}%`, '--w': `${[16, 26, 36][i % 3]}px`,
      '--turn': `${rand(-540, 540)}deg`, '--drift': `${rand(-50, 50)}px`, '--wait': `${rand(0, 0.5)}s`, '--t': `${rand(1.5, 2.4)}s`,
    })),
    h('div', { class: 'record', role: 'status' }, h('b', {}, title), h('span', {}, detail)));
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}
