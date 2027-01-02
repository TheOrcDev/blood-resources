import { addressesIn, plainAt } from './words.mjs';

/**
 * The first field that stands twice in one object of `text`, or null. JSON.parse keeps the last one without a word, and somebody
 * who reads the file may see the first. `text` has to be JSON that JSON.parse has already taken.
 */
export function twice(text) {
  const open = [];
  const piece = /"(?:[^"\\]|\\.)*"|[{}[\]]/g;
  for (let m = piece.exec(text); m; m = piece.exec(text)) {
    const sign = m[0][0];
    if (sign === '{') open.push(new Set());
    else if (sign === '[') open.push(null);
    else if (sign === '}' || sign === ']') open.pop();
    else {
      const fields = open.at(-1);
      let after = piece.lastIndex;
      while (/\s/.test(text[after] ?? '')) after += 1;
      if (!fields || text[after] !== ':') continue;
      const field = JSON.parse(m[0]);
      if (fields.has(field)) return field;
      fields.add(field);
    }
  }
  return null;
}

const SPACE = /[ \t\n\r]*/y, WORD = /"[^"\\\0-\x1f]*(?:\\(?:["\\/bfnrt]|u[\da-fA-F]{4})[^"\\\0-\x1f]*)*"/y;
const VALUE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;

/**
 * The line in which `text` stops being JSON, from 1, or 0 if it is JSON to its end. JSON.parse says it only for some mistakes, and quotes the text, which a
 * stranger may have written: a number tells nothing of it. A comma that is missing shows only at the next word, often one line below.
 */
export function brokenLine(text) {
  const open = [];
  let at = 0, wants = 'value';
  const take = (piece) => { piece.lastIndex = at; if (!piece.test(text)) return false; at = piece.lastIndex; return true; };
  for (;;) {
    take(SPACE);
    const sign = text[at], inside = open.at(-1);
    if (wants === 'end' && inside === undefined) { if (at === text.length) return 0; break; }
    if (wants === 'end' && sign === ',') { at++; wants = inside === '{' ? 'name' : 'value'; }
    else if ((wants === 'end' || wants === 'first') && sign === (inside === '{' ? '}' : ']')) { at++; open.pop(); wants = 'end'; }
    else if (wants === 'end') break;
    else if (wants === 'name' || (wants === 'first' && inside === '{')) { if (!take(WORD)) break; take(SPACE); if (text[at] !== ':') break; at++; wants = 'value'; }
    else if (sign === '{' || sign === '[') { open.push(sign); at++; wants = 'first'; }
    else if (take(WORD) || take(VALUE)) wants = 'end';
    else break;
  }
  return text.slice(0, at).split(/\r\n|\r|\n/).length;
}

/** Whether `bytes` are words to their end: UTF-8 without any sign that only a program writes. */
export function isWords(bytes) {
  try { return !/[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { return false; }
}

/** The words in `bytes`, in each way that they may be meant. With a zero or a mark at the beginning they may have two bytes for each sign, in either order. */
export function readings(bytes) {
  const [a, b] = bytes;
  const all = [bytes.toString('utf8').replaceAll('\0', '')];
  if (bytes.includes(0) || (a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    const even = Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2)));
    all.push(even.toString('utf16le'), even.swap16().toString('utf16le'));
  }
  return all;
}

/**
 * Whether anything that somebody wrote in `text` is something like a mail address: each word of it as a program reads it, with its
 * escapes taken out. Names of fields count, and so does a field that stands there twice, of which JSON.parse gives only the last one.
 * It may be broken JSON: then what stands outside of the quotes counts as well. `text` may be the bytes of a file.
 */
export function addressInJson(text) {
  if (typeof text !== 'string') return readings(text).some(addressInJson);
  const all = text;
  // One without an end goes on to the last sign, so that nobody begins again at each quote in it.
  const word = /"[^"\\]*(?:\\[^][^"\\]*)*(?:"|\\?$)/g;
  const holds = (piece) => {
    const words = plainAt(piece);
    // The page of somebody at some hosts is https://host/@name, and Flickr's accounts are numbers with an @N in them. Neither is an address.
    // Only one @ in all of it can be that, and only in the path: not in the host, nor behind a ? or #.
    const one = words.indexOf('@') === words.lastIndexOf('@') && /^https:\/\/[^/?#\s]/i.test(words);
    const plain = one ? words.replace(/^([^?#\s]*\/)@(?=[^\s@])/, '$1').replace(/^(https:\/\/(?:www\.)?flickr\.com\/(?:photos|people)\/\d{5,12})@(?=N\d\d(?:[/?#]|$))/i, '$1') : words;
    return addressesIn(plain).length > 0;
  };
  for (const [piece] of all.matchAll(word)) {
    let words = '';
    try { words = JSON.parse(piece); } catch { words = piece.slice(1).replace(/"$/, '').replace(/\\u([0-9a-f]{4})/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16))); }
    if (holds(words)) return true;
  }
  return all.replace(word, '\n').split('\n').some(holds);
}
