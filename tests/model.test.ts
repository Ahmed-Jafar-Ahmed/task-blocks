import { describe, expect, it } from 'vitest';
import * as m from '../src/model';

const DAY = 864e5;
const NOW = new Date(2026, 11, 18, 12).getTime(); // a Friday
function setup(...names: string[]) {
  const d = m.fresh();
  names.forEach((n, i) => m.saveTask(d, { ...m.newTask(d, n, NOW + i), id: n }, NOW));
  return d;
}
/** "a bc" means a on its own, then b and c side by side. */
const look = (d: m.Data, now = NOW) => m.rows(d, now).map((r) => r.map((t) => t.id).join('')).join(' ');

describe('stacking', () => {
  it('adds, reorders and puts back', () => {
    const d = setup('a', 'b', 'c');
    m.place(d, ['a'], undefined, NOW);
    m.place(d, ['b'], undefined, NOW);
    m.place(d, ['c'], 1, NOW);
    expect(look(d)).toBe('a c b');
    m.place(d, ['a'], 2, NOW);
    expect(look(d)).toBe('c b a');
    m.place(d, ['a'], 0, NOW);
    expect(look(d)).toBe('a c b');
    m.putBack(d, ['c'], NOW);
    expect(look(d)).toBe('a b');
    expect(m.pile(d, NOW).map((t) => t.id)).toEqual(['c']);
  });

  it('snaps tasks together up to five, and moves a group as one', () => {
    const d = setup('a', 'b', 'c', 'd', 'e', 'f');
    for (const id of 'abcdef') m.place(d, [id], undefined, NOW);
    for (const id of 'bcdef') m.pairUp(d, id, 'a', NOW);
    expect(look(d)).toBe('abcde f');
    m.place(d, [...'abcde'], 1, NOW);
    expect(look(d)).toBe('f abcde');
    m.place(d, ['c'], 0, NOW);
    expect(look(d)).toBe('c f abde');
    m.split(d, 'a', NOW);
    expect(look(d)).toBe('c f a b d e');
  });

  it("doesn't pull an old partner into a new group", () => {
    const d = setup('a', 'b', 'c');
    for (const id of 'abc') m.place(d, [id], undefined, NOW);
    m.pairUp(d, 'b', 'a', NOW);
    m.place(d, ['b'], undefined, NOW);
    m.pairUp(d, 'c', 'a', NOW);
    expect(look(d)).toBe('ac b');
  });

  it('keeps order after hundreds of moves into the same spot', () => {
    const d = setup('a', 'b', 'c');
    for (const id of 'abc') m.place(d, [id], undefined, NOW);
    for (let i = 0; i < 300; i++) m.place(d, [look(d).split(' ')[2]], 1, NOW);
    expect(look(d)).toBe('a b c');
  });

  it('a move rewrites only the moved task', () => {
    const d = setup('a', 'b', 'c');
    for (const id of 'abc') m.place(d, [id], undefined, NOW);
    d.dirty = {};
    m.place(d, ['c'], 1, NOW);
    expect(Object.keys(d.dirty)).toEqual(['c']);
  });
});

describe('finishing', () => {
  it('stays on Today until the day is over, then leaves', () => {
    const d = setup('a');
    m.place(d, ['a'], undefined, NOW);
    m.toggle(d, 'a', NOW);
    expect(look(d)).toBe('a');
    expect(m.tasks(d, NOW + DAY)).toHaveLength(0);
    expect(m.logs(d)).toHaveLength(1);
  });

  it('a repeating task returns to the pile the next day with its steps cleared', () => {
    const d = setup('a');
    m.saveTask(d, { ...m.task(d, 'a', NOW)!, repeat: { every: 'any', gap: 2, days: [], date: 1 }, steps: [{ name: 'x', done: false, at: null }, { name: 'y', done: false, at: null }] }, NOW);
    m.place(d, ['a'], undefined, NOW);
    expect(m.toggleStep(d, 'a', 0, NOW)).toBe(false);
    expect(m.toggleStep(d, 'a', 1, NOW)).toBe(true);
    expect(m.pile(d, NOW)).toHaveLength(0);
    const next = m.pile(d, NOW + DAY);
    expect(next.map((t) => t.steps.some((s) => s.done || s.at))).toEqual([false]);
    m.place(d, ['a'], undefined, NOW + DAY);
    m.toggle(d, 'a', NOW + DAY);
    expect(m.logs(d)).toHaveLength(2);
  });

  describe('schedules', () => {
    // NOW is Friday 18 December 2026
    const on = (days: number) => new Date(2026, 11, 18 + days, 9).getTime();
    const planned = (repeat: Partial<m.Repeat>) => {
      const d = setup('a');
      m.saveTask(d, { ...m.task(d, 'a', NOW)!, repeat: { every: 'day', gap: 2, days: [], date: 1, ...repeat }, since: NOW }, NOW);
      return d;
    };
    /** Days from NOW on which it shows up, if it is always finished the same day. */
    const shows = (d: m.Data, until: number) => Array.from({ length: until + 1 }, (_, i) => i).filter((i) => {
      if (look(d, on(i)) !== 'a') return false;
      m.toggle(d, 'a', on(i));
      return true;
    });

    it('come up on their days', () => {
      expect(shows(planned({ every: 'day' }), 4)).toEqual([1, 2, 3, 4]);
      expect(shows(planned({ every: 'week', days: [1, 3] }), 14)).toEqual([3, 5, 10, 12]);
      expect(shows(planned({ every: 'month', date: 31 }), 80)).toEqual([13, 44, 72]); // 31 Dec, 31 Jan, 28 Feb
      expect(shows(planned({ every: 'any' }), 40)).toEqual([]);
      expect(shows(planned({ every: 'gap', gap: 2 }), 7)).toEqual([2, 4, 6]);
      expect(shows(planned({ every: 'gap', gap: 4 }), 12)).toEqual([4, 8, 12]);
    });
    it('wait on Today when missed, and count once', () => {
      const d = planned({ every: 'week', days: [1] });
      expect(look(d, on(2))).toBe('');
      expect(look(d, on(19))).toBe('a');
      m.toggle(d, 'a', on(19));
      expect([look(d, on(20)), look(d, on(24))]).toEqual(['', 'a']);
    });
    it('count a number of days from when it was really finished', () => {
      const d = planned({ every: 'gap', gap: 4 });
      expect(look(d, on(6))).toBe('a');
      m.toggle(d, 'a', on(6));
      expect([look(d, on(9)), look(d, on(10))]).toEqual(['', 'a']);
    });
    it('stay in the pile until the next day once put back', () => {
      const d = planned({ every: 'day' });
      m.putBack(d, ['a'], on(1));
      expect(look(d, on(1))).toBe('');
      expect(m.pile(d, on(1))).toHaveLength(1);
      expect(look(d, on(2))).toBe('a');
    });
    it('can be unticked and moved like any other', () => {
      const d = planned({ every: 'day' });
      m.saveTask(d, { ...m.newTask(d, 'b', NOW), id: 'b' }, NOW);
      m.place(d, ['b'], 0, on(1));
      expect(look(d, on(1))).toBe('b a');
      m.toggle(d, 'a', on(1)); m.toggle(d, 'a', on(1));
      expect(look(d, on(1))).toBe('b a');
      m.pairUp(d, 'a', 'b', on(1));
      expect(look(d, on(1))).toBe('ba');
    });
    it('are read safely from older or broken saves', () => {
      const read = (repeat: unknown) => (m.parseRec({ id: 'x', kind: 'task', body: { repeat } })!.body as m.Task).repeat;
      expect(read(true)?.every).toBe('any');
      expect(read(false)).toBe(null);
      expect(read({ every: 'week', days: [9, 'x'] })).toBe(null);
      expect(read({ every: 'month', days: [], date: 99 })?.date).toBe(31);
    });
  });

  describe('dates', () => {
    const on = (days: number) => new Date(2026, 11, 18 + days, 9).getTime(); // NOW is 18 December
    const ids = (d: m.Data, now: number) => m.pile(d, now).map((t) => t.id).join('');

    it('bring a task to Today on its day, and it stays until finished', () => {
      const d = setup('a');
      m.place(d, ['a'], undefined, NOW);
      m.moveTo(d, ['a'], '2026-12-22', NOW);
      expect([look(d, on(0)), ids(d, on(3)), look(d, on(4)), look(d, on(9))]).toEqual(['', 'a', 'a', 'a']);
      m.toggle(d, 'a', on(9));
      expect(m.tasks(d, on(10))).toHaveLength(0);
    });
    it('are dropped when it goes on Today early or back to the pile', () => {
      const d = setup('a', 'b');
      m.moveTo(d, ['a', 'b'], '2026-12-20', NOW);
      m.place(d, ['a'], undefined, NOW);
      m.putBack(d, ['a', 'b'], NOW);
      expect([look(d, on(5)), ids(d, on(5)).length]).toEqual(['', 2]);
    });
    it('can be moved again once the day has come, and today or earlier means Today', () => {
      const d = setup('a');
      m.moveTo(d, ['a'], m.dayFrom(1, NOW), NOW);
      m.moveTo(d, ['a'], m.dayFrom(1, on(1)), on(1));
      expect([look(d, on(1)), look(d, on(2))]).toEqual(['', 'a']);
      m.moveTo(d, ['a'], '2026-12-01', NOW);
      expect(look(d)).toBe('a');
    });
    it('pause a repeating schedule until then', () => {
      const d = setup('a');
      m.saveTask(d, { ...m.task(d, 'a', NOW)!, repeat: { every: 'day', gap: 2, days: [], date: 1 } }, NOW);
      m.moveTo(d, ['a'], '2026-12-21', NOW);
      expect([look(d, on(1)), look(d, on(3))]).toEqual(['', 'a']);
      m.toggle(d, 'a', on(3));
      expect(look(d, on(4))).toBe('a');
    });
    it('sort the pile soonest first', () => {
      const d = setup('a', 'b', 'c');
      m.moveTo(d, ['a'], '2027-01-02', NOW);
      m.moveTo(d, ['b'], '2026-12-30', NOW);
      expect(ids(d, NOW)).toBe('bac');
    });
    it('are read safely, and a save from before dates reads everything online again', () => {
      const read = (x: unknown) => (m.parseRec({ id: 'x', kind: 'task', body: { on: x } })!.body as m.Task).on;
      expect(['2026-12-22', '2026-02-31', 'soon', 5, undefined].map(read)).toEqual(['2026-12-22', null, null, null, null]);
      const save = { ...setup('a'), cursor: 'x' };
      expect(m.parse(save).cursor).toBe('x');
      expect(m.parse({ ...save, fields: undefined }).cursor).toBe('');
    });
  });

  it('steps keep the day they were finished when the task moves on', () => {
    const d = setup('a');
    m.saveTask(d, { ...m.task(d, 'a', NOW)!, steps: ['x', 'y', 'z'].map((name) => ({ name, done: false, at: null })) }, NOW);
    m.place(d, ['a'], undefined, NOW);
    m.toggleStep(d, 'a', 0, NOW);
    m.moveTo(d, ['a'], m.dayFrom(1, NOW), NOW);
    m.toggleStep(d, 'a', 1, NOW + DAY);
    expect(m.task(d, 'a', NOW + DAY)!.steps.map((s) => s.at)).toEqual([NOW, NOW + DAY, null]);
    expect(m.parse(JSON.parse(JSON.stringify(d)))).toEqual(d);
    m.toggleStep(d, 'a', 0, NOW + DAY);
    expect(m.task(d, 'a', NOW + DAY)!.steps[0]).toEqual({ name: 'x', done: false, at: null });
  });

  it('unfinished tasks carry over', () => {
    const d = setup('a');
    m.place(d, ['a'], undefined, NOW);
    expect(look(d, NOW + 3 * DAY)).toBe('a');
  });

  it('unticking takes it out of the history, deleting the task does not', () => {
    const d = setup('a', 'b');
    for (const id of 'ab') { m.place(d, [id], undefined, NOW); m.toggle(d, id, NOW); }
    m.toggle(d, 'a', NOW);
    m.remove(d, 'b', NOW);
    expect(m.logs(d).map((l) => l.name)).toEqual(['b']);
  });

  it('undo restores what changed but not what was edited since', () => {
    const d = setup('a', 'b');
    const before = { ...d.recs };
    m.remove(d, 'a', NOW);
    m.remove(d, 'b', NOW);
    const after = { ...d.recs };
    m.saveTask(d, { ...m.newTask(d, 'newer', NOW), id: 'b' }, NOW);
    m.revert(d, before, after, NOW);
    expect(m.tasks(d, NOW).map((t) => t.name).sort()).toEqual(['a', 'newer']);
  });
});

describe('progress', () => {
  it('counts by day, week, streak and type', () => {
    const d = setup('a', 'b', 'c', 'old');
    const type = (id: string, t: string) => m.saveTask(d, { ...m.task(d, id, NOW)!, type: t }, NOW);
    type('a', 'type-school'); type('b', 'type-school'); type('c', 'type-research'); type('old', 'type-personal');
    m.toggle(d, 'a', NOW - DAY); m.toggle(d, 'b', NOW - DAY); m.toggle(d, 'c', NOW - 2 * DAY); m.toggle(d, 'old', NOW - 10 * DAY);
    expect(m.stats(d, NOW)).toEqual({ today: 0, week: 3, streak: 2, total: 4 });
    expect(m.byType(d, 7, NOW)).toEqual([{ id: 'type-school', n: 2 }, { id: 'type-research', n: 1 }, { id: 'type-personal', n: 0 }]);
    const cal = m.calendar(d, 16, NOW);
    expect(cal).toHaveLength(112);
    expect(cal.slice(-7).map((x) => x.n)).toEqual([0, 0, 1, 2, 0, null, null]);
    expect(m.history(d).map((x) => x.done.length)).toEqual([2, 1, 1]);
    m.remove(d, 'type-school', NOW);
    expect(m.byType(d, 7, NOW)[0]).toEqual({ id: '', n: 2 });
  });
});

describe('saves and backups', () => {
  it('round-trips and rejects other files', () => {
    const d = setup('a');
    m.saveTask(d, { ...m.task(d, 'a', NOW)!, note: 'Line one\nLine two', quick: 'Bring a pen' }, NOW);
    expect(m.parse(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(() => m.parse({ version: 1, blocks: [] })).toThrow();
    expect(m.parse({ version: 1, recs: {}, settings: { theme: 'gone', mode: 1 } }).settings).toMatchObject({ theme: 'mat', mode: 'auto' });
    expect(m.parseRec({ id: 'x', kind: 'task', body: { steps: 'no', pos: 'no' } })!.body).toMatchObject({ steps: [], pos: 0, note: '', quick: '' });
  });

  it('keep the quick note apart from the description, and through a move to another day', () => {
    const d = setup('a');
    m.saveTask(d, { ...m.task(d, 'a', NOW)!, note: 'About it' }, NOW);
    m.place(d, ['a'], undefined, NOW);
    m.setQuick(d, 'a', 'Room 204', NOW);
    m.moveTo(d, ['a'], m.dayFrom(1, NOW), NOW);
    expect(m.task(d, 'a', NOW + DAY)).toMatchObject({ note: 'About it', quick: 'Room 204' });
    const before = d.recs.a;
    m.setQuick(d, 'a', 'Room 204', NOW); // nothing changed, so nothing to sync
    m.setQuick(d, 'gone', 'x', NOW);
    expect(d.recs.a).toBe(before);
    expect(d.recs.gone).toBeUndefined();
    expect(m.parse({ ...JSON.parse(JSON.stringify(d)), cursor: 'x', fields: 4 }).cursor).toBe(''); // the version before quick notes
  });

  it('restoring a backup wins over later edits and removes later tasks', () => {
    const d = setup('a', 'b');
    const backup = m.parse(JSON.parse(JSON.stringify(d)));
    m.remove(d, 'a', NOW + 5);
    m.saveTask(d, { ...m.newTask(d, 'c', NOW), id: 'c' }, NOW + 5);
    m.restore(d, backup, NOW + 10);
    expect(m.tasks(d, NOW).map((t) => t.id).sort()).toEqual(['a', 'b']);
    expect(d.recs.c.deleted && d.dirty.c).toBe(true);
  });
});

describe('notes', () => {
  const at = (days: number, hour = 9) => new Date(2026, 11, 18 + days, hour).getTime();
  const write = (d: m.Data, text: string, when: number) => m.saveNote(d, { ...m.newNote(text, when), id: text }, when);

  it('groups by day, newest first', () => {
    const d = m.fresh();
    write(d, 'a', at(-2)); write(d, 'b', at(0, 8)); write(d, 'c', at(0, 10));
    expect(m.noteDays(d).map((x) => x.notes.map((n) => n.id).join(''))).toEqual(['cb', 'a']);
  });

  it("shows the last earlier day's notes on Today, in the order they were written", () => {
    const d = m.fresh();
    expect(m.lastNotes(d, NOW)).toBeNull();
    write(d, 'old', at(-5)); write(d, 'x', at(-3, 8)); write(d, 'y', at(-3, 20));
    write(d, 'today', at(0, 7));
    const last = m.lastNotes(d, NOW)!;
    expect(last.notes.map((n) => n.id)).toEqual(['x', 'y']);
    expect(m.sameDay(last.at, at(-3))).toBe(true);
    write(d, 'z', at(-1, 23));
    expect(m.lastNotes(d, NOW)!.notes.map((n) => n.id)).toEqual(['z']);
  });

  it('make a device updated from the version before notes read everything again', () => {
    const d = m.fresh();
    d.cursor = '2026-12-19T00:00:00Z';
    const older = { ...JSON.parse(JSON.stringify(d)), fields: 3 }; // that version skipped notes it was sent
    expect(m.parse(older).cursor).toBe('');
    expect(m.parse(JSON.parse(JSON.stringify(d))).cursor).toBe('2026-12-19T00:00:00Z');
  });

  it('keep long notes to the limit, and skip broken ones', () => {
    const n = m.parseRec({ id: 'n', kind: 'note', at: 1, body: { text: 'x'.repeat(5000), made: 5 } })!;
    expect((n.body as m.Note).text).toHaveLength(m.MAX_NOTE);
    expect(m.parseRec({ id: 'n', kind: 'note', at: 1, body: { text: 7 } })!.body).toEqual({ text: '', made: 0 });
    expect(m.parseRec({ id: 'n', kind: 'nope', at: 1, body: {} })).toBeNull();
  });

  it('survive a save and a backup, and can be deleted and undone', () => {
    const d = m.fresh();
    write(d, 'keep', at(-1));
    const again = m.parse(JSON.parse(JSON.stringify(d)));
    expect(m.notes(again).map((n) => n.text)).toEqual(['keep']);
    const before = { ...d.recs };
    m.remove(d, 'keep', NOW);
    expect(m.notes(d)).toEqual([]);
    m.revert(d, before, { ...d.recs }, NOW + 1);
    expect(m.notes(d).map((n) => n.id)).toEqual(['keep']);
  });
});
