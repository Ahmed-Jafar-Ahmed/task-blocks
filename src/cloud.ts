/** The Supabase side of syncing. The table it talks to is in supabase/schema.sql. */
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { parseRec, type Rec } from './model';
import type { Remote } from './sync';

const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'taskblocks.login', detectSessionInUrl: false } });
const PAGE = 500;
const OVERLAP = 60_000; // re-read the last minute, in case a write finished late

export function remote(uid: string): Remote {
  return {
    async push(recs) {
      const { error } = await db.from('records').upsert(
        recs.map((r) => ({ user_id: uid, id: r.id, kind: r.kind, body: r.body, deleted: r.deleted, edited_at: r.at })),
        { onConflict: 'user_id,id' });
      if (error) throw new Error(error.message);
    },
    async pull(cursor) {
      let from = cursor ? new Date(Date.parse(cursor) - OVERLAP).toISOString() : '1970-01-01T00:00:00Z';
      const out = new Map<string, Rec>();
      for (;;) {
        const { data, error } = await db.from('records').select('id,kind,body,deleted,edited_at,synced_at')
          .gte('synced_at', from).order('synced_at').order('id').limit(PAGE);
        if (error) throw new Error(error.message);
        for (const r of data) {
          const rec = parseRec({ ...r, at: r.edited_at });
          if (rec) out.set(rec.id, rec);
        }
        const last = data[data.length - 1]?.synced_at as string | undefined;
        if (last) cursor = last;
        if (data.length < PAGE || !last || last === from) return { recs: [...out.values()], cursor };
        from = last;
      }
    },
  };
}

/** Reports who is signed in, now and whenever it changes. `nudge` runs when another device saved something. */
export function onUser(tell: (u: { id: string; email: string } | null) => void, nudge: () => void) {
  let current: string | null | undefined;
  let soon = 0;
  db.auth.onAuthStateChange((_event, session) => {
    const id = session?.user.id ?? null;
    if (id === current) return; // a renewed login, not a new one
    current = id;
    // Supabase asks for calls back into it to wait until this handler is done.
    setTimeout(() => {
      void db.removeAllChannels();
      tell(session ? { id: session.user.id, email: session.user.email ?? 'your account' } : null);
      if (!id) return;
      db.channel('records').on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `user_id=eq.${id}` }, () => {
        clearTimeout(soon);
        soon = window.setTimeout(nudge, 250);
      }).subscribe();
    }, 0);
  });
}

export async function signIn(email: string, password: string) {
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}
export async function signOut() {
  await db.auth.signOut({ scope: 'local' }); // the other device stays signed in
}
