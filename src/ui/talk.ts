import * as m from '../model';
import { data } from '../storage';
import { understand, type Heard } from '../voice';
import { h, s, sheet } from './dom';
import { whenField, type When } from './when';

const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
const BLOCKED = 'taskblocks.nospeech'; // set once listening fails here, so the keyboard opens straight away next time

export function micIcon(): Node {
  return s('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' },
    s('rect', { x: 9, y: 3, width: 6, height: 11, rx: 3, fill: 'currentColor' }), s('path', { d: 'M5 11a7 7 0 0 0 14 0M12 18v3' }));
}

export interface Spoken { name: string; type: string; existing: string | null }
interface Row { heard: Heard; name: string; type: string; gone: boolean }

/** Say or type several tasks, check the preview, then confirm. Nothing changes until then. */
export function talkSheet(apply: (when: When, items: Spoken[]) => void) {
  let rows: Row[] = [];
  const w: When = { today: true, on: null };
  const when = whenField(w);
  let rec: any = null;
  let removed: Row | null = null;
  const kinds = m.types(data);
  const first = m.newTask(data).type;

  const status = h('p', { class: 'muted', role: 'status' });
  const box = h('textarea', { class: 'text', rows: 2, 'aria-label': 'Your tasks', placeholder: 'Email my professor, finish the lab report for school' });
  const listen = h('button', { type: 'button', class: 'btn small mic', onclick: () => (rec ? rec.stop() : start()) });
  const list = h('div', { class: 'heard' });
  const foot = h('div', {});

  const read = () => {
    fit();
    const old = rows; // lines that still say the same thing keep what you changed on them
    rows = understand(box.value, kinds, m.pile(data)).map((x) =>
      old.find((r) => r.heard.name === x.name && r.heard.type === x.type)
      ?? { heard: x, name: x.name, type: x.type ?? first, gone: false });
    paint();
  };
  const rowView = (r: Row) => {
    const t = r.heard.existing ? m.task(data, r.heard.existing) : undefined;
    const cross = h('button', { type: 'button', class: 'icon', 'aria-label': `Remove ${r.name}`, onclick: () => { r.gone = true; removed = r; paint(); } }, '✕');
    const el = h('div', { class: 'heard-row', '--c': m.typeColor(data, t?.type ?? r.type) });
    if (t) {
      el.append(h('div', { class: 'pick' }, h('b', {}, t.name), cross), h('p', { class: 'muted' }, 'Already in your pile'));
      return el;
    }
    const name = h('input', { class: 'text', value: r.name, maxlength: 120, 'aria-label': 'Task name' });
    name.addEventListener('input', () => { r.name = name.value.trim() || r.heard.name; });
    const type = h('select', { 'aria-label': `Type of ${r.name}`, onchange: () => { r.type = type.value; el.style.setProperty('--c', m.typeColor(data, r.type)); } },
      ...kinds.map((k) => h('option', { value: k.id, selected: k.id === r.type }, k.name)));
    el.append(h('div', { class: 'pick' }, name, cross), kinds.length ? type : '');
    return el;
  };
  const paint = () => {
    const use = rows.filter((r) => !r.gone);
    list.replaceChildren(...use.map(rowView));
    const last = removed && rows.includes(removed) ? removed : null;
    foot.replaceChildren(...[
      last ? h('button', { type: 'button', class: 'btn small back', onclick: () => { last.gone = false; removed = null; paint(); } }, `Put back ${last.name}`) : null,
      use.length ? when.el : null,
      h('button', { type: 'button', class: 'btn primary wide', disabled: !use.length, onclick: () => {
        dialog.close();
        apply(w, use.map((r) => ({ name: r.name, type: r.type, existing: r.heard.existing })));
      } }, use.length > 1 ? `Add ${use.length} tasks` : 'Add task'),
    ].filter((x) => x !== null));
  };

  const paintMic = () => {
    listen.hidden = !Recognition;
    listen.classList.toggle('on', !!rec);
    listen.replaceChildren(micIcon(), rec ? 'Stop' : 'Listen');
  };
  const useKeyboard = () => {
    status.textContent = matchMedia('(pointer: coarse)').matches ? 'Tap the box, then the microphone on your keyboard. Or just type.' : 'Type your tasks, separated by commas.';
  };
  function start() {
    if (!Recognition) return;
    let heardSound = false;
    rows = []; // a new recording starts a new list
    paint();
    const r = (rec = new Recognition());
    r.lang = navigator.language;
    r.interimResults = true;
    r.continuous = false;
    const fail = (remember: boolean) => {
      if (rec !== r) return;
      rec = null;
      clearTimeout(timer);
      try { r.abort(); } catch { /* never started */ }
      if (remember) try { localStorage.setItem(BLOCKED, '1'); } catch { /* storage unavailable */ }
      useKeyboard();
      paintMic();
    };
    // Home Screen apps can accept start() and then never listen, so give up if nothing happens.
    const timer = setTimeout(() => { if (!heardSound) fail(true); }, 6000);
    r.onaudiostart = () => {
      heardSound = true;
      try { localStorage.removeItem(BLOCKED); } catch { /* storage unavailable */ }
      if (rec === r) status.textContent = 'Listening…';
    };
    r.onresult = (e: any) => {
      heardSound = true;
      box.value = [...e.results].map((x: any) => x[0].transcript).join(' ').trim();
      read();
    };
    r.onerror = (e: any) => {
      if (e.error === 'no-speech') { status.textContent = "Didn't catch that. Try again, or type it."; return; }
      if (e.error !== 'aborted') fail(e.error === 'service-not-allowed' || e.error === 'not-allowed');
    };
    r.onend = () => {
      clearTimeout(timer);
      if (rec !== r) return;
      rec = null;
      if (box.value) status.textContent = 'Check the list, then add it.';
      paintMic();
    };
    status.textContent = 'Starting…';
    try { r.start(); } catch { fail(true); }
    paintMic();
  }

  const fit = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };
  box.addEventListener('input', read);
  const dialog = sheet('Say your tasks', () => [
    h('p', { class: 'muted' }, 'List them in order. Add “for school” to set a type.'),
    box, h('div', { class: 'row' }, listen, status), list, foot,
  ]);
  dialog.addEventListener('close', () => { const r = rec; rec = null; r?.abort(); });

  paintMic();
  paint();
  let blocked = !Recognition;
  try { blocked ||= localStorage.getItem(BLOCKED) === '1'; } catch { /* storage unavailable */ }
  if (blocked) {
    useKeyboard();
    box.focus();
  } else {
    (document.activeElement as HTMLElement | null)?.blur();
    start();
  }
}

/**
 * A Listen button that speaks into a text box, adding to what is already there.
 * Falls back to the keyboard's dictation key where the browser can't listen.
 */
export function dictation(box: HTMLTextAreaElement, changed: () => void) {
  let rec: any = null;
  const status = h('p', { class: 'muted', role: 'status' });
  const button = h('button', { type: 'button', class: 'btn small mic', onclick: () => (rec ? rec.stop() : start()) });
  const paint = () => {
    let blocked = !Recognition;
    try { blocked ||= localStorage.getItem(BLOCKED) === '1'; } catch { /* storage unavailable */ }
    button.hidden = !Recognition;
    button.classList.toggle('on', !!rec);
    button.replaceChildren(micIcon(), rec ? 'Stop' : 'Listen');
    if (!rec && blocked && !status.textContent) status.textContent = matchMedia('(pointer: coarse)').matches ? 'Or tap the box, then the microphone on your keyboard.' : '';
  };
  function start() {
    let heardSound = false;
    const base = box.value.trimEnd();
    const r = (rec = new Recognition());
    r.lang = navigator.language;
    r.interimResults = true;
    r.continuous = false;
    const stop = (blocked: boolean) => {
      if (rec !== r) return;
      rec = null;
      clearTimeout(timer);
      try { r.abort(); } catch { /* never started */ }
      if (blocked) {
        try { localStorage.setItem(BLOCKED, '1'); } catch { /* storage unavailable */ }
        status.textContent = 'Listening is off here. Tap the box, then the microphone on your keyboard.';
        box.focus();
      }
      paint();
    };
    const timer = setTimeout(() => { if (!heardSound) stop(true); }, 6000);
    r.onaudiostart = () => {
      heardSound = true;
      try { localStorage.removeItem(BLOCKED); } catch { /* storage unavailable */ }
      if (rec === r) status.textContent = 'Listening…';
    };
    r.onresult = (e: any) => {
      heardSound = true;
      const said = [...e.results].map((x: any) => x[0].transcript).join(' ').trim();
      const text = said ? said[0].toUpperCase() + said.slice(1) : '';
      box.value = base && text ? `${base}${/[.!?]$/.test(base) ? ' ' : '. '}${text}` : base || text;
      changed();
    };
    r.onerror = (e: any) => {
      if (e.error === 'no-speech') { status.textContent = "Didn't catch that. Try again, or type it."; return; }
      if (e.error !== 'aborted') stop(e.error === 'service-not-allowed' || e.error === 'not-allowed');
    };
    r.onend = () => {
      clearTimeout(timer);
      if (rec !== r) return;
      rec = null;
      status.textContent = '';
      paint();
    };
    status.textContent = 'Starting…';
    try { r.start(); } catch { stop(true); }
    paint();
  }
  paint();
  return { button, status, stop: () => { const r = rec; rec = null; r?.abort(); paint(); } };
}
