/** Two devices syncing through the real schema.sql, running on an in-memory Postgres. */
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import * as m from '../src/model';
import schema from '../supabase/schema.sql?raw';
import allowNotes from '../supabase/migrations/allow_notes.sql?raw';
import { adopt, syncOnce, type Remote } from '../src/sync';

const ME = '00000000-0000-0000-0000-000000000001', OTHER = '00000000-0000-0000-0000-000000000002';
const NOW = Date.now();
let db: PGlite;

beforeEach(async () => {
  db = new PGlite();
  // The parts of Supabase the schema leans on.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users values ('${ME}'), ('${OTHER}');`);
  await db.exec(schema);
}, 30_000);

const as = <T>(uid: string, role: string, run: (q: PGlite['query']) => Promise<T>) => db.transaction(async (tx) => {
  await tx.exec(`set local role ${role}; set local app.uid = '${uid}'`);
  return run(tx.query.bind(tx) as PGlite['query']);
});

function remote(uid = ME): Remote {
  return {
    push: (recs) => as(uid, 'authenticated', async (q) => {
      for (const r of recs) {
        await q(`insert into public.records (user_id, id, kind, body, deleted, edited_at) values ($1,$2,$3,$4,$5,$6)
          on conflict (user_id, id) do update set kind = excluded.kind, body = excluded.body, deleted = excluded.deleted, edited_at = excluded.edited_at`,
        [uid, r.id, r.kind, JSON.stringify(r.body), r.deleted, r.at]);
      }
    }),
    pull: (cursor) => as(uid, 'authenticated', async (q) => {
      const { rows } = await q<any>('select *, synced_at::text as arrived from public.records where synced_at >= $1::timestamptz order by synced_at', [cursor || '1970-01-01']);
      return { recs: rows.flatMap((r) => m.parseRec({ ...r, at: Number(r.edited_at) }) ?? []), cursor: rows[rows.length - 1]?.arrived ?? cursor };
    }),
  };
}
function device() { const d = m.fresh(); adopt(d, ME); return d; }
const add = (d: m.Data, id: string, at = NOW) => m.saveTask(d, { ...m.newTask(d, id, at), id }, at);
const names = (d: m.Data) => m.tasks(d).map((t) => t.name).sort();

describe('two devices', () => {
  it('end up the same after both changed things offline', async () => {
    const phone = device(), laptop = device();
    add(phone, 'a'); add(phone, 'b');
    m.saveTask(phone, { ...m.task(phone, 'a')!, note: 'Ask about "part 2"\nand the rubric', quick: 'Room 204' }, NOW);
    await syncOnce(phone, remote());
    expect(await syncOnce(laptop, remote())).toBe(true);
    expect(names(laptop)).toEqual(['a', 'b']);
    expect(m.task(laptop, 'a')).toMatchObject({ note: 'Ask about "part 2"\nand the rubric', quick: 'Room 204' });
    // offline: the phone ticks one off, the laptop adds one and deletes another
    m.place(phone, ['a'], undefined, NOW + 10); m.toggle(phone, 'a', NOW + 10);
    add(laptop, 'c', NOW + 20); m.remove(laptop, 'b', NOW + 20);
    await syncOnce(laptop, remote()); await syncOnce(phone, remote()); await syncOnce(laptop, remote());
    expect(names(phone)).toEqual(['a', 'c']);
    expect(phone.recs).toEqual(laptop.recs);
    expect(m.logs(laptop)).toHaveLength(1);
    expect(phone.dirty).toEqual({});
    expect(await syncOnce(phone, remote())).toBe(false);
  });

  it('keep the newest edit even when the older one arrives last', async () => {
    const phone = device(), laptop = device();
    add(phone, 'a');
    await syncOnce(phone, remote()); await syncOnce(laptop, remote());
    m.saveTask(phone, { ...m.task(phone, 'a')!, name: 'older' }, NOW + 100);
    m.saveTask(laptop, { ...m.task(laptop, 'a')!, name: 'newer' }, NOW + 200);
    await syncOnce(laptop, remote()); await syncOnce(phone, remote()); await syncOnce(laptop, remote());
    expect([names(phone), names(laptop)]).toEqual([['newer'], ['newer']]);
  });

  it('share notes, including deleting one', async () => {
    const phone = device(), laptop = device();
    const n = { ...m.newNote('Plan the week\nstart with the lab', NOW), id: 'n1' };
    m.saveNote(phone, n, NOW);
    m.saveNote(phone, { ...m.newNote('gone soon', NOW), id: 'n2' }, NOW);
    await syncOnce(phone, remote()); await syncOnce(laptop, remote());
    expect(m.notes(laptop).map((x) => x.text).sort()).toEqual(['Plan the week\nstart with the lab', 'gone soon']);
    m.remove(laptop, 'n2', NOW + 10);
    await syncOnce(laptop, remote()); await syncOnce(phone, remote());
    expect(m.notes(phone).map((x) => x.id)).toEqual(['n1']);
  });

  it('count one task ticked on both as done once', async () => {
    const phone = device(), laptop = device();
    add(phone, 'a');
    await syncOnce(phone, remote()); await syncOnce(laptop, remote());
    m.toggle(phone, 'a'); m.toggle(laptop, 'a');
    await syncOnce(phone, remote()); await syncOnce(laptop, remote()); await syncOnce(phone, remote());
    expect(m.logs(phone)).toHaveLength(1);
  });

  it("keep an edit made while uploading, and don't lose work when the upload fails", async () => {
    const d = device(), r = remote();
    add(d, 'a');
    await expect(syncOnce(d, { ...r, push: async () => { throw new Error('down'); } })).rejects.toThrow('down');
    expect(d.dirty.a).toBe(true);
    await syncOnce(d, { ...r, push: async (recs) => { await r.push(recs); m.saveTask(d, { ...m.task(d, 'a')!, name: 'typed meanwhile' }, NOW + 50); } });
    expect(names(d)).toEqual(['typed meanwhile']);
    expect(d.dirty.a).toBe(true);
  });
});

describe('database rules', () => {
  it('keep rows private to their owner', async () => {
    const d = device();
    add(d, 'secret');
    await syncOnce(d, remote());
    expect((await remote(OTHER).pull('')).recs).toEqual([]);
    const write = (uid: string, role: string, sql: string) => as(uid, role, (q) => q(sql));
    await expect(write('', 'anon', 'select * from public.records')).rejects.toThrow(/permission denied/);
    await expect(write(OTHER, 'authenticated', `insert into public.records (user_id,id,kind,body,edited_at) values ('${ME}','x','task','{}',1)`)).rejects.toThrow(/row-level security/);
    expect((await write(OTHER, 'authenticated', 'update public.records set deleted = true, edited_at = 9e15')).affectedRows).toBe(0);
    await expect(write(ME, 'authenticated', 'delete from public.records')).rejects.toThrow(/permission denied/);
  });
});

describe('the allow_notes migration', () => {
  it('lets an existing database take notes, keeping its tasks and still refusing unknown kinds', async () => {
    const old = new PGlite();
    await old.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create publication supabase_realtime;
      insert into auth.users values ('${ME}');`);
    await old.exec(schema.replace("'log', 'note'", "'log'")); // the schema as first applied
    const insert = (id: string, kind: string) => old.query(`insert into public.records (user_id,id,kind,body,edited_at) values ($1,$2,$3,'{}',1)`, [ME, id, kind]);
    await insert('t1', 'task');
    await expect(insert('n1', 'note')).rejects.toThrow(/records_kind_check/);
    await old.exec(allowNotes);
    await insert('n1', 'note');
    await expect(insert('x1', 'bogus')).rejects.toThrow(/records_kind_check/);
    expect((await old.query<{ id: string }>('select id from public.records order by id')).rows.map((r) => r.id)).toEqual(['n1', 't1']);
  });
});
