/** The looks on offer. Their colors and patterns are in themes.css. */
export const THEMES = [
  ['mat', 'Cutting mat'], ['blueprint', 'Blueprint'], ['notebook', 'Notebook'],
  ['cork', 'Corkboard'], ['midnight', 'Midnight'], ['candy', 'Candy'],
] as const;
export type Theme = typeof THEMES[number][0];
export const MODES = ['auto', 'light', 'dark'] as const;
export type Mode = typeof MODES[number];

export const CARDS = ['auto', 'light', 'dark'] as const; // auto: whatever suits the theme
export type Cards = typeof CARDS[number];

const device = () => matchMedia('(prefers-color-scheme: light)');
export const shade = (mode: Mode): 'light' | 'dark' => (mode === 'auto' ? (device().matches ? 'light' : 'dark') : mode);

export function applyLook({ theme, mode, cards }: { theme: Theme; mode: Mode; cards: Cards }) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = shade(mode);
  root.dataset.cards = cards;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--mat').trim());
}
export function watchDevice(changed: () => void) { device().addEventListener('change', changed); }
