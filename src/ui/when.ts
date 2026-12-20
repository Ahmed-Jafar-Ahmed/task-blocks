import * as m from '../model';
import { h } from './dom';

/** When to do a task: today, from a date on, or neither. */
export interface When { today: boolean; on: string | null }

const locale = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export function dateText(on: string): string {
  if (on === m.dayFrom(1)) return 'Tomorrow';
  const [y, mo, d] = on.split('-').map(Number);
  return locale(new Date(y, mo - 1, d).getTime()) + (y === new Date().getFullYear() ? '' : ` ${y}`);
}

/** A date from tomorrow on. Clearing it goes back to the last date. */
export function dateInput(value: string, changed: (on: string) => void) {
  const el = h('input', { class: 'text', type: 'date', min: m.dayFrom(1), value, required: true, 'aria-label': 'Date' });
  el.addEventListener('change', () => {
    if (!el.value) el.value = value;
    else if (el.validity.valid) { value = el.value; changed(value); }
  });
  return el;
}

/** Today, Tomorrow, Pick a date or Someday. `rest` names the last one. */
export function whenField(w: When, changed: () => void = () => {}, rest: () => string = () => 'Someday') {
  const el = h('div', { class: 'when' });
  let picking = !w.today && !!w.on && w.on !== m.dayFrom(1);
  const paint = (focus = -1) => {
    const set = (today: boolean, on: string | null, pick = false) => () => { w.today = today; w.on = on; picking = pick; changed(); };
    const options: [string, boolean, () => void][] = [
      ['Today', w.today, set(true, null)],
      ['Tomorrow', !w.today && !picking && !!w.on, set(false, m.dayFrom(1))],
      ['Pick a date', picking, set(false, picking ? w.on : m.dayFrom(2), true)],
      [rest(), !w.today && !w.on, set(false, null)],
    ];
    el.replaceChildren(
      h('div', { class: 'often', role: 'group', 'aria-label': 'When' }, ...options.map(([text, on, run], i) =>
        h('button', { type: 'button', 'aria-pressed': on, onclick: () => { run(); paint(i); } }, text))),
      ...(picking ? [dateInput(w.on!, (on) => { w.on = on; changed(); })] : []));
    if (focus >= 0) el.querySelectorAll('button')[focus].focus();
  };
  paint();
  return { el, paint: () => paint() };
}
