import { fresh, merge, parse, type Data } from './model';

const KEY = 'taskblocks.save.v1';

export const data: Data = read();
/** True if the last write failed, e.g. storage is full or blocked. */
export let saveFailed = false;

function read(): Data {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw) return parse(JSON.parse(raw));
  } catch {
    // Unreadable save: keep a copy rather than silently overwriting it.
    try {
      if (raw) localStorage.setItem(KEY + '.broken', raw);
    } catch { /* storage unavailable */ }
  }
  return fresh();
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
}

/** Two windows on the same computer share one save, so take in what the other one wrote. */
export function watchOtherWindows(changed: () => void) {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const theirs = parse(JSON.parse(e.newValue));
      const waiting = Object.keys(theirs.dirty).filter((id) => theirs.recs[id].at >= (data.recs[id]?.at ?? 0));
      const news = merge(data, Object.values(theirs.recs).filter((r) => r.at > (data.recs[r.id]?.at ?? -1)));
      for (const id of waiting) data.dirty[id] = true;
      if (news) changed();
    } catch { /* half-written or from another version */ }
  });
}

/** On iPhone this opens the share sheet (Save to Files); elsewhere it downloads the file. */
export async function exportBackup() {
  const x = new Date();
  const name = `task-blocks-${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}.json`;
  const file = new File([JSON.stringify({ version: 1, recs: data.recs }, null, 1)], name, { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // closed the share sheet
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
