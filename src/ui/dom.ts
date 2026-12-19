type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

/** Tiny element builder. Text goes in as text nodes, so names can never inject HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') && typeof v === 'boolean') { e.setAttribute(k, String(v)); continue; }
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k.startsWith('--')) e.style.setProperty(k, String(v));
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false).map((c) => (typeof c === 'number' ? String(c) : c)));
  return e;
}

export function s(tag: string, props: Props = {}, ...kids: (Node | string)[]): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

/** A modal sheet near the top of the screen, so the iPhone keyboard never covers it. */
export function sheet(title: string, build: (close: () => void) => Child[]): HTMLDialogElement {
  const d = h('dialog', { class: 'sheet', 'aria-label': title });
  const close = () => d.close();
  d.append(h('header', {}, h('h2', {}, title), h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, '✕')), h('div', { class: 'sheet-body' }, ...build(close)));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  document.body.append(d);
  d.showModal();
  return d;
}

export function confirmSheet(title: string, text: string, action: string, run: () => void, danger = true) {
  sheet(title, (close) => [
    h('p', {}, text),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: close }, 'Cancel'),
      h('button', { class: danger ? 'btn danger' : 'btn primary', onclick: () => { close(); run(); } }, action)),
  ]);
}

let toastTimer = 0;
export function toast(text: string, undo?: () => void) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: undo ? 'toast undo' : 'toast', role: 'status' }, text,
    undo && h('button', { onclick: () => { t.remove(); undo(); } }, 'Undo'));
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), undo ? 8000 : 2600);
}

export function readNumber(v: string): number | null {
  const n = parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** − [value] + with a field you can also type into. */
export function stepper(label: string, get: () => number, set: (n: number) => number, step: number) {
  const input = h('input', { inputmode: 'decimal', value: get(), 'aria-label': label });
  const put = (n: number) => { input.value = String(set(n)); };
  input.addEventListener('change', () => put(readNumber(input.value) ?? get()));
  input.addEventListener('focus', () => input.select());
  return h('div', { class: 'field' }, h('span', {}, label),
    h('div', { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': `Less: ${label}`, onclick: () => put(get() - step) }, '−'),
      input,
      h('button', { type: 'button', 'aria-label': `More: ${label}`, onclick: () => put(get() + step) }, '+')));
}
