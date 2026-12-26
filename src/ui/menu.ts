/** The right-click menu on a laptop. Touch has swiping instead, so a long press never opens it. */
import { h } from './dom';

export type Item = { label: string; danger?: boolean; run: () => void } | null | false;

let touch = false;
document.addEventListener('pointerdown', (e) => { touch = e.pointerType === 'touch'; }, true);
document.addEventListener('keydown', () => { touch = false; }, true); // the menu key opens it too

export function rightClick(el: HTMLElement, items: () => Item[]) {
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!touch) open(e.clientX, e.clientY, items());
  });
}

function open(x: number, y: number, items: Item[]) {
  document.querySelector<HTMLDialogElement>('dialog.menu')?.close();
  const d = h('dialog', { class: 'menu', 'aria-label': 'Task actions' });
  const buttons = items.filter((i) => !!i).map((i) =>
    h('button', { role: 'menuitem', class: i.danger ? 'danger' : null, onclick: () => { d.close(); i.run(); } }, i.label));
  d.append(h('div', { role: 'menu' }, ...buttons));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('pointerdown', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.target === d) d.close(); });
  d.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + by + buttons.length) % buttons.length].focus();
  });
  document.body.append(d);
  d.showModal();
  // Beside the pointer, but always fully on screen.
  d.style.left = `${Math.max(8, Math.min(x, innerWidth - d.offsetWidth - 8))}px`;
  d.style.top = `${Math.max(8, Math.min(y, innerHeight - d.offsetHeight - 8))}px`;
}
