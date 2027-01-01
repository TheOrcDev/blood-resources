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

// Other ways to write an @: the wide and the small one, and how it stands in a web address, in JSON, in a program and in HTML, and the word in brackets in front of a host.
const CODED = /[\uff20\ufe6b]|%(?:25)*40|%(?:25)*ef%(?:25)*bc%(?:25)*a0|\\u0040|\\uff20|\\x40|\\u\{0*40\}|&(?:amp;)*(?:#0*64(?!\d)|#x0*40(?![\da-f])|#65312|#xff20|commat);?| ?[([{<] ?at ?[)\]}>] ?(?=[a-z0-9-]{2,63}\.)/gi;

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

const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const IN_FRONT = new Set([...'._+%-'].map((c) => c.charCodeAt(0)));
const isSign = (c) => isLetter(c) || (c >= 48 && c <= 57);

/**
 * Whether something like a mail address stands in the plain bytes of a file, whatever kind it is and wherever it stands: three letters or
 * digits, also with . _ + % and -, an @, and a host with a part of two or more in front of a dot and two letters. Also with a 0 between all of them, as some programs write words.
 * It is one net under the lists of parts, not the other way round: a file is good only if it has nothing but the parts that show or play it.
 */
export function bytesHoldAddress(bytes) {
  for (let at = bytes.indexOf(64); at >= 0; at = bytes.indexOf(64, at + 1)) if (standsAround(bytes, at, 1) || standsAround(bytes, at, 2)) return true;
  return false;
}

function standsAround(bytes, at, step) {
  // With a step of 2, each byte between two signs is 0.
  const sign = (k) => (step === 1 || bytes[at + 2 * k - Math.sign(k)] === 0 ? bytes[at + step * k] : undefined);
  for (let k = -1; k >= -3; k--) if (!isSign(sign(k)) && !IN_FRONT.has(sign(k))) return false;
  // No host is longer than 253 signs.
  for (let k = 1, long = 0; k < 256; k++) {
    const c = sign(k);
    if (c === 46) {
      if (long >= 2 && isLetter(sign(k + 1)) && isLetter(sign(k + 2))) return true;
      long = 0;
    } else if (isSign(c) || c === 45) long += 1;
    else return false;
  }
  return false;
}

/** Whether the name of a file holds something like a mail address. Each folder in it is a name of its own. */
export function nameHoldsAddress(name) {
  const all = String(name);
  // No honest path is that long. In doubt it holds one.
  if (all.length > 4096) return plainAt(all).includes('@');
  return all.split('/').some((part) => addressesIn(part).length > 0);
}
