// Signs that a reader does not see: they can hide words or turn the line. Unicode's own groups, so that none is forgotten:
// control and format signs, private and unassigned ones, line and paragraph separators, and everything a font leaves out. Beside
// them the empty Braille pattern, which is a sign and looks like a space.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cn}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u;

/** Signs in `text` that nobody sees, each once, in the order they first appear. */
export function hidden(text) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const found = [];
  const seen = new Set();
  for (const ch of text) {
    if (!UNSEEN.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    found.push(ch);
  }
  return found;
}

/** How many signs a person would count. */
export function signs(text) {
  if (typeof text !== 'string') return 0;
  return [...text].length;
}

const LINK = /https?:\/\/|ftp:\/\/|www\./i;
const MD_LINK = /\[[^\]\[]*\]\([^)]+\)/;

/** True when the words hold an address. `page` is allowed to; the rest are not. */
export function hasLink(text) {
  if (typeof text !== 'string') return false;
  return LINK.test(text) || MD_LINK.test(text);
}

/** Print a stranger's words so they cannot move the cursor or change colours. */
export function show(text) {
  let out = '';
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x09) {
      out += ' ';
      continue;
    }
    if (UNSEEN.test(ch)) {
      out += '\\u{' + cp.toString(16) + '}';
      continue;
    }
    out += ch;
  }
  return out;
}

/** All of a text, so that no two texts look alike: an escape that somebody wrote differs from a real one, and only a plain space looks like one. */
export function showWhole(text) {
  return show(String(text).replace(/[\\"]/g, '\\$&').replace(/[^\S ]/gu, (ch) => '\\u{' + ch.codePointAt(0).toString(16) + '}'));
}

/** The first sign in `text` that plain words don't need, or ''. Plain are letters, marks, digits, punctuation, symbols, spaces and the ends of lines, as far as one sees them. */
export function notPlain(text) {
  // A line may end as on Windows. U+FE0F stands behind many emoji and asks for their coloured form.
  for (const ch of text.replace(/\r\n/g, '\n')) if (ch !== '\n' && ch !== '\ufe0f' && (UNSEEN.test(ch) || !/[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]/u.test(ch))) return ch;
  return '';
}

/** The same as `show` for a line on the screen: at most `most` signs of it. */
export function showShort(text, most = 300) {
  const all = String(text);
  // Two units make at most one sign, so nobody walks through a word of a million signs.
  const some = [...all.slice(0, most * 2)];
  return show(some.slice(0, most).join('')) + (some.length > most || all.length > most * 2 ? ' ...' : '');
}
