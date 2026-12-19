/** Swipe a block left to show its action, or all the way to run it, like notifications on iPhone. */
const OPEN = 88; // width of the button at rest

let opened: { row: HTMLElement; close: () => void } | null = null;
let tapped: HTMLElement | null = null; // open row being pressed: a tap there only closes it

document.addEventListener('pointerdown', (e) => {
  tapped = null;
  if (!opened) return;
  const at = e.target as Element;
  if (at.closest('.swipe-del')) return;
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
export function swipe(row: HTMLElement, { name, label, onDelete }: { name: string; label: string; onDelete: () => void }, pointerId: number, x0: number, done: () => void) {
  const width = row.offsetWidth;
  const rest = Math.min(OPEN, width * 0.6);
  const from = isOpen(row) ? -rest : 0;
  if (!from) closeSwipe();
  const full = Math.max(width * 0.55, rest + 24);
  let x = from;

  let button = row.querySelector<HTMLButtonElement>(':scope > .swipe-del');
  if (!button) {
    button = document.createElement('button');
    button.className = 'swipe-del';
    button.textContent = label;
    button.setAttribute('aria-label', `${label}: ${name}`);
    const logger = row.querySelector<HTMLElement>(':scope > .logger');
    button.style.height = `${row.offsetHeight - (logger ? logger.offsetHeight - 3 : 0)}px`;
    row.append(button);
  }
  const del = button;
  const slide = (to: number) => { x = to; row.style.setProperty('--slide', `${to}px`); };
  const close = () => {
    if (opened?.row === row) opened = null;
    row.classList.remove('held');
    slide(0);
    setTimeout(() => {
      if (isOpen(row) || row.classList.contains('held')) return;
      del.remove();
      row.classList.remove('swiping');
    }, 200);
  };
  const remove = () => {
    opened = null;
    row.classList.remove('held');
    del.classList.add('full');
    slide(-width);
    setTimeout(onDelete, 170);
  };
  del.onclick = (e) => { e.stopPropagation(); remove(); };

  row.classList.add('swiping', 'held');
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    slide(Math.min(0, Math.max(-width, from + e.clientX - x0)));
    del.classList.toggle('full', -x > full);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    row.classList.remove('held');
    done();
    if (e.type === 'pointerup' && -x > full) remove();
    else if (e.type === 'pointerup' && -x > rest * 0.5) {
      del.classList.remove('full');
      slide(-rest);
      opened = { row, close };
    } else close();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
