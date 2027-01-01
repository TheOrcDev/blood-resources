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

export const GITHUB = 'noreply@github.com';
const HIDDEN = /^(?:\d{1,12}\+)?([a-z0-9-]{1,39}(?:\[bot\])?)@users\.noreply\.github\.com$/i;
const NOBODY = /^(?:noreply@(?:github|anthropic|openai)\.com|[\w-]{1,80}@\d{1,2}x\.(?:png|jpe?g|webp))$/i;

/** The account in one of GitHub's hidden addresses, or undefined. */
export function hiddenLogin(address) {
  return HIDDEN.exec(address)?.[1];
}

// Other ways to write an @: the wide and the small one, and how it stands in a web address, in JSON, in a program and in HTML.
const CODED = /[\uff20\ufe6b]|%(?:25)*40|%(?:25)*ef%(?:25)*bc%(?:25)*a0|\\u0040|\\uff20|\\x40|\\u\{0*40\}|&(?:amp;)*(?:#0*64(?!\d)|#x0*40(?![\da-f])|#65312|#xff20|commat);?/gi;

/** `words` with each of them as a plain @. */
export const plainAt = (words) => words.replace(CODED, '@');

// "@ 44.1 kHz", "@1.5x", "@ 20:30", "three@0.170.0": a number behind it, which is no host. Four numbers are one.
const NUMBER = /^\d+(?:[.:/]\d+){0,2} ?(?:x|k?hz|fps|bpm|px|ms|s|k|am|pm)?(?=$|[\s,;)!?"']|\.(?:\s|$))/i;

/**
 * Whatever in `words` may be somebody's mail address: where it begins and ends, and whether it is `whole`, so that it can be cut out. In
 * doubt it is one. None are GitHub's hidden ones, a few that reach nobody, the `@2x.png` in a picture's name, and an @ before a name or between words.
 */
export function addressesIn(words) {
  const text = plainAt(words);
  // Written in another way it is not cut out, but all of the words are left out.
  if (text !== words) return addressesIn(text).length ? [{ from: 0, end: words.length, whole: false }] : [];
  const found = [];
  // No honest name or message is that long, and each @ in it would be looked at.
  if (text.length > 20_000 && text.includes('@')) return [{ from: 0, end: words.length, whole: false }];
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    const before = text.slice(Math.max(0, i - 400), i);
    const after = text.slice(i + 1, i + 401);
    // An apostrophe may stand in a mailbox's name, so it ends nothing. The hidden address of a bot has brackets in its name: 1+name[bot]@..
    const left = /(?:[^\s<>(),;:"[\]]+\[bot\]|[^\s<>(),;:"[\]]*)$/i.exec(before)[0];
    const right = /^[^\s<>(),;:"'[\]]*/.exec(after)[0].replace(/\.+$/, '');
    // A harmless one stands alone: what touches it may make a longer one of it, which is somebody's.
    const alone = /(?:^|[\s<([,;:"])$/.test(before.slice(0, before.length - left.length)) && /^\.*(?:$|[\s>)\],;:"'])/.test(after.slice(right.length));
    if (alone && (hiddenLogin(`${left}@${right}`) || NOBODY.test(`${left}@${right}`))) { i += right.length; continue; }
    if (NUMBER.test(after.trimStart())) continue;
    // "@someone", "a door @ home": an address only if something like a domain follows, or if a quoted name or a bracket touches it.
    if ((!left || !right) && !/^\s*\S*[.:]\S/.test(after) && !/["')\]>]$/.test(before)) continue;
    // It can be cut out only if it is clear where it begins and ends: else words beside it would fall away with it.
    const host = /^[\p{L}\p{M}\p{N}.-]*/u.exec(after)[0].replace(/\.+$/, '');
    const whole = /^[\p{L}\p{M}\p{N}._+-]{1,200}$/u.test(left) && host !== '' && host.length < 300 && /^\.*(?:$|[\s>),;:"'\]])/.test(after.slice(host.length));
    found.push({ from: i - left.length, end: i + 1 + host.length, whole });
  }
  return found;
}

/** Whether the name of a file holds something like a mail address. Each folder in it is a name of its own. */
export function nameHoldsAddress(name) {
  const all = String(name);
  // No honest path is that long. In doubt it holds one.
  if (all.length > 4096) return plainAt(all).includes('@');
  return all.split('/').some((part) => addressesIn(part).length > 0);
}

/** The name of a file, a field or a tag for a line on the screen, or that it holds something like a mail address. Never an @. */
export function showPath(name) {
  return nameHoldsAddress(name) ? '(a name with something like a mail address in it, not shown)' : showShort(name).replaceAll('@', '\\u{40}');
}

/** How the name of a file ends that a part of a model may be called after. None of them ends a host. */
export const FILE_END = 'fbx|obj|blend|glb|gltf|dae|png|jpe?g|tga|psd|exr';
const NO_HOST = new RegExp(`@(?:(?!\\s*[^\\s@]*\\.(?:\\p{L}|\\d+\\.\\d+\\.\\d))|(?=[\\p{L}\\p{N}_-]+\\.(?:${FILE_END})(?:\\.\\d{3})?(?![\\p{L}\\p{N}.@_-])))`, 'giu');
/** `words` of a model without each @ that has no name with a point behind it: its parts are called hero@walk, hero@walk.001, or that with the end of a file. */
export const pointed = (words) => words.replace(NO_HOST, ' ');

/** The same for words out of a file. `only` may take away what is none there. */
export function showWords(text, only = (words) => words) {
  return addressesIn(only(String(text))).length ? '(words with something like a mail address in them, not shown)' : showShort(text).replaceAll('@', '\\u{40}');
}

/** All of a text like `showWhole`, without any @, so that no address can be read or copied from it. What stands at `found` is left out, and it says so. */
export function showNoAddress(text, found = []) {
  let out = '';
  let at = 0;
  const part = (s) => showWhole(s).replaceAll('@', '\\u{40}');
  for (const a of found) { out += `${part(text.slice(at, a.from))}\\(a mail address, not shown\\)`; at = a.end; }
  return out + part(text.slice(at));
}

/** The same as `show` for a line on the screen: at most `most` signs of it. */
export function showShort(text, most = 300) {
  const all = String(text);
  // Two units make at most one sign, so nobody walks through a word of a million signs.
  const some = [...all.slice(0, most * 2)];
  return show(some.slice(0, most).join('')) + (some.length > most || all.length > most * 2 ? ' ...' : '');
}
