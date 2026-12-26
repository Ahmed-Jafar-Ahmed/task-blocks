/** Swipe a block left to show its actions, or all the way to run the main one, like notifications on iPhone. */
const OPEN = 88; // width of each button at rest

export interface Action { label: string; danger?: boolean; run: () => void }
export interface Swipe { name: string; actions: Action[] } // the last action is the main one, at the edge of the block

let opened: { row: HTMLElement; close: () => void } | null = null;
let tapped: HTMLElement | null = null; // open row being pressed: a tap there only closes it

document.addEventListener('pointerdown', (e) => {
  tapped = null;
  if (!opened) return;
  const at = e.target as Element;
  if (at.closest('.swipe-acts')) return;
  if (opened.row.contains(at)) tapped = opened.row;
  else opened.close();
}, true);
document.addEventListener('click', (e) => {
  if (!tapped?.contains(e.target as Node)) return;
  e.stopPropagation();
  e.preventDefault();
  tapped = null;
  opened?.close();
}, true);

export const isOpen = (row: HTMLElement) => opened?.row === row;
export const closeSwipe = () => opened?.close();

/** Follows one finger from where the sideways move began. Calls `done` when it lifts. */
export function swipe(row: HTMLElement, { name, actions }: Swipe, pointerId: number, x0: number, done: () => void) {
  const width = row.offsetWidth;
  const rest = Math.min(OPEN * actions.length, width * (actions.length > 1 ? 0.8 : 0.6));
  const from = isOpen(row) ? -rest : 0;
  if (!from) closeSwipe();
  const full = Math.min(width - 4, Math.max(width * 0.55, rest + 24));
  let x = from;

  let bar = row.querySelector<HTMLElement>(':scope > .swipe-acts');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'swipe-acts';
    const logger = row.querySelector<HTMLElement>(':scope > .logger');
    bar.style.height = `${row.offsetHeight - (logger ? logger.offsetHeight - 3 : 0)}px`;
    row.append(bar);
  }
  const acts = bar;
  const slide = (to: number) => { x = to; row.style.setProperty('--slide', `${to}px`); };
  const close = () => {
    if (opened?.row === row) opened = null;
    row.classList.remove('held');
    slide(0);
    setTimeout(() => {
      if (isOpen(row) || row.classList.contains('held')) return;
      acts.remove();
      row.classList.remove('swiping');
    }, 200);
  };
  const main = actions[actions.length - 1];
  const run = (a: Action) => {
    opened = null;
    row.classList.remove('held');
    for (const b of acts.children) b.classList.toggle('chosen', b.textContent === a.label);
    acts.classList.add('full');
    slide(-width);
    setTimeout(a.run, 170);
  };
  acts.replaceChildren(...actions.map((a) => {
    const b = document.createElement('button');
    b.className = `${a.danger ? 'danger' : ''} ${a === main ? 'chosen' : ''}`;
    b.textContent = a.label;
    b.setAttribute('aria-label', `${a.label}: ${name}`);
    b.onclick = (e) => { e.stopPropagation(); run(a); };
    return b;
  }));

  row.classList.add('swiping', 'held');
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    slide(Math.min(0, Math.max(-width, from + e.clientX - x0)));
    acts.classList.toggle('full', -x > full);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    row.classList.remove('held');
    done();
    if (e.type === 'pointerup' && -x > full) run(main);
    else if (e.type === 'pointerup' && -x > rest * 0.5) {
      acts.classList.remove('full');
      slide(-rest);
      opened = { row, close };
    } else close();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
