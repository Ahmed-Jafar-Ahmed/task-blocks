/**
 * The whole app state and every rule that changes it. No DOM in here, so it is easy to test.
 * Everything that syncs is a record with its own edit time. When two devices changed the same one, the newest edit wins.
 * Records are never changed in place: an edit swaps in a new one, which is what makes undo and sync simple.
 */
import { CARDS, MODES, THEMES, type Cards, type Mode, type Theme } from './themes';

/** When a task comes back. 'any' has no schedule: it just returns to the pile the day after. */
export interface Repeat {
  every: 'day' | 'gap' | 'week' | 'month' | 'any';
  gap: number; // for 'gap': this many days after it was last finished
  days: number[]; // for 'week': 0 = Sunday … 6 = Saturday
  date: number; // for 'month': 1 to 31; short months use their last day
}
export interface Step { name: string; done: boolean; at: number | null } // at = when it was ticked; null if that was before the app kept it
export interface Task {
  name: string;
  type: string; // id of a type
  note: string; // the description, seen only when editing the task; may be empty
  quick: string; // the quick note, seen when the task is opened; may be empty
  steps: Step[];
  repeat: Repeat | null;
  since: number; // the schedule was last dealt with then: only later days can bring the task back
  on: string | null; // a day like 2026-12-22: in the pile until then, then on Today. Its schedule waits meanwhile
  today: boolean;
  pos: number; // order within Today
  pair: string | null; // tasks sharing this id sit side by side
  doneAt: number | null;
  logId: string | null; // the history entry made when it was ticked off
  made: number;
}
export interface TaskType { name: string; color: number; order: number }
/** One finished task. Kept separately, so history survives deleting the task. */
export interface Log { name: string; type: string; task: string; at: number }
/** A free note about what you're thinking or planning. Not tied to a task. */
export interface Note { text: string; made: number }
interface Bodies { task: Task; type: TaskType; log: Log; note: Note }
export type Kind = keyof Bodies;
export type Has<T> = T & { id: string };

export interface Rec<K extends Kind = Kind> {
  id: string;
  kind: K;
  at: number; // when it was last edited; 0 = built in, never edited
  deleted: boolean;
  body: Bodies[K];
}
export interface Data {
  version: 1;
  fields: number; // which record fields the version that wrote this save knew about
  recs: Record<string, Rec>;
  dirty: Record<string, true>; // changed here, not uploaded yet
  cursor: string; // how far this device has read the online copy
  uid: string; // account this device syncs with
  settings: { sound: boolean; sort: Sort; lastType: string; theme: Theme; mode: Mode; cards: Cards }; // per device
}

export const COLORS = ['#f07560', '#f39a45', '#f2c63c', '#6cc174', '#3fb8b0', '#6a9ff0', '#a58ae6', '#e981ae'];
export const NO_COLOR = '#aeb4c0';
export const SORTS = ['type', 'newest', 'az'] as const;
export type Sort = typeof SORTS[number];
/** Raise this when adding a field to a record, so devices read again what an older version of the app left out. */
const FIELDS = 5;
export const MAX_GROUP = 5;
export const MAX_STEPS = 12;
export const MAX_GAP = 30;
export const MAX_NOTE = 2000;

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/** The ids are fixed, so two devices that start separately agree on them. */
const STARTERS: [string, string, number][] = [['type-school', 'School', 5], ['type-research', 'Research', 6], ['type-personal', 'Personal', 3]];

export function fresh(): Data {
  const recs: Data['recs'] = {};
  STARTERS.forEach(([id, name, color], order) => { recs[id] = { id, kind: 'type', at: 0, deleted: false, body: { name, color, order } }; });
  return { version: 1, fields: FIELDS, recs, dirty: {}, cursor: '', uid: '', settings: { sound: true, sort: 'type', lastType: STARTERS[0][0], theme: 'mat', mode: 'auto', cards: 'auto' } };
}

/* ---------- reading and writing records ---------- */

function put<K extends Kind>(d: Data, kind: K, id: string, body: Bodies[K], now: number, deleted = false) {
  // Always later than the version it replaces, even if this device's clock is behind.
  d.recs[id] = { id, kind, at: Math.max(now, (d.recs[id]?.at ?? 0) + 1), deleted, body };
  d.dirty[id] = true;
}
function all<K extends Kind>(d: Data, kind: K): Has<Bodies[K]>[] {
  return Object.values(d.recs).filter((r) => r.kind === kind && !r.deleted).map((r) => ({ ...(r.body as Bodies[K]), id: r.id }));
}
const bare = <T extends { id: string }>({ id: _, ...body }: T) => body;

export function remove(d: Data, id: string, now = Date.now()) {
  const r = d.recs[id];
  if (r && !r.deleted) put(d, r.kind, id, r.body, now, true);
}

/** Puts back whatever changed between two copies of `recs`, except records edited again since. */
export function revert(d: Data, before: Data['recs'], after: Data['recs'], now = Date.now()) {
  for (const id of Object.keys(after)) {
    if (after[id] === before[id] || d.recs[id] !== after[id]) continue;
    const old = before[id] ?? { ...after[id], deleted: true };
    put(d, old.kind, id, old.body, now, old.deleted);
  }
}

/** Takes in records from elsewhere, keeping the newest of each. Returns whether anything changed. */
export function merge(d: Data, recs: Rec[]): boolean {
  let changed = false;
  for (const r of recs) {
    const mine = d.recs[r.id];
    if (mine && r.at < mine.at) continue;
    if (mine && mine.at === r.at && mine.deleted === r.deleted && JSON.stringify(mine.body) === JSON.stringify(r.body)) { delete d.dirty[r.id]; continue; }
    d.recs[r.id] = r;
    delete d.dirty[r.id];
    changed = true;
  }
  return changed;
}

/* ---------- types ---------- */

export const types = (d: Data) => all(d, 'type').sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
export const typeName = (d: Data, id: string) => types(d).find((t) => t.id === id)?.name ?? 'No type';
export const typeColor = (d: Data, id: string) => {
  const t = types(d).find((x) => x.id === id);
  return t ? COLORS[t.color] : NO_COLOR;
};
export function saveType(d: Data, t: Has<TaskType>, now = Date.now()) { put(d, 'type', t.id, bare(t), now); }

/* ---------- tasks ---------- */

export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** Whether a scheduled day has come since the task was last finished, put back or given its schedule. */
function due(t: Task, now: number): boolean {
  const r = t.repeat;
  if (!r || r.every === 'any') return false;
  const from = midnight(t.since);
  if (r.every === 'gap') return midnight(now) >= addDays(from, r.gap);
  for (let day = midnight(now), i = 0; day > from && i < 62; day = addDays(day, -1), i++) {
    const x = new Date(day);
    if (r.every === 'day' || (r.every === 'week' && r.days.includes(x.getDay()))) return true;
    if (r.every === 'month' && x.getDate() === Math.min(r.date, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())) return true;
  }
  return false;
}

/**
 * Every task still around. Finished ones stay until the day is over; then repeating ones are back
 * in the pile and the rest are gone. Dated and scheduled ones are on Today from their day until they are dealt with. This is worked out when reading, so nothing has to run at midnight.
 */
export function tasks(d: Data, now = Date.now()): Has<Task>[] {
  return all(d, 'task').flatMap((t) => {
    if (t.doneAt !== null) {
      if (sameDay(t.doneAt, now)) return [t];
      if (!t.repeat) return [];
      t = { ...t, on: null, today: false, pair: null, doneAt: null, logId: null, steps: t.steps.map((s) => ({ ...s, done: false, at: null })) };
    }
    if (t.today) return [t];
    return [(t.on ? t.on <= dayKey(now) : due(t, now)) ? { ...t, on: null, today: true } : t];
  });
}
export const task = (d: Data, id: string, now = Date.now()) => tasks(d, now).find((t) => t.id === id);

export function newTask(d: Data, name = '', now = Date.now()): Has<Task> {
  const known = types(d);
  const type = known.find((t) => t.id === d.settings.lastType)?.id ?? known[0]?.id ?? '';
  return { id: uid(), name, type, note: '', quick: '', steps: [], repeat: null, since: now, on: null, today: false, pos: 0, pair: null, doneAt: null, logId: null, made: now };
}
export function saveTask(d: Data, t: Has<Task>, now = Date.now()) {
  put(d, 'task', t.id, bare(t), now);
  // Fixing the name or type of something finished today also fixes its history entry.
  const log = t.logId ? d.recs[t.logId] : undefined;
  if (log && !log.deleted) {
    const body = log.body as Log;
    if (body.name !== t.name || body.type !== t.type) put(d, 'log', log.id, { ...body, name: t.name, type: t.type }, now);
  }
}

/** What waits in the pile: dated tasks first, soonest on top, then the rest in the chosen order. */
export function pile(d: Data, now = Date.now()): Has<Task>[] {
  const order = new Map(types(d).map((t, i) => [t.id, i]));
  const list = tasks(d, now).filter((t) => !t.today && t.doneAt === null).sort((a, b) => b.made - a.made || (a.id < b.id ? -1 : 1));
  if (d.settings.sort === 'az') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  if (d.settings.sort === 'type') list.sort((a, b) => (order.get(a.type) ?? 99) - (order.get(b.type) ?? 99));
  return list.sort((a, b) => (a.on ?? '9999-99').localeCompare(b.on ?? '9999-99'));
}

/* ---------- today's stack ---------- */

const byPos = (a: Has<Task>, b: Has<Task>) => a.pos - b.pos || (a.id < b.id ? -1 : 1);

/** Today as rows: a group is a row of two to five, everything else a row of one. */
export function rows(d: Data, now = Date.now()): Has<Task>[][] {
  const out: Has<Task>[][] = [];
  const open = new Map<string, Has<Task>[]>();
  for (const t of tasks(d, now).filter((x) => x.today).sort(byPos)) {
    const row = t.pair ? open.get(t.pair) : undefined;
    if (row && row.length < MAX_GROUP) { row.push(t); continue; }
    const fresh = [t];
    out.push(fresh);
    if (t.pair) open.set(t.pair, fresh);
  }
  return out;
}
export const rowOf = (d: Data, id: string, now = Date.now()) => rows(d, now).find((r) => r.some((t) => t.id === id)) ?? [];

/** Writes the order given, touching only the moved tasks when there is room between their neighbours. */
function arrange(d: Data, flat: Has<Task>[], moved: Has<Task>[], now: number) {
  const at = flat.indexOf(moved[0]);
  const before = flat[at - 1]?.pos ?? (flat[at + moved.length]?.pos ?? 1) - moved.length - 1;
  const after = flat[at + moved.length]?.pos ?? before + moved.length + 1;
  const pos = new Map(flat.map((t) => [t.id, t.pos]));
  moved.forEach((t, i) => pos.set(t.id, before + ((after - before) * (i + 1)) / (moved.length + 1)));
  if (flat.some((t, i) => i > 0 && pos.get(t.id)! - pos.get(flat[i - 1].id)! < 1e-6)) flat.forEach((t, i) => pos.set(t.id, i + 1));
  for (const t of flat) {
    if (moved.includes(t) || pos.get(t.id) !== t.pos) saveTask(d, { ...t, pos: pos.get(t.id)! }, now);
  }
}

/** Puts tasks on Today, or moves them within it. `to` counts rows with the moved ones taken out. */
export function place(d: Data, ids: string[], to = Infinity, now = Date.now()) {
  const pick = ids.flatMap((id) => task(d, id, now) ?? []);
  if (!pick.length) return;
  // Moving a whole group keeps it together; anything less leaves its group.
  const whole = pick.length > 1 && rowOf(d, pick[0].id, now).length === pick.length && pick.every((t) => t.pair && t.pair === pick[0].pair);
  const moved = pick.map((t) => ({ ...t, on: null, today: true, pair: whole ? t.pair : null }));
  const rest = rows(d, now).map((r) => r.filter((t) => !ids.includes(t.id))).filter((r) => r.length);
  rest.splice(to, 0, moved);
  arrange(d, rest.flat(), moved, now);
}

/** Snaps a task in beside another one on Today. Full groups are left alone. */
export function pairUp(d: Data, id: string, targetId: string, now = Date.now()) {
  const it = task(d, id, now);
  const row = rowOf(d, targetId, now).filter((t) => t.id !== id);
  if (!it || !row.length || id === targetId || row.length >= MAX_GROUP) return;
  const pair = row.length > 1 ? row[0].pair! : uid(); // a fresh id, so it can't pull in an old partner
  if (row.length === 1) saveTask(d, { ...row[0], pair }, now);
  const moved = { ...it, on: null, today: true, pair };
  const flat = rows(d, now).flat().filter((t) => t.id !== id);
  flat.splice(flat.findIndex((t) => t.id === row[row.length - 1].id) + 1, 0, moved);
  arrange(d, flat, [moved], now);
}
export function split(d: Data, id: string, now = Date.now()) {
  for (const t of rowOf(d, id, now)) saveTask(d, { ...t, pair: null }, now);
}
export const putBack = (d: Data, ids: string[], now = Date.now()) => moveTo(d, ids, null, now);
/** Moves tasks to the pile, to come up on the day `on` if there is one. */
export function moveTo(d: Data, ids: string[], on: string | null, now = Date.now()) {
  if (on && on <= dayKey(now)) return place(d, ids, undefined, now);
  for (const id of ids) {
    const t = task(d, id, now);
    if (t) saveTask(d, { ...t, on, today: false, pair: null, since: now }, now);
  }
}

const dayKey = (t: number) => {
  const x = new Date(t);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/** The day `n` days from now, as a key that can be compared and saved. */
export const dayFrom = (n: number, now = Date.now()) => dayKey(addDays(now, n));

export function toggle(d: Data, id: string, now = Date.now()) {
  const t = task(d, id, now);
  if (!t) return;
  if (t.doneAt !== null) {
    if (t.logId) remove(d, t.logId, now);
    put(d, 'task', id, bare({ ...t, doneAt: null, logId: null }), now);
    return;
  }
  // One id per task per day, so ticking it on both devices while offline counts once.
  const logId = `${id}.${dayKey(now)}`;
  put(d, 'log', logId, { name: t.name, type: t.type, task: id, at: now }, now);
  put(d, 'task', id, bare({ ...t, doneAt: now, logId, since: now }), now);
}

/** Changes only a task's quick note. */
export function setQuick(d: Data, id: string, text: string, now = Date.now()) {
  const t = task(d, id, now);
  const quick = text.slice(0, MAX_NOTE);
  if (t && t.quick !== quick) saveTask(d, { ...t, quick }, now);
}

/** Ticks a step. Finishing the last one finishes the task; returns true when that happens. */
export function toggleStep(d: Data, id: string, index: number, now = Date.now()): boolean {
  const t = task(d, id, now);
  if (!t?.steps[index]) return false;
  const steps = t.steps.map((s, i) => (i === index ? { ...s, done: !s.done, at: s.done ? null : now } : s));
  saveTask(d, { ...t, steps }, now);
  if (t.doneAt !== null || !steps.every((s) => s.done)) return false;
  toggle(d, id, now);
  return true;
}

/* ---------- progress ---------- */

export const logs = (d: Data) => all(d, 'log').sort((a, b) => b.at - a.at); // newest first

const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
const addDays = (t: number, n: number) => { const x = new Date(t); x.setDate(x.getDate() + n); return x.getTime(); }; // by calendar day, so clock changes don't shift it
export const weekStart = (t: number) => addDays(midnight(t), -((new Date(t).getDay() + 6) % 7)); // Monday

export function stats(d: Data, now = Date.now()) {
  const list = logs(d);
  const days = new Set(list.map((l) => midnight(l.at)));
  let day = midnight(now);
  if (!days.has(day)) day = addDays(day, -1); // today isn't over, so it can't break the streak
  let streak = 0;
  for (; days.has(day); day = addDays(day, -1)) streak++;
  return { today: list.filter((l) => sameDay(l.at, now)).length, week: list.filter((l) => l.at >= weekStart(now)).length, streak, total: list.length };
}

/** Finished tasks per type over the last `days` days, most first. Types with none are listed too. */
export function byType(d: Data, days: number, now = Date.now()): { id: string; n: number }[] {
  const from = addDays(midnight(now), 1 - days);
  const n = new Map(types(d).map((t) => [t.id, 0]));
  for (const l of logs(d)) {
    if (l.at < from) continue;
    const id = n.has(l.type) ? l.type : '';
    n.set(id, (n.get(id) ?? 0) + 1);
  }
  return [...n].map(([id, count]) => ({ id, n: count })).sort((a, b) => b.n - a.n);
}

/** Every day of the last `weeks` weeks, Monday first. Null marks days still to come. */
export function calendar(d: Data, weeks: number, now = Date.now()): { at: number; n: number | null }[] {
  const n = new Map<number, number>();
  for (const l of logs(d)) n.set(midnight(l.at), (n.get(midnight(l.at)) ?? 0) + 1);
  const start = addDays(weekStart(now), -(weeks - 1) * 7);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const at = addDays(start, i);
    return { at, n: at > now ? null : n.get(at) ?? 0 };
  });
}

/** Finished tasks grouped by day, newest day first. */
export function history(d: Data, days = Infinity): { at: number; done: Has<Log>[] }[] {
  const out: { at: number; done: Has<Log>[] }[] = [];
  for (const l of logs(d)) {
    const last = out[out.length - 1];
    if (last && sameDay(last.at, l.at)) last.done.push(l);
    else if (out.length < days) out.push({ at: l.at, done: [l] });
    else break;
  }
  return out;
}

/* ---------- notes ---------- */

/** Every note, newest first. */
export const notes = (d: Data) => all(d, 'note').sort((a, b) => b.made - a.made || (a.id < b.id ? 1 : -1));
export const newNote = (text: string, now = Date.now()): Has<Note> => ({ id: uid(), text, made: now });
export function saveNote(d: Data, n: Has<Note>, now = Date.now()) { put(d, 'note', n.id, { text: n.text.slice(0, MAX_NOTE), made: n.made }, now); }

/** Notes grouped by the day they were written, newest day first. */
export function noteDays(d: Data): { at: number; notes: Has<Note>[] }[] {
  const out: { at: number; notes: Has<Note>[] }[] = [];
  for (const n of notes(d)) {
    const last = out[out.length - 1];
    if (last && sameDay(last.at, n.made)) last.notes.push(n);
    else out.push({ at: n.made, notes: [n] });
  }
  return out;
}

/** The last day before today that has notes, oldest note first, so it reads in the order it was written. Today shows it. */
export function lastNotes(d: Data, now = Date.now()) {
  const day = noteDays(d).find((x) => x.at < midnight(now));
  return day ? { at: day.at, notes: [...day.notes].reverse() } : null;
}

/* ---------- loading, backups ---------- */

const str = (v: unknown, or = '', max = 200) => (typeof v === 'string' ? v.slice(0, max) : or);
const num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function parseDay(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return null;
  const [y, mo, day] = v.split('-').map(Number);
  return dayKey(new Date(y, mo - 1, day).getTime()) === v ? v : null;
}

function parseRepeat(v: any): Repeat | null {
  if (v === true) return { every: 'any', gap: 2, days: [], date: 1 }; // saves from before schedules
  if (!v || !['day', 'gap', 'week', 'month', 'any'].includes(v.every)) return null;
  const days = [...new Set<number>((Array.isArray(v.days) ? v.days : []).filter((x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6))].sort();
  if (v.every === 'week' && !days.length) return null;
  return { every: v.every, gap: Math.min(MAX_GAP, Math.max(2, Math.trunc(num(v.gap, 2)))), days, date: Math.min(31, Math.max(1, Math.trunc(num(v.date, 1)))) };
}

/** Turns anything from a save, a backup or the server into a valid record, or null. */
export function parseRec(raw: any): Rec | null {
  if (!raw || typeof raw !== 'object' || !str(raw.id)) return null;
  const b = raw.body && typeof raw.body === 'object' ? raw.body : {};
  const base = { id: str(raw.id), at: num(raw.at, 0), deleted: raw.deleted === true };
  if (raw.kind === 'task') {
    return { ...base, kind: 'task', body: {
      name: str(b.name, 'Task'), type: str(b.type), note: str(b.note, '', MAX_NOTE), quick: str(b.quick, '', MAX_NOTE),
      steps: (Array.isArray(b.steps) ? b.steps : []).slice(0, MAX_STEPS).map((s: any) => ({ name: str(s?.name, 'Step'), done: s?.done === true, at: s?.done === true ? time(s.at) : null })),
      repeat: parseRepeat(b.repeat), since: num(b.since, num(b.made, 0)), on: parseDay(b.on), today: b.today === true, pos: num(b.pos, 0), pair: str(b.pair) || null,
      doneAt: time(b.doneAt), logId: str(b.logId) || null, made: num(b.made, 0),
    } };
  }
  if (raw.kind === 'type') return { ...base, kind: 'type', body: { name: str(b.name, 'Type'), color: Math.abs(Math.trunc(num(b.color, 0))) % COLORS.length, order: num(b.order, 0) } };
  if (raw.kind === 'note') return { ...base, kind: 'note', body: { text: str(b.text, '', MAX_NOTE), made: num(b.made, 0) } };
  if (raw.kind === 'log') return { ...base, kind: 'log', body: { name: str(b.name, 'Task'), type: str(b.type), task: str(b.task), at: num(b.at, 0) } };
  return null;
}

/** Reads a save or a backup, or throws if it isn't one. */
export function parse(raw: unknown): Data {
  const r = raw as any;
  if (!r || typeof r !== 'object' || r.version !== 1 || !r.recs || typeof r.recs !== 'object') throw new Error('Not a Task Blocks backup');
  const d = fresh();
  for (const x of Object.values(r.recs)) {
    const rec = parseRec(x);
    if (rec) d.recs[rec.id] = rec;
  }
  for (const id of Object.keys(r.dirty ?? {})) if (d.recs[id]) d.dirty[id] = true;
  d.cursor = r.fields === FIELDS ? str(r.cursor) : ''; // an older version dropped fields it didn't know, so read everything again
  d.uid = str(r.uid);
  const s = r.settings ?? {};
  d.settings = { sound: s.sound !== false, sort: SORTS.includes(s.sort) ? s.sort : 'type', lastType: str(s.lastType),
    theme: THEMES.find(([id]) => id === s.theme)?.[0] ?? 'mat', mode: MODES.includes(s.mode) ? s.mode : 'auto', cards: CARDS.includes(s.cards) ? s.cards : 'auto' };
  return d;
}

/** Makes everything match a backup. Written as fresh edits, so other devices follow. */
export function restore(d: Data, backup: Data, now = Date.now()) {
  for (const id of Object.keys(d.recs)) if (!backup.recs[id]) remove(d, id, now);
  for (const r of Object.values(backup.recs)) put(d, r.kind, r.id, r.body, now, r.deleted);
}

