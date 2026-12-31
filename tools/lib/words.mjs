// Signs that a reader does not see: they can hide words or turn the line.

const ZERO_WIDTH = new Set([
  0x00ad, // soft hyphen
  0x034f, // combining grapheme joiner
  0x180e, // mongolian vowel separator
  0x200b, // zero width space
  0x200c, // zero width non-joiner
  0x200d, // zero width joiner
  0x2060, // word joiner
  0x2061, // function application
  0x2062, // invisible times
  0x2063, // invisible separator
  0x2064, // invisible plus
  0xfeff, // zero width no-break space
]);

function isControl(cp) {
  return cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f);
}

function isBidi(cp) {
  return (
    cp === 0x061c ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069)
  );
}

function isTag(cp) {
  return cp >= 0xe0000 && cp <= 0xe007f;
}

function isHiddenSign(cp) {
  return isControl(cp) || ZERO_WIDTH.has(cp) || isBidi(cp) || isTag(cp);
}

/** Signs in `text` that nobody sees, each once, in the order they first appear. */
export function hidden(text) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const found = [];
  const seen = new Set();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (!isHiddenSign(cp) || seen.has(cp)) continue;
    seen.add(cp);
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
    if (isHiddenSign(cp) || cp === 0x2028 || cp === 0x2029) {
      out += '\\u{' + cp.toString(16) + '}';
      continue;
    }
    out += ch;
  }
  return out;
}
