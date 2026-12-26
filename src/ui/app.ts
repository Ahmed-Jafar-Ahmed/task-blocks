import { sfx } from '../audio';
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import * as m from '../model';
import { data, exportBackup, save, saveFailed, watchOtherWindows } from '../storage';
import { Syncer } from '../sync';
import { applyLook, CARDS, MODES, shade, THEMES, watchDevice } from '../themes';
import { celebrate } from './celebrate';
import { confirmSheet, h, s, sheet, toast } from './dom';
import { draggable, isWide, type Drop, type DropZone } from './drag';
import { rightClick, type Item } from './menu';
import { dictation, micIcon, talkSheet, type Spoken } from './talk';
import { dateInput, dateText, whenField, type When } from './when';

type Tab = 'today' | 'blocks' | 'progress' | 'notes';
type T = m.Has<m.Task>;
const TABS: Tab[] = ['today', 'blocks', 'progress', 'notes'];
const DRAFT = 'taskblocks.draft'; // a note still being written, kept if the app is closed
const ICONS = {
  today: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM8.5 12.2l2.6 2.6 4.6-5.4',
  blocks: 'M4 5h16v5H4zM4 14h9v5H4zM17 14h3v5h-3z',
  progress: 'M5 20v-6M12 20V4M19 20v-10',
  notes: 'M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM9 12h6M9 16h4',
  add: 'M12 5v14M5 12h14',
};
const icon = (k: keyof typeof ICONS) => s('svg', { viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, s('path', { d: ICONS[k] }));

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const ago = (t: number) => (m.sameDay(t, Date.now()) ? 'Today' : m.sameDay(t, new Date().setDate(new Date().getDate() - 1)) ? 'Yesterday' : day(t));
const weekday = (d: number, style: 'short' | 'long' = 'short') => new Date(2024, 0, 7 + d).toLocaleDateString(undefined, { weekday: style }); // 7 Jan 2024 was a Sunday
const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
function repeatText(r: m.Repeat): string {
  if (r.every === 'day' || (r.every === 'week' && r.days.length === 7)) return 'daily';
  if (r.every === 'week') return r.days.join() === '1,2,3,4,5' ? 'weekdays' : WEEK.filter((d) => r.days.includes(d)).map((d) => weekday(d)).join(', ');
  if (r.every === 'gap') return `every ${r.gap} days`;
  return r.every === 'month' ? `monthly, ${nth(r.date)}` : 'repeats';
}
const midText = (on: string) => dateText(on).replace('Tomorrow', 'tomorrow'); // inside a sentence
const scheduled = (t: m.Task) => !!t.repeat && t.repeat.every !== 'any';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** Grows a text box to fit what is in it. Only works once it is on screen. */
const fitBox = (box: HTMLTextAreaElement) => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };

export class App {
  private tab: Tab = 'today';
  private openId: string | null = null; // task showing its quick note and steps
  private range = 7; // days counted in the type chart
  private drawn = new Date().toDateString();
  private late = false; // a redraw is waiting for a drag to end, or for typing a note to stop
  private composer: { el: HTMLElement; box: HTMLTextAreaElement } | null = null;

  private main = h('main');
  private head = h('header', { class: 'top' });
  private dock = h('div', { class: 'dock' });
  private nav = h('nav');
  private sync = new Syncer(data, { changed: () => this.refresh(), saved: () => save(), status: () => this.paintSync() });
  private canSync = !!(SUPABASE_URL && SUPABASE_KEY);

  constructor(private root: HTMLElement) {
    const look = () => applyLook(data.settings);
    look();
    watchDevice(look);
    root.append(this.head, this.main, this.dock, this.nav);
    this.render();
    watchOtherWindows(() => this.refresh());
    matchMedia('(min-width: 900px)').addEventListener('change', () => this.refresh());
    // A new day moves finished tasks off Today.
    const newDay = () => { if (document.visibilityState === 'visible' && this.drawn !== new Date().toDateString()) this.refresh(); };
    document.addEventListener('visibilitychange', newDay);
    setInterval(newDay, 30_000);
    window.addEventListener('pointerup', () => setTimeout(() => { if (this.late) this.refresh(); }, 400));
    window.addEventListener('blur', this.caughtUp); // the app was left with the keyboard still up
    document.addEventListener('keydown', (e) => this.key(e));
    if (this.canSync) void this.sync.start();
  }

  private commit() {
    document.querySelector('.toast.undo')?.remove();
    save();
    if (saveFailed) toast("Couldn't save. Storage may be full.");
    this.render();
    this.sync.soon();
  }
  /** Runs a change that can be undone. */
  private act(text: string, run: () => void) {
    const before = { ...data.recs };
    run();
    const after = { ...data.recs };
    this.commit();
    toast(text, () => { m.revert(data, before, after); this.commit(); });
  }
  /** Redraws for a change from elsewhere, but never under a finger that is moving a block. */
  private refresh() {
    // Redrawing would take the keyboard away from a note being typed, so that waits until the box is left.
    this.late = !!document.querySelector('.is-dragging, .held') || this.typing();
    if (!this.late) this.render();
  }

  /** Typing a note right now: the box has the keyboard and the app is in front. */
  private typing() {
    const at = document.activeElement;
    return !!at && (at === this.composer?.box || at.matches('.quick-note')) && document.hasFocus();
  }
  /** Once typing stops, does the redraw that waited for it. */
  private caughtUp = () => setTimeout(() => { if (this.late && !this.typing()) this.refresh(); }, 0);

  private render() {
    this.drawn = new Date().toDateString();
    const top = this.main.scrollTop;
    const old = this.dock.querySelector('.tiles');
    const scroll = { left: old?.scrollLeft ?? 0, top: old?.scrollTop ?? 0 };
    const focus = document.activeElement?.closest<HTMLElement>('[data-key]')?.dataset.key;
    this.root.dataset.tab = this.tab;
    const view = { today: () => this.today(), blocks: () => this.blocks(), progress: () => this.progress(), notes: () => this.notes() }[this.tab]();
    this.main.replaceChildren(...view);
    this.main.className = this.tab;
    this.main.querySelectorAll<HTMLTextAreaElement>('.quick-note').forEach(fitBox);
    this.main.scrollTop = top;
    this.dock.replaceChildren(...(this.tab === 'today' ? [this.tray()] : []));
    this.dock.querySelector('.tiles')?.scrollTo(scroll);
    this.nav.replaceChildren(
      h('button', { class: 'add', 'data-key': 'add', 'aria-label': 'New task', onclick: () => this.taskSheet(undefined, this.tab === 'today') }, icon('add')),
      ...TABS.map((t) => h('button', { 'data-key': `tab-${t}`, 'aria-current': t === this.tab ? 'page' : null, onclick: () => this.go(t) }, icon(t), h('span', {}, t[0].toUpperCase() + t.slice(1)))));
    if (focus && !document.querySelector('dialog[open]')) document.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    this.paintSync();
  }

  private go(t: Tab) {
    this.tab = t;
    this.render();
    this.main.scrollTop = 0;
  }

  private header(title: string, sub: string, ...right: (Node | null)[]) {
    this.head.replaceChildren(h('div', { class: 'title' }, h('h1', {}, title), h('p', {}, sub)), h('div', { class: 'row' }, h('button', { class: 'sync-note', onclick: () => this.settings() }), ...right,
      h('button', { class: 'icon', 'aria-label': 'Settings', onclick: () => this.settings() }, '⚙︎')));
  }

  /** Only speaks up when something needs attention or is still waiting to upload. */
  private paintSync() {
    const el = this.head.querySelector<HTMLElement>('.sync-note');
    if (!el) return;
    const s = this.sync.status;
    el.textContent = s === 'signed-out' ? 'Sign in to sync' : s === 'offline' ? 'Offline' : s === 'error' ? 'Not synced' : '';
    el.hidden = !el.textContent;
    document.querySelector('.sync-line')?.replaceChildren(this.syncText());
  }
  private syncText() {
    const w = this.sync.waiting;
    const left = w ? ` ${plural(w, 'change')} waiting to upload.` : '';
    switch (this.sync.status) {
      case 'ok': return `Synced as ${this.sync.email}.${left}`;
      case 'syncing': return 'Syncing…';
      case 'offline': return `Offline. Everything still works here.${left}`;
      case 'error': return `Couldn't sync: ${this.sync.detail}${left} Trying again every minute.`;
      default: return '';
    }
  }

  /** Laptop shortcuts. Off while typing or while a sheet is open. */
  private key(e: KeyboardEvent) {
    const at = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || document.querySelector('dialog[open]') || at.matches('input, textarea, select')) return;
    const id = at.closest<HTMLElement>('.stack [data-id]')?.dataset.id;
    const run = (f: () => void) => { e.preventDefault(); f(); };
    if (e.altKey) {
      if (id && e.key === 'ArrowUp') run(() => this.shift(id, -1));
      if (id && e.key === 'ArrowDown') run(() => this.shift(id, 1));
      return;
    }
    if (e.key === 'n' || e.key === 'N') run(() => this.taskSheet());
    else if (e.key === 's' || e.key === 'S') run(() => this.talk());
    else if (TABS[Number(e.key) - 1]) run(() => this.go(TABS[Number(e.key) - 1]));
    else if (id && e.key === ' ' && at.matches('.label')) run(() => this.toggle(id));
    else if (id && (e.key === 'Backspace' || e.key === 'Delete')) run(() => this.putBack([id]));
  }

  /** A task card: a colored spine for its type, and a knob that locks into the card below. */
  private brick(t: { name: string; type: string; steps: unknown[] }, sub: string, ...extra: (Node | null)[]) {
    return h('div', { class: 'brick', '--c': m.typeColor(data, t.type) },
      h('div', { class: 'face' }, h('div', { class: 'label' }, h('b', {}, t.name), h('span', {}, sub)), ...extra));
  }
  private sub(t: T) {
    const done = t.steps.filter((s) => s.done).length;
    return [t.on ? dateText(t.on) : '', m.typeName(data, t.type), t.steps.length ? (done ? `${done}/${t.steps.length} steps` : plural(t.steps.length, 'step')) : '', t.repeat ? repeatText(t.repeat) : ''].filter(Boolean).join(' · ');
  }

  /* ---------------- today ---------------- */

  private today(): Node[] {
    const rows = m.rows(data);
    const all = rows.flat();
    const done = all.filter((t) => t.doneAt !== null).length;
    const now = new Date();
    this.header(now.toLocaleDateString(undefined, { weekday: 'long' }), now.toLocaleDateString(undefined, { month: 'long', day: 'numeric' }),
      all.length ? h('div', { class: 'ring', '--p': done / all.length, role: 'progressbar', 'aria-valuenow': done, 'aria-valuemax': all.length, 'aria-label': 'Tasks done' }, h('span', {}, `${done}/${all.length}`)) : null);
    const last = m.lastNotes(data);
    const yesterday = last && m.sameDay(last.at, new Date().setDate(now.getDate() - 1));
    const notes = last && h('button', { class: 'last-notes plain', 'data-key': 'last-notes', 'aria-label': 'Open notes', onclick: () => this.go('notes') },
      h('b', {}, yesterday ? "Yesterday's notes" : `Notes from ${day(last.at)}`),
      ...last.notes.map((n) => h('p', { class: 'note' }, n.text)));
    const stack = h('div', { class: 'stack' }, ...rows.map((r, i) => this.stackRow(r, i)));
    if (!rows.length) {
      stack.append(h('div', { class: 'empty' }, h('b', {}, 'Nothing stacked yet'),
        h('span', {}, !m.pile(data).length ? 'Add a task to get started.' : isWide() ? 'Drag a card over from the pile, or click it.' : 'Pull a card up from the pile, or tap it.')));
    }
    return notes ? [notes, stack] : [stack];
  }

  /** One row of the stack: a single task, or up to five side by side. */
  private stackRow(r: T[], i: number) {
    const bricks = r.map((t) => this.stacked(t, r));
    const el = r.length === 1 ? bricks[0] : h('div', { class: 'pair' }, h('div', { class: 'halves', 'data-n': r.length }, ...bricks), this.strap(r));
    el.dataset.row = '';
    el.style.zIndex = String(50 - Math.min(i, 49)); // each card's knob sits on top of the one below it
    const open = r.find((t) => t.id === this.openId);
    if (open) el.append(this.details(open));
    return el;
  }
  private grip = () => h('span', { class: 'grip', 'aria-hidden': 'true' }, ...Array.from({ length: 6 }, () => h('i')));

  /** The bar that holds a group together, and the handle for moving all of it at once. */
  private strap(r: T[]) {
    const ids = r.map((t) => t.id);
    const el = h('div', { class: 'strap' }, h('span', {}, `Group of ${r.length}`), this.grip());
    queueMicrotask(() => draggable(el, el.parentElement!, {
      from: 'stack', zone: () => this.zone(), canPair: false, onDrop: (d) => this.drop(ids, d),
      ghost: () => h('div', { class: 'halves', 'data-n': r.length, '--c': m.typeColor(data, r[0].type) }, ...r.map((t) => this.brick(t, m.typeName(data, t.type)))),
      swipe: { name: 'group', actions: [{ label: r.every((t) => t.doneAt !== null) ? 'Clear' : 'Move', run: () => this.moveSheet(ids) }] },
    }));
    rightClick(el, () => [
      { label: r.every((t) => t.doneAt !== null) ? 'Clear from Today' : 'Move group…', run: () => this.moveSheet(ids) },
      { label: 'Split the group', run: () => { m.split(data, ids[0]); this.commit(); } },
    ]);
    return el;
  }

  private stacked(t: T, r: T[]) {
    const done = t.doneAt !== null;
    const check = h('button', { class: 'tick', 'data-key': `tick-${t.id}`, 'aria-pressed': done, 'aria-label': `${t.name} done`, onclick: (e: Event) => { e.stopPropagation(); this.toggle(t.id); } }, '✓');
    const el = this.brick(t, this.sub(t), r.length > 1 ? null : this.grip());
    el.dataset.id = t.id;
    el.classList.toggle('complete', done);
    const face = el.querySelector<HTMLElement>('.face')!;
    const label = face.querySelector<HTMLElement>('.label')!;
    face.prepend(check);
    const tap = () => {
      this.openId = this.openId === t.id ? null : t.id;
      this.render();
    };
    label.tabIndex = 0;
    label.dataset.key = `task-${t.id}`;
    label.setAttribute('role', 'button');
    label.setAttribute('aria-expanded', String(this.openId === t.id));
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter') tap(); });
    face.addEventListener('click', tap);
    draggable(face, el, {
      from: 'stack', canPair: true, zone: () => this.zone(), onSnap: sfx.snap,
      ghost: () => this.brick(t, this.sub(t)),
      onDrop: (d) => this.drop([t.id], d),
      swipe: { name: t.name, actions: [{ label: 'Delete', danger: true, run: () => this.deleteTask(t.id) }, { label: done ? 'Clear' : 'Move', run: () => this.moveSheet([t.id]) }] },
    });
    rightClick(face, () => this.actions(t.id));
    return el;
  }

  private deleteTask(id: string) {
    const t = m.task(data, id);
    if (t) this.act(`${t.name} deleted`, () => m.remove(data, id));
  }

  /** The right-click menu for a task, on Today or in the pile. */
  private actions(id: string): Item[] {
    const t = m.task(data, id);
    if (!t) return [];
    const done = t.doneAt !== null;
    const tomorrow = m.dayFrom(1);
    return [
      t.today ? { label: done ? 'Mark as not done' : 'Mark as done', run: () => this.toggle(id) }
        : { label: 'Put on Today', run: () => { m.place(data, [id]); sfx.snap(); this.commit(); } },
      { label: 'Edit', run: () => { const now = m.task(data, id); if (now) this.taskSheet(now); } },
      !done && t.on !== tomorrow && { label: 'Move to tomorrow', run: () => this.act(`${t.name} moved to tomorrow`, () => m.moveTo(data, [id], tomorrow)) },
      { label: done ? 'Clear from Today' : 'Move to…', run: () => this.moveSheet([id]) },
      { label: 'Delete', danger: true, run: () => this.deleteTask(id) },
    ];
  }

  /** The quick note in an open task. It saves as you type, without a redraw, so the keyboard stays up. */
  private quickNote(t: T) {
    const box = h('textarea', { class: 'text note-box quick-note', 'data-key': `quick-${t.id}`, rows: 1, maxlength: m.MAX_NOTE, placeholder: 'Quick note', 'aria-label': `Quick note for ${t.name}` });
    box.value = t.quick;
    const keep = (text: string) => {
      m.setQuick(data, t.id, text);
      save();
      if (saveFailed) toast("Couldn't save. Storage may be full.");
      this.sync.soon();
    };
    box.addEventListener('input', () => { fitBox(box); keep(box.value); });
    box.addEventListener('blur', () => {
      if (box.isConnected && box.value !== box.value.trim()) { box.value = box.value.trim(); fitBox(box); keep(box.value); }
      this.caughtUp();
    });
    return box;
  }

  /** What an open task shows: its quick note, then its steps. The description is only on the edit sheet. */
  private details(t: T) {
    return h('div', { class: 'logger', '--c': m.typeColor(data, t.type) },
      this.quickNote(t),
      ...t.steps.map((s, i) => h('button', { class: 'step', 'data-key': `step-${t.id}-${i}`, 'aria-pressed': s.done, onclick: () => {
        const finished = m.toggleStep(data, t.id, i);
        this.commit();
        if (finished) this.cheer();
        else if (!s.done) sfx.done();
      } }, h('i', { 'aria-hidden': 'true' }, '✓'), h('span', {}, s.name), s.done && s.at ? h('small', {}, ago(s.at)) : null)),
      h('button', { class: 'btn small', onclick: () => this.taskSheet(m.task(data, t.id)) }, 'Edit task'));
  }

  private toggle(id: string) {
    m.toggle(data, id);
    this.commit();
    if (m.task(data, id)?.doneAt) this.cheer();
  }
  private cheer() {
    const all = m.rows(data).flat();
    if (all.length > 1 && all.every((t) => t.doneAt !== null)) {
      sfx.allDone();
      celebrate('Today is done!', `All ${all.length} tasks finished`);
    } else sfx.done();
  }

  /** Asks which day unfinished tasks should move to. Finished ones in a group stay; if all are finished, they just leave Today. */
  private moveSheet(ids: string[]) {
    const list = ids.flatMap((id) => m.task(data, id) ?? []).filter((t) => t.doneAt === null);
    if (!list.length) return this.putBack(ids);
    this.render(); // the swiped card slides back, in case this is closed without choosing
    const what = list.length > 1 ? plural(list.length, 'task') : list[0].name;
    const move = (on: string | null) => this.act(on ? `${what} moved to ${midText(on)}` : `${what} put back in the pile`, () => m.moveTo(data, list.map((t) => t.id), on));
    sheet(list.length > 1 ? `Move ${what}` : 'Move task', (close) => {
      const pick = (on: string | null) => () => { close(); move(on); };
      const date = dateInput(m.dayFrom(2), () => {});
      return [
        list.length > 1 ? null : h('p', { class: 'muted' }, what),
        h('button', { class: 'btn primary wide', onclick: pick(m.dayFrom(1)) }, 'Tomorrow'),
        h('form', { class: 'move-date', onsubmit: (e: Event) => { e.preventDefault(); pick(date.value)(); } }, date, h('button', { class: 'btn' }, 'Move to date')),
        h('button', { class: 'btn wide', onclick: pick(null) }, list.every(scheduled) ? 'Back to its schedule' : 'Someday'),
      ];
    });
  }
  private putBack(ids: string[]) {
    const list = ids.flatMap((id) => m.task(data, id) ?? []);
    if (!list.length) return;
    const text = list.length > 1 ? 'Group put back in the pile' : list[0].doneAt !== null ? `${list[0].name} cleared from Today` : `${list[0].name} put back in the pile`;
    this.act(text, () => m.putBack(data, ids));
  }
  private drop(ids: string[], d: Drop) {
    if (d.kind === 'tray') return this.putBack(ids);
    if (d.kind === 'row') m.place(data, ids, d.index);
    else m.pairUp(data, ids[0], d.targetId);
    sfx.snap();
    this.commit();
  }
  private shift(id: string, by: number) {
    const rows = m.rows(data);
    const at = rows.findIndex((r) => r.some((t) => t.id === id));
    if (at < 0) return;
    m.place(data, rows[at].map((t) => t.id), Math.max(0, at + by));
    this.commit();
  }
  private zone(): DropZone | null {
    const stack = this.main.querySelector<HTMLElement>('.stack');
    return stack && { stack, scroller: this.main, tray: this.dock.querySelector<HTMLElement>('.tray') };
  }

  /* ---------------- the pile ---------------- */

  private tray() {
    const list = m.pile(data);
    return h('section', { class: 'tray', 'aria-label': 'Pile' },
      h('div', { class: 'tray-top' }, h('b', {}, list.length ? `Pile, ${plural(list.length, 'task')}` : 'Pile'),
        h('button', { class: 'btn small mic', onclick: () => this.talk() }, micIcon(), 'Say it')),
      h('div', { class: 'tiles' }, ...list.map((t) => this.tile(t)), h('button', { class: 'new', onclick: () => this.taskSheet() }, '+ New task')),
      h('div', { class: 'bin' }, 'Drop here to put back'));
  }

  private tile(t: T) {
    const el = this.brick(t, this.sub(t));
    const put = (at?: number, beside?: string) => {
      if (beside) m.pairUp(data, t.id, beside);
      else m.place(data, [t.id], at);
      sfx.snap();
      this.commit();
    };
    const tap = () => { put(); this.main.scrollTo({ top: this.main.scrollHeight, behavior: 'smooth' }); };
    el.classList.add('tile');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `Add ${t.name} to Today`);
    el.addEventListener('click', tap);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') tap(); });
    draggable(el, el, { from: 'tray', canPair: true, ghost: () => this.brick(t, this.sub(t)), zone: () => this.zone(), onSnap: sfx.snap, onDrop: (d) => {
      if (d.kind === 'row') put(d.index);
      else if (d.kind === 'pair') put(undefined, d.targetId);
    } });
    rightClick(el, () => this.actions(t.id));
    return el;
  }

  private talk() {
    talkSheet(({ today, on }: When, items: Spoken[]) => {
      const text = `${plural(items.length, 'task')} added ${today ? 'to Today' : on ? `for ${midText(on)}` : 'to the pile'}`;
      this.act(text, () => {
        for (const x of items) {
          let id = x.existing && m.task(data, x.existing)?.id;
          if (!id) {
            const t = { ...m.newTask(data, x.name), type: x.type };
            m.saveTask(data, t);
            id = t.id;
          }
          if (today) m.place(data, [id]);
          else if (m.task(data, id)?.on !== on) m.moveTo(data, [id], on);
        }
      });
      sfx.snap();
    });
  }

  private blocks(): Node[] {
    const list = m.pile(data);
    this.header('Blocks', list.length ? `${plural(list.length, 'task')} waiting in the pile` : 'The pile is empty');
    if (!list.length) {
      return [h('div', { class: 'empty' }, h('b', {}, 'Nothing waiting'), h('span', {}, 'Tasks for another day wait here until their date. Someday tasks wait until you put them on Today.'),
        h('button', { class: 'btn', onclick: () => this.talk() }, 'Add a few at once'))];
    }
    const out: Node[] = [];
    const set = data.settings;
    const names: Record<m.Sort, string> = { type: 'By type', newest: 'Newest', az: 'A–Z' };
    if (list.length > 1) {
      out.push(h('div', { class: 'seg sort', role: 'group', 'aria-label': 'Sort blocks' }, ...m.SORTS.map((k) =>
        h('button', { 'aria-pressed': set.sort === k, onclick: () => { set.sort = k; this.commit(); } }, names[k]))));
    }
    const shelf = (l: T[]) => h('div', { class: 'shelf' }, ...l.map((t) => {
      const el = h('button', { class: 'plain', 'data-key': `task-${t.id}`, 'aria-label': `Edit ${t.name}`, onclick: () => this.taskSheet(t) }, this.brick(t, this.sub(t)));
      rightClick(el, () => this.actions(t.id));
      return el;
    }));
    const dated = list.filter((t) => t.on);
    const rest = list.filter((t) => !t.on);
    if (dated.length) out.push(h('h2', { '--c': 'var(--accent-text)' }, 'Coming up'), shelf(dated));
    if (!rest.length) return out;
    if (set.sort !== 'type') {
      if (dated.length) out.push(h('h2', { '--c': 'var(--muted)' }, 'No date'));
      out.push(shelf(rest));
    }
    else {
      const groups = new Map<string, T[]>();
      for (const t of rest) {
        const name = m.typeName(data, t.type);
        groups.set(name, [...(groups.get(name) ?? []), t]);
      }
      for (const [name, l] of groups) out.push(h('h2', { '--c': m.typeColor(data, l[0].type) }, name), shelf(l));
    }
    return out;
  }

  private taskSheet(old?: T, forToday = old?.today ?? false) {
    const t: T = old ? structuredClone(old) : m.newTask(data);
    const w: When = { today: forToday, on: t.on };
    const kinds = m.types(data);
    const preview = h('div', { class: 'preview' });
    const paint = () => preview.replaceChildren(this.brick({ ...t, name: t.name || 'New task' }, this.sub(t)));
    const name = h('input', { class: 'text', maxlength: 120, value: t.name, placeholder: 'Task name', 'aria-label': 'Task name', enterkeyhint: 'done' });
    name.addEventListener('input', () => { t.name = name.value.trim(); paint(); });
    const note = h('textarea', { class: 'text note-box', rows: 2, maxlength: m.MAX_NOTE, placeholder: 'Description (optional)', 'aria-label': 'Description' });
    note.value = t.note;
    note.addEventListener('input', () => { t.note = note.value; fitBox(note); });
    const quick = h('textarea', { class: 'text note-box', rows: 1, maxlength: m.MAX_NOTE, placeholder: 'Quick note', 'aria-label': 'Quick note' });
    quick.value = t.quick;
    quick.addEventListener('input', () => { t.quick = quick.value; fitBox(quick); });
    const choose = (options: [string, () => boolean, () => void, string?][], label: string, cls: string) => {
      const buttons = options.map(([text, , set, c]) => h('button', { type: 'button', '--c': c, onclick: () => { set(); show(); paint(); } }, text));
      const show = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][1]())));
      show();
      return h('div', { class: cls, role: 'group', 'aria-label': label }, ...buttons);
    };
    const steps = h('div', { class: 'steps' });
    const paintSteps = (focus = -1) => {
      steps.replaceChildren(...t.steps.map((s, i) => {
        const input = h('input', { class: 'text', value: s.name, maxlength: 120, placeholder: `Step ${i + 1}`, 'aria-label': `Step ${i + 1}` });
        input.addEventListener('input', () => { s.name = input.value; });
        input.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' || !input.value.trim() || t.steps.length >= m.MAX_STEPS) return;
          e.preventDefault(); // Enter goes on to the next step
          t.steps.splice(i + 1, 0, { name: '', done: false, at: null });
          paintSteps(i + 1);
        });
        return h('div', { class: 'pick' }, input, s.done ? h('small', {}, s.at ? `✓ ${ago(s.at)}` : '✓ Done') : null, h('button', { type: 'button', class: 'icon', 'aria-label': `Remove step ${i + 1}`, onclick: () => { t.steps.splice(i, 1); paintSteps(); } }, '✕'));
      }), ...(t.steps.length < m.MAX_STEPS ? [h('button', { type: 'button', class: 'btn small', onclick: () => { t.steps.push({ name: '', done: false, at: null }); paintSteps(t.steps.length - 1); } }, t.steps.length ? '+ Step' : '+ Add steps')] : []));
      if (focus >= 0) steps.querySelectorAll('input')[focus]?.focus();
      paint();
    };
    paintSteps();

    const when = whenField(w, () => { t.on = w.on; paint(); }, () => (scheduled(t) ? 'On schedule' : 'Someday'));
    const repeat = h('div', { class: 'repeat' });
    const paintRepeat = () => {
      const r = t.repeat;
      const set = (every: m.Repeat['every']) => () => {
        const x = new Date();
        t.repeat = { every, gap: r?.gap ?? 2, days: r?.days.length ? r.days : [x.getDay()], date: r?.every === 'month' ? r.date : x.getDate() };
        paintRepeat();
      };
      const date = h('select', { 'aria-label': 'Day of the month', onchange: () => { r!.date = Number(date.value); paintRepeat(); } },
        ...Array.from({ length: 31 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === r?.date }, `On the ${nth(i + 1)}`)));
      const gap = h('select', { 'aria-label': 'Number of days', onchange: () => { r!.gap = Number(gap.value); paintRepeat(); } },
        ...Array.from({ length: m.MAX_GAP - 1 }, (_, i) => h('option', { value: i + 2, selected: i + 2 === r?.gap }, `Every ${i + 2} days`)));
      repeat.replaceChildren(...[
        choose([['Just once', () => !r, () => { t.repeat = null; paintRepeat(); }], ['Repeats', () => !!r, r ? () => {} : set('day')]], 'Repeat', 'seg'),
        r && choose([['Daily', () => r.every === 'day', set('day')], ['Every few days', () => r.every === 'gap', set('gap')], ['Weekly', () => r.every === 'week', set('week')], ['Monthly', () => r.every === 'month', set('month')], ['Any time', () => r.every === 'any', set('any')]], 'How often', 'often'),
        r?.every === 'week' ? h('div', { class: 'week', role: 'group', 'aria-label': 'Days' }, ...WEEK.map((d) => h('button', {
          type: 'button', 'aria-pressed': r.days.includes(d), 'aria-label': weekday(d, 'long'), onclick: () => {
            const days = r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort();
            if (days.length) r.days = days; // at least one day stays picked
            paintRepeat();
          } }, weekday(d)))) : null,
        r?.every === 'gap' ? gap : null,
        r?.every === 'month' ? date : null,
        r && h('p', { class: 'muted' }, r.every === 'any' ? 'Goes back to the pile the day after you finish it.'
          : r.every === 'gap' ? `Shows up on Today by itself ${r.gap} days after you last finished it, and waits there until you finish it.`
          : `Shows up on Today by itself${r.every === 'day' ? ' every day' : r.every === 'week' ? ' on these days' : r.date > 28 ? ', or on the last day of shorter months' : ' on that day'}, and waits there until you finish it.`),
      ].filter((x) => !!x));
      when.paint();
      paint();
    };
    paintRepeat();
    const row = old?.today ? m.rowOf(data, old.id) : [];
    const below = row.length && row.length < m.MAX_GROUP ? m.rows(data)[m.rows(data).findIndex((r) => r.some((x) => x.id === old!.id)) + 1] : undefined;

    const d = sheet(old ? 'Edit task' : 'New task', (close) => [
      h('form', { onsubmit: (e: Event) => {
        e.preventDefault();
        if (!t.name) return name.focus();
        // Take placement and ticks from now, in case another device changed them while this was open.
        const now = old && m.task(data, t.id);
        const steps = t.steps.map((s) => ({ ...s, name: s.name.trim() })).filter((s) => s.name);
        const since = now && JSON.stringify(now.repeat) === JSON.stringify(t.repeat) ? now.since : Date.now(); // a new schedule starts from its next day
        m.saveTask(data, now ? { ...now, name: t.name, type: t.type, note: t.note.trim(), quick: t.quick.trim(), repeat: t.repeat, since, steps } : { ...t, note: t.note.trim(), steps });
        if (w.today !== (now?.today ?? false) || (!w.today && w.on !== (now ? now.on : t.on))) { if (w.today) m.place(data, [t.id]); else m.moveTo(data, [t.id], w.on); }
        data.settings.lastType = t.type;
        close();
        this.commit();
      } },
        preview, name, note,
        kinds.length ? choose(kinds.map((k) => [k.name, () => t.type === k.id, () => { t.type = k.id; }, m.COLORS[k.color]]), 'Type', 'chips') : null,
        when.el,
        old ? quick : null, // the pile has no other place to see it
        steps,
        repeat,
        row.length > 1 ? h('button', { type: 'button', class: 'btn wide', onclick: () => { m.split(data, t.id); close(); this.commit(); } }, 'Split the group') : null,
        below?.length === 1 ? h('button', { type: 'button', class: 'btn wide', onclick: () => { m.pairUp(data, below[0].id, t.id); sfx.snap(); close(); this.commit(); } }, `Group with ${below[0].name}`) : null,
        h('div', { class: 'row' },
          old ? h('button', { type: 'button', class: 'btn danger', onclick: () => { close(); this.act(`${old.name} deleted`, () => m.remove(data, old.id)); } }, 'Delete') : null,
          h('button', { class: 'btn primary grow' }, old ? 'Save' : 'Add task'))),
    ]);
    fitBox(note); // only measurable once it is on screen
    if (old) fitBox(quick);
    if (!old) d.querySelector<HTMLInputElement>('input.text')?.focus();
    else (document.activeElement as HTMLElement | null)?.blur(); // don't pop the keyboard up when editing
  }

  /* ---------------- notes ---------------- */

  private notes(): Node[] {
    const days = m.noteDays(data);
    const n = days.reduce((k, x) => k + x.notes.length, 0);
    this.header('Notes', n ? plural(n, 'note') : 'What you are thinking or planning');
    const out: Node[] = [this.compose()];
    requestAnimationFrame(() => this.composer && fitBox(this.composer.box));
    if (!days.length) {
      out.push(h('div', { class: 'empty' }, h('b', {}, 'No notes yet'), h('span', {}, "Write or say what's on your mind. The last day's notes also show at the top of Today.")));
      return out;
    }
    for (const x of days) {
      out.push(h('h2', {}, ago(x.at)), h('div', { class: 'notes' }, ...x.notes.map((note) =>
        h('button', { class: 'note-card', 'data-key': `note-${note.id}`, 'aria-label': `Edit note from ${clock(note.made)}`, onclick: () => this.noteSheet(note) },
          h('p', { class: 'note' }, note.text), h('small', {}, clock(note.made))))));
    }
    return out;
  }

  /** The box for a new note. Made once and kept, so a draft and a running dictation survive redraws. */
  private compose() {
    if (this.composer) return this.composer.el;
    const box = h('textarea', { class: 'text note-box', rows: 3, maxlength: m.MAX_NOTE, placeholder: "What's on your mind? Plans for the next while…", 'aria-label': 'New note' });
    try { box.value = localStorage.getItem(DRAFT) ?? ''; } catch { /* storage unavailable */ }
    const go = h('button', { class: 'btn primary' }, 'Save note');
    const changed = () => {
      fitBox(box);
      go.disabled = !box.value.trim();
      try { localStorage.setItem(DRAFT, box.value); } catch { /* storage unavailable */ }
    };
    const mic = dictation(box, changed);
    const form = h('form', { class: 'panel compose', onsubmit: (e: Event) => {
      e.preventDefault();
      mic.stop();
      const text = box.value.trim();
      if (!text) return box.focus();
      m.saveNote(data, m.newNote(text));
      box.value = '';
      changed();
      box.blur();
      this.commit();
      toast('Note saved');
    } }, box, h('div', { class: 'row' }, mic.button, mic.status, go));
    box.addEventListener('input', changed);
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } });
    box.addEventListener('blur', this.caughtUp);
    go.disabled = !box.value.trim();
    this.composer = { el: form, box };
    return form;
  }

  private noteSheet(note: m.Has<m.Note>) {
    const box = h('textarea', { class: 'text note-box', rows: 3, maxlength: m.MAX_NOTE, 'aria-label': 'Note' });
    box.value = note.text;
    box.addEventListener('input', () => fitBox(box));
    const mic = dictation(box, () => fitBox(box));
    const d = sheet('Edit note', (close) => [
      h('p', { class: 'muted' }, `${ago(note.made)}, ${clock(note.made)}`),
      h('form', { onsubmit: (e: Event) => {
        e.preventDefault();
        const text = box.value.trim();
        if (!text) return box.focus();
        const now = m.notes(data).find((x) => x.id === note.id) ?? note; // in case another device changed it meanwhile
        if (text !== now.text) m.saveNote(data, { ...now, text });
        close();
        this.commit();
      } }, box, h('div', { class: 'row' }, mic.button, mic.status),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn danger', onclick: () => { close(); this.act('Note deleted', () => m.remove(data, note.id)); } }, 'Delete'),
          h('button', { class: 'btn primary grow' }, 'Save'))),
    ]);
    d.addEventListener('close', mic.stop);
    fitBox(box);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /* ---------------- progress ---------------- */

  private progress(): Node[] {
    const st = m.stats(data);
    this.header('Progress', `${plural(st.total, 'task')} finished so far`);
    const tile = (n: number, label: string) => h('div', {}, h('b', {}, n), h('span', {}, label));
    const out: Node[] = [h('div', { class: 'stats' }, tile(st.today, 'today'), tile(st.week, 'this week'), tile(st.streak, 'day streak'))];
    if (!st.total) {
      out.push(h('div', { class: 'empty' }, h('b', {}, 'Nothing finished yet'), h('span', {}, 'Tick off a task and it shows up here.')));
      return out;
    }
    const list = m.byType(data, this.range);
    const most = Math.max(1, ...list.map((x) => x.n));
    const total = list.reduce((n, x) => n + x.n, 0);
    out.push(h('div', { class: 'panels' },
      h('section', { class: 'panel' }, h('h2', {}, 'What you finished'),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, ...[7, 30, 90].map((n) => h('button', { 'aria-pressed': this.range === n, onclick: () => { this.range = n; this.render(); } }, `${n} days`))),
        h('p', { class: 'muted' }, `${plural(total, 'task')} in the last ${this.range} days`),
        h('ul', { class: 'bars' }, ...list.map((x) => h('li', { '--c': m.typeColor(data, x.id) },
          h('span', {}, m.typeName(data, x.id)), h('i', { 'aria-hidden': 'true', '--p': x.n / most }), h('b', {}, x.n))))),
      this.daysGrid()));
    const shown = m.history(data, 60);
    out.push(h('h2', {}, 'History'), h('div', { class: 'panels' }, ...shown.map((x) => h('details', { class: 'panel' },
      h('summary', {}, h('b', {}, day(x.at)), h('span', {}, plural(x.done.length, 'task'))),
      h('ul', { class: 'done-list' }, ...x.done.map((l) => h('li', { '--c': m.typeColor(data, l.type) }, h('span', {}, l.name), h('small', {}, m.typeName(data, l.type)))))))));
    return out;
  }

  /** One box per day, a column per week: deeper purple the more you finished. Tap a box to see which day it is. */
  private daysGrid() {
    const weeks = 16;
    const days = m.calendar(data, weeks);
    const n = days.filter((x) => x.n).length;
    const top = Math.max(...days.map((x) => x.n ?? 0));
    const now = Date.now();
    const note = h('p', { class: 'muted', role: 'status' }, `${plural(n, 'day')} in the last ${weeks} weeks`);
    const boxes = days.map((x) => h('i', { class: `${x.n === null ? 'ahead' : x.n ? `went w${Math.ceil((x.n / top) * 3)}` : ''}${m.sameDay(x.at, now) ? ' now' : ''}` }));
    const grid = h('div', { class: 'boxes', role: 'img', 'aria-label': `Days you finished something: ${n} in the last ${weeks} weeks`, onclick: (e: Event) => {
      const i = boxes.indexOf(e.target as HTMLElement);
      const x = days[i];
      if (!x || x.n === null) return;
      boxes.forEach((b, k) => b.classList.toggle('on', k === i));
      note.textContent = `${day(x.at)}: ${x.n ? plural(x.n, 'task') : 'nothing finished'}`;
    } }, ...boxes);
    // Name a month above the week it starts in, unless that would crowd the name before it.
    let last = -3;
    const months = Array.from({ length: weeks }, (_, w) => {
      const first = days.slice(w * 7, w * 7 + 7).find((x) => new Date(x.at).getDate() === 1) ?? (w === 0 ? days[0] : null);
      if (!first || w - last < 2) return h('span');
      last = w;
      return h('span', {}, new Date(first.at).toLocaleDateString(undefined, { month: 'short' }));
    });
    return h('section', { class: 'panel days' }, h('h2', {}, 'Days you finished something'), note,
      h('div', { class: 'months', 'aria-hidden': 'true' }, ...months),
      h('div', { class: 'weekdays', 'aria-hidden': 'true' }, ...['M', '', 'W', '', 'F', '', 'S'].map((x) => h('span', {}, x))),
      grid);
  }

  /* ---------------- settings ---------------- */

  private settings() {
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    const d = sheet('Settings', (close) => {
      const again = () => { close(); this.settings(); };
      const set = data.settings;
      return [
        ...this.syncFields(again),
        h('h2', {}, 'Look'),
        ...this.lookFields(),
        h('h2', {}, 'Types'),
        h('div', { class: 'types' }, ...m.types(data).map((t) => h('button', { class: 'type', '--c': m.COLORS[t.color], 'aria-label': `Edit ${t.name}`, onclick: () => { close(); this.typeSheet(t); } }, t.name)),
          h('button', { class: 'type add', onclick: () => { close(); this.typeSheet(); } }, '+ New type')),
        h('h2', {}, 'Sound'),
        h('div', { class: 'seg' }, ...([['On', true], ['Off', false]] as const).map(([text, on]) =>
          h('button', { 'aria-pressed': set.sound === on, onclick: () => { set.sound = on; this.commit(); again(); } }, text))),
        h('h2', {}, 'Backup'),
        h('p', { class: 'muted' }, 'Saves all your tasks and history to a file you keep.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => void exportBackup() }, 'Export my tasks'),
          h('button', { class: 'btn', onclick: () => file.click() }, 'Import')),
        file,
        isWide() ? h('h2', {}, 'Keyboard') : null,
        isWide() ? h('dl', { class: 'keys' }, ...([['N', 'New task'], ['S', 'Say or type several'], ['1 2 3 4', 'Today, Blocks, Progress, Notes'], ['⌘ Enter', 'Save a note'], ['Tab', 'Go through your blocks'],
          ['Space', 'Tick off the selected block'], ['Enter', 'Open it'], ['⌥ ↑ ↓', 'Move it'], ['Delete', 'Put it back in the pile'], ['Right-click', 'Move, edit or delete a task']]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
      ];
    });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      try {
        const next = m.parse(JSON.parse(await f.text()));
        d.close();
        confirmSheet('Replace everything?', `The backup has ${plural(m.tasks(next).length, 'open task')} and ${plural(m.logs(next).length, 'finished one')}. It replaces what's here now${this.sync.email ? ', on all your devices' : ''}.`, 'Replace', () => {
          m.restore(data, next);
          this.commit();
          toast('Backup restored');
        });
      } catch {
        toast("That file isn't a Task Blocks backup");
        file.value = '';
      }
    });
  }

  /** Pick a theme, and whether it is light, dark or follows the device. Kept per device, so phone and laptop can differ. */
  private lookFields(): Node[] {
    const set = data.settings;
    const looks = h('div', { class: 'looks', role: 'group', 'aria-label': 'Theme' });
    const modes = h('div', { class: 'seg', role: 'group', 'aria-label': 'App, light or dark' });
    const cards = h('div', { class: 'seg', role: 'group', 'aria-label': 'Task cards, light or dark' });
    const pick = (change: () => void) => () => {
      change();
      applyLook(set);
      save();
      paint();
    };
    const paint = () => {
      const focus = [...looks.children, ...modes.children, ...cards.children].indexOf(document.activeElement!);
      looks.replaceChildren(...THEMES.map(([id, name]) => h('button', { class: 'look', type: 'button', 'aria-pressed': set.theme === id, onclick: pick(() => { set.theme = id; }) },
        h('span', { class: 'swatch', 'data-theme': id, 'data-mode': shade(set.mode), 'data-cards': set.cards, 'aria-hidden': 'true' }, ...[5, 2].map((c) => h('i', { '--c': m.COLORS[c] })), h('b')),
        h('span', {}, name))));
      modes.replaceChildren(...MODES.map((x) => h('button', { type: 'button', 'aria-pressed': set.mode === x, onclick: pick(() => { set.mode = x; }) }, { auto: 'Auto', light: 'Light', dark: 'Dark' }[x])));
      cards.replaceChildren(...CARDS.map((x) => h('button', { type: 'button', 'aria-pressed': set.cards === x, onclick: pick(() => { set.cards = x; }) }, { auto: 'Auto', light: 'Light', dark: 'Dark' }[x])));
      ([...looks.children, ...modes.children, ...cards.children][focus] as HTMLElement | undefined)?.focus();
    };
    paint();
    return [looks, h('div', { class: 'look-row' }, h('span', {}, 'App'), modes), h('div', { class: 'look-row' }, h('span', {}, 'Tasks'), cards),
      h('p', { class: 'muted' }, 'Auto follows your device for the app, and the theme for tasks. Each device keeps its own look.')];
  }

  private syncFields(again: () => void): Node[] {
    const title = h('h2', {}, 'Sync');
    if (!this.canSync) return [title, h('p', { class: 'muted' }, "Sync isn't connected yet, so tasks stay on this device. The README has the steps.")];
    if (this.sync.status !== 'signed-out') {
      return [title, h('p', { class: 'muted sync-line', role: 'status' }, this.syncText()),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => void this.sync.run() }, 'Sync now'),
          h('button', { class: 'btn', onclick: async () => { await this.sync.signOut(); again(); } }, 'Sign out'))];
    }
    const email = h('input', { class: 'text', type: 'email', name: 'email', autocomplete: 'username', placeholder: 'Email', 'aria-label': 'Email', required: true });
    const pass = h('input', { class: 'text', type: 'password', name: 'password', autocomplete: 'current-password', placeholder: 'Password', 'aria-label': 'Password', required: true });
    const note = h('p', { class: 'problem', role: 'alert' });
    const go = h('button', { class: 'btn primary wide' }, 'Sign in');
    return [title, h('p', { class: 'muted' }, 'Sign in on each device to see the same tasks everywhere.'),
      h('form', { onsubmit: async (e: Event) => {
        e.preventDefault();
        go.disabled = true;
        note.textContent = '';
        try {
          await this.sync.signIn(email.value.trim(), pass.value);
          document.querySelector<HTMLDialogElement>('dialog')?.close();
          toast('Signed in. Your tasks now sync.');
        } catch (err) {
          note.textContent = (err as Error).message;
          go.disabled = false;
        }
      } }, email, pass, note, go)];
  }

  private typeSheet(old?: m.Has<m.TaskType>) {
    const all = m.types(data);
    const t = old ? { ...old } : { id: m.uid(), name: '', color: m.COLORS.findIndex((_, i) => !all.some((x) => x.color === i)), order: (all[all.length - 1]?.order ?? 0) + 1 };
    if (t.color < 0) t.color = 0;
    const name = h('input', { class: 'text', maxlength: 30, value: t.name, placeholder: 'Type name', 'aria-label': 'Type name', enterkeyhint: 'done' });
    const colors = h('div', { class: 'colors', role: 'group', 'aria-label': 'Color' }, ...m.COLORS.map((c, i) =>
      h('button', { type: 'button', '--c': c, 'aria-label': `Color ${i + 1}`, 'aria-pressed': i === t.color, onclick: () => {
        t.color = i;
        [...colors.children].forEach((x, k) => x.setAttribute('aria-pressed', String(k === i)));
      } })));
    const d = sheet(old ? 'Edit type' : 'New type', (close) => [
      h('form', { onsubmit: (e: Event) => {
        e.preventDefault();
        t.name = name.value.trim();
        if (!t.name) return name.focus();
        m.saveType(data, t);
        close();
        this.commit();
      } }, name, colors,
        h('div', { class: 'row' },
          old ? h('button', { type: 'button', class: 'btn danger', onclick: () => { close(); this.act(`${old.name} deleted. Its tasks stay, without a type.`, () => m.remove(data, old.id)); } }, 'Delete') : null,
          h('button', { class: 'btn primary grow' }, 'Save type'))),
    ]);
    if (!old) d.querySelector<HTMLInputElement>('input.text')?.focus();
  }
}
