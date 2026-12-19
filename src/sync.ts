/** Keeps this device and the online copy matched. The device's own copy is always used first, so everything works offline. */
import { merge, type Data, type Rec } from './model';

export interface Remote {
  push(recs: Rec[]): Promise<void>;
  /** Everything stored since `cursor`, and the cursor for next time. */
  pull(cursor: string): Promise<{ recs: Rec[]; cursor: string }>;
}

const BATCH = 200;

/** Uploads what changed here, then takes in what changed elsewhere. Returns whether anything here changed. */
export async function syncOnce(d: Data, remote: Remote): Promise<boolean> {
  const waiting = Object.keys(d.dirty).flatMap((id) => d.recs[id] ?? []);
  for (let i = 0; i < waiting.length; i += BATCH) {
    const batch = waiting.slice(i, i + BATCH);
    await remote.push(batch);
    for (const r of batch) if (d.recs[r.id] === r) delete d.dirty[r.id]; // edited again meanwhile: still waiting
  }
  const { recs, cursor } = await remote.pull(d.cursor);
  const changed = merge(d, recs);
  d.cursor = cursor;
  return changed;
}

/** First sync with an account: read all of it, and upload everything made on this device so far. */
export function adopt(d: Data, uid: string) {
  if (d.uid === uid) return;
  d.uid = uid;
  d.cursor = '';
  for (const r of Object.values(d.recs)) if (r.at > 0) d.dirty[r.id] = true;
}

export type Status = 'off' | 'signed-out' | 'syncing' | 'ok' | 'offline' | 'error';

/** Decides when to sync: shortly after an edit, when the app is opened or back online, on a nudge from the server, and every minute. */
export class Syncer {
  status: Status = 'off';
  email = '';
  detail = '';
  private cloud: typeof import('./cloud') | null = null;
  private timer = 0;
  private busy = false;
  private again = false;

  constructor(private d: Data, private on: { changed: () => void; saved: () => void; status: () => void }) {}

  async start() {
    this.set(this.d.uid ? 'syncing' : 'signed-out');
    try {
      this.cloud = await import('./cloud');
    } catch {
      return this.set('error', "Couldn't load the sync code. Reopen the app to try again.");
    }
    this.cloud.onUser((user) => {
      this.email = user?.email ?? '';
      if (user) {
        adopt(this.d, user.id);
        this.on.saved();
        void this.run();
      } else if (navigator.onLine) this.set('signed-out');
      else this.set(this.d.uid ? 'offline' : 'signed-out');
    }, () => void this.run());
    document.addEventListener('visibilitychange', () => void this.run()); // also on the way out, to send the last edit
    window.addEventListener('online', () => void this.run());
    window.addEventListener('offline', () => { if (this.email) this.set('offline'); });
    setInterval(() => { if (document.visibilityState === 'visible') void this.run(); }, 60_000);
  }

  /** Call after every edit. */
  soon() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), 700);
  }

  async run() {
    if (!this.cloud || !this.email) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    clearTimeout(this.timer);
    if (this.status !== 'ok') this.set('syncing');
    try {
      const changed = await syncOnce(this.d, this.cloud.remote(this.d.uid));
      this.on.saved();
      if (changed) this.on.changed();
      if (this.email) this.set('ok');
    } catch (e) {
      this.on.saved(); // some of it may have gone up
      if (this.email) {
        if (navigator.onLine) this.set('error', (e as Error).message || "Couldn't reach the server.");
        else this.set('offline');
      }
    }
    this.busy = false;
    if (this.again) { this.again = false; this.soon(); }
  }

  async signIn(email: string, password: string) {
    if (!this.cloud) throw new Error('Sync is still loading. Try again in a moment.');
    await this.cloud.signIn(email, password);
  }
  async signOut() {
    this.email = '';
    await this.cloud?.signOut();
    this.set('signed-out');
  }
  get waiting() { return Object.keys(this.d.dirty).length; }

  private set(s: Status, detail = '') {
    this.status = s;
    this.detail = detail;
    this.on.status();
  }
}
