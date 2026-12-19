/**
 * Turns "email my professor, finish the lab report for school and call mom" into a list of tasks.
 * Runs on the device. Anything it gets wrong can be fixed in the preview before it is added.
 */
export interface Named { id: string; name: string }
export interface Heard { name: string; type: string | null; existing: string | null } // ids; existing = already in the pile

// "and" only starts a new task before one of these, so "buy milk and eggs" stays in one piece.
const VERBS = new Set((
  'add answer apply ask attend back begin book bring build buy call cancel change check clean collect complete contact cook create debug deliver design do draft drop edit email exercise ' +
  'file fill find finish fix follow get give go grab grade hand help install learn look mail make meet message move order organize outline pack pay pick plan post practice prepare print ' +
  'push put read record register renew reply research reserve return review revise run schedule send set sign sort start stop study submit take talk tell test text tidy train turn update upload vacuum visit walk wash watch water work write'
).split(' '));

const LEAD = /^(?:(?:and|then|also|next|after that|first|finally|lastly|ok|okay|hey|um|uh|so|well|please|today|tomorrow|maybe)[ ,]+|(?:can|could|would) you (?:please )?|i(?:'ve| have)? (?:also )?(?:need|want|have|got|should|must|would like)(?: to)? |i'd like to |i gotta |let'?s |remind me to |(?:add|put|create|make)(?: in)? (?:a |another |the )?(?:new )?tasks?(?: (?:to|for|called|named))?[: ]+|add (?:to )?)/i;
const TAIL = /[ ,]+(?:to|on|onto|in) (?:my |the )?(?:today|list|tasks|pile|stack|to-?do(?: list)?)$|[ ,]+(?:please|thanks|thank you)$/i;

const plain = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function pieces(text: string): string[] {
  return text.replace(/[’]/g, "'").split(/[,;!?\n]+|\.(?=\s|$)|\s+(?:and then|then|and also)\s+/i).flatMap((part) => {
    const words = part.trim().split(/\s+/);
    const out: string[][] = [[]];
    words.forEach((w, i) => {
      if (i > 0 && /^and$/i.test(w) && VERBS.has(plain(words[i + 1] ?? ''))) out.push([]);
      else out[out.length - 1].push(w);
    });
    return out.map((x) => x.join(' '));
  });
}

export function understand(text: string, types: Named[], pile: Named[]): Heard[] {
  const out: Heard[] = [];
  for (let name of pieces(text)) {
    for (let old = ''; old !== name;) { old = name; name = name.replace(LEAD, '').replace(TAIL, '').trim(); }
    let type: string | null = null;
    for (const t of types) {
      const n = escape(t.name);
      // "school: lab report", "lab report for school", "lab report under school"
      const cut = name.replace(new RegExp(`^${n}\\s*:\\s*`, 'iu'), '').replace(new RegExp(`\\s+(?:for|under|in|as|type)\\s+${n}$`, 'iu'), '').trim();
      if (cut && cut !== name) { name = cut; type = t.id; break; }
    }
    if (!plain(name) || /^(?:and|then|also)$/i.test(name)) continue;
    name = name[0].toUpperCase() + name.slice(1);
    if (out.some((x) => plain(x.name) === plain(name))) continue;
    out.push({ name, type, existing: pile.find((p) => plain(p.name) === plain(name))?.id ?? null });
  }
  return out;
}
