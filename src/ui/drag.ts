/**
 * Touch-first drag and drop for blocks.
 * - Pile blocks: pull up to grab (sideways still scrolls). On a wide screen, pull sideways instead.
 * - Stacked blocks: drag the grip, or press and hold anywhere on the block.
 * - Stacked blocks also swipe left to move or delete them, from anywhere on them including the grip.
 * - Pause over the middle of a block or group to snap in beside it.
 */
import { MAX_GROUP } from '../model';
import { closeSwipe, isOpen, swipe, type Swipe } from './swipe';

export type Drop = { kind: 'row'; index: number } | { kind: 'pair'; targetId: string } | { kind: 'tray' };
export interface DropZone {
  stack: HTMLElement; // children with [data-row] are rows; [data-id] are the blocks in them
  scroller: HTMLElement;
  tray: HTMLElement | null; // dropping here cancels or removes
}
interface Options {
  from: 'tray' | 'stack';
  ghost: () => HTMLElement;
  zone: () => DropZone | null;
  canPair: boolean;
  onSnap?: () => void; // clicked into place beside another block, before letting go
  onDrop: (drop: Drop) => void;
  swipe?: Swipe;
}

let dragging = false;
// iOS decides to scroll on touchmove, so once a block is held that has to be blocked here.
document.addEventListener('touchmove', (e) => { if (dragging && e.cancelable) e.preventDefault(); }, { passive: false });

/** The browser may send a click after a drag; swallow it so it doesn't also tap the block. */
function eatClick() {
  const eat = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
  window.addEventListener('click', eat, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', eat, true), 50);
}

/** Laptop layout: the pile is a column beside the stack instead of a strip below it. */
export const isWide = () => matchMedia('(min-width: 900px)').matches;

const HOLD_MS = 260;
const PAIR_MS = 380;

export function draggable(handle: HTMLElement, source: HTMLElement, opt: Options) {
  handle.addEventListener('contextmenu', (e) => e.preventDefault());
  handle.addEventListener('pointerdown', (e) => {
    if (dragging || !e.isPrimary || e.button !== 0 || (e.ctrlKey && e.pointerType === 'mouse')) return;
    const { clientX: x0, clientY: y0, pointerId } = e;
    const touch = e.pointerType !== 'mouse';
    const grip = opt.from === 'stack' && (e.target as Element).closest('.grip');
    let hold = 0;
    const stop = () => {
      clearTimeout(hold);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    const go = (x: number, y: number) => { stop(); begin(source, opt, pointerId, x, y); };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      const dx = Math.abs(m.clientX - x0), dy = Math.abs(m.clientY - y0);
      const left = m.clientX < x0;
      if (opt.swipe && dx > 6 && dx > dy * 1.4 && (left || isOpen(source))) {
        stop();
        dragging = true;
        swipe(source, opt.swipe, pointerId, m.clientX, () => { dragging = false; eatClick(); });
        return;
      }
      if (opt.swipe && dx + dy <= 8) return; // too early to tell a swipe from a drag
      if (!touch || grip) { if (dx + dy > 5) go(m.clientX, m.clientY); }
      else if (opt.from === 'tray') { if (isWide() ? dx > 8 && dx > dy : dy > 8 && dy > dx) go(m.clientX, m.clientY); }
      else if (dx + dy > 10) stop(); // a scroll, not a hold
    };
    if (touch && !grip) hold = window.setTimeout(() => go(x0, y0), HOLD_MS);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  });
}

function begin(source: HTMLElement, opt: Options, pointerId: number, x: number, y: number) {
  const zone = opt.zone();
  if (!zone) return;
  closeSwipe();
  const { stack, scroller, tray } = zone;
  const x0 = x, y0 = y;
  dragging = true;

  const ghost = opt.ghost();
  ghost.classList.add('ghost');
  const fullWidth = `${Math.min(stack.clientWidth * 0.86, 360)}px`;
  ghost.style.width = fullWidth;
  document.body.append(ghost);
  const gap = document.createElement('div');
  gap.className = 'gap';
  gap.style.setProperty('--c', ghost.style.getPropertyValue('--c'));
  source.classList.add('lifted');
  document.body.classList.add('is-dragging');

  let drop: Drop | null = null;
  let index: number | null = null; // where the gap is
  let hover: HTMLElement | null = null; // block being paused over
  let pair: HTMLElement | null = null; // block we are snapped beside
  let timer = 0;
  let moved = false;
  let raf = 0;

  const unhover = () => { clearTimeout(timer); hover = null; };
  // Rows of a group lay out by how many blocks they hold, so keep that count right as blocks come and go.
  const own = source.closest<HTMLElement>('.halves');
  const recount = (group: HTMLElement) => {
    group.dataset.n = String([...group.children].filter((c) => c !== source).length);
  };
  const slot = document.createElement('div');
  slot.className = 'slot';
  if (own) recount(own);

  const unpair = () => {
    pair?.classList.remove('pairing');
    const group = slot.parentElement;
    slot.remove();
    if (group) recount(group);
    ghost.classList.remove('snapped');
    ghost.style.width = fullWidth;
    gap.classList.remove('hushed');
    pair = null;
  };
  const openGap = (n: number, rows: HTMLElement[]) => {
    drop = { kind: 'row', index: n };
    if (n === index && gap.isConnected) return;
    index = n;
    if (n < rows.length) stack.insertBefore(gap, rows[n]);
    else if (rows.length) rows[rows.length - 1].after(gap);
    else stack.prepend(gap);
  };
  /** What a row would be joined at: a lone block's face, or a group's whole group. Null if it is full. */
  const joint = (row: HTMLElement) => {
    const group = row.querySelector<HTMLElement>(':scope > .halves');
    const free = group ? [...group.querySelectorAll<HTMLElement>('[data-id]')].filter((b) => b !== source).length : 1;
    return free < MAX_GROUP ? group ?? row : null;
  };
  const area = (j: HTMLElement) => (j.matches('.halves') ? j : j.querySelector('.face')!).getBoundingClientRect();

  const follow = () => {
    ghost.style.transform = `translate(${x - ghost.offsetWidth / 2}px, ${y - ghost.offsetHeight / 2}px) rotate(-2deg)`;
  };
  /** Clicks the held block into an open slot beside its partners, so you can see it will join them. */
  const snapBeside = (j: HTMLElement) => {
    pair = j;
    gap.classList.add('hushed'); // keeps its height, so the target doesn't jump away
    let to: { left: number; top: number; width: number };
    if (j.matches('.halves')) {
      const mates = [...j.querySelectorAll<HTMLElement>('[data-id]')].filter((b) => b !== source);
      drop = { kind: 'pair', targetId: mates[0].dataset.id! };
      j.append(slot);
      recount(j);
      to = slot.getBoundingClientRect();
    } else {
      drop = { kind: 'pair', targetId: j.dataset.id! };
      j.classList.add('pairing');
      const r = area(j), b = j.getBoundingClientRect();
      const width = b.width / 2 - 2;
      to = { left: b.right - width, top: r.top, width };
    }
    ghost.classList.add('snapped');
    ghost.style.width = `${to.width}px`;
    ghost.style.transform = `translate(${to.left}px, ${to.top}px)`;
    opt.onSnap?.();
  };

  const place = () => {
    const t = tray?.getBoundingClientRect();
    const overTray = !!t && y > t.top && x >= t.left && x <= t.right;
    tray?.classList.toggle('remove', overTray && opt.from === 'stack');
    if (overTray) {
      unhover();
      unpair();
      follow();
      index = null;
      drop = { kind: 'tray' };
      gap.remove();
      return;
    }
    if (pair) {
      const r = area(pair);
      if (y > r.top - 6 && y < r.bottom + 6) return;
      unpair();
    }
    follow();
    const rows = [...stack.querySelectorAll<HTMLElement>(':scope > [data-row]')].filter((r) => r !== source);
    // The middle of a block is neutral: the gap stays put there, so pausing can snap alongside instead.
    for (const [i, row] of rows.entries()) {
      const b = opt.canPair && moved ? joint(row) : null;
      if (!b) continue;
      const r = area(b);
      if (y < r.top + r.height * 0.2 || y > r.bottom - r.height * 0.2) continue;
      if (hover !== b) {
        unhover();
        hover = b;
        timer = window.setTimeout(() => snapBeside(b), PAIR_MS);
      }
      openGap(index ?? i + 1, rows);
      return;
    }
    unhover();
    openGap(rows.filter((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < y; }).length, rows);
  };
  const tick = () => {
    const r = scroller.getBoundingClientRect();
    const edge = 56;
    const speed = y < r.top + edge ? y - (r.top + edge) : y > r.bottom - edge && y < r.bottom ? y - (r.bottom - edge) : 0;
    if (speed && !pair) {
      const before = scroller.scrollTop;
      scroller.scrollTop += speed / 6;
      if (scroller.scrollTop !== before) place();
    }
    raf = requestAnimationFrame(tick);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    x = e.clientX; y = e.clientY;
    if (Math.hypot(x - x0, y - y0) > 8) moved = true;
    place();
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    cancelAnimationFrame(raf);
    unhover();
    unpair();
    if (own) own.dataset.n = String(own.children.length);
    ghost.remove();
    gap.remove();
    tray?.classList.remove('remove');
    source.classList.remove('lifted');
    document.body.classList.remove('is-dragging');
    dragging = false;
    eatClick();
    if (e.type === 'pointerup' && moved && drop) opt.onDrop(drop);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  place();
  raf = requestAnimationFrame(tick);
}
