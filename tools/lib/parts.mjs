// Where a mail address may stand in a file of any kind. Loosely looked for where people write words, and strictly in all other bytes: packed
// pictures and sounds look like chance, and chance makes something like an address now and then. A gift would wait for it for good.
import { addressInJson } from './json.mjs';
import { addressesIn, FILE_END, plainAt, pointed } from './words.mjs';

const MOST_WORDS = 1024 * 1024;
const MOST_TEXT = 64 * 1024;
const MOST_PARTS = 100_000;
const EDGE = 4096;
const BIN = 0x004e4942;
const JSON_PART = 0x4e4f534a;
// The endings that most addresses have. In the bytes of a picture itself no other is looked for.
const ENDINGS = new Set('com net org edu gov info biz io dev app ai me co uk de fr it es nl be ch at pl se no dk fi cz ru ua jp cn kr in br ca au nz eu us tv xyz online site tech'.split(' '));

/** Whether somebody wrote these bytes as words: UTF-8 without a zero, or two bytes for each sign. */
export function isWords(bytes) {
  const [a, b] = bytes;
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) return true;
  if (!bytes.includes(0)) { try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch { return false; } }
  // Plain words in two bytes have a zero in every other place, and hardly one in between.
  const zeros = [0, 0];
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i] === 0) zeros[i % 2] += 1;
  return Math.max(...zeros) >= bytes.length / 4 && Math.min(...zeros) <= bytes.length / 50;
}

/** The fields of a sound's tag: those that hold words into `words`, and the picture and all else into `text`. */
function tagParts(b, words, text) {
  const old = b[3] === 2, long = old ? 3 : 4, head = old ? 6 : 10, safe = (at) => (b[at] & 127) << 21 | (b[at + 1] & 127) << 14 | (b[at + 2] & 127) << 7 | (b[at + 3] & 127);
  const all = b.subarray(0, 10 + safe(6));
  let at = 10;
  for (let n = 0; n < 1000 && at + head <= all.length; n += 1) {
    const id = all.toString('latin1', at, at + long);
    if (!/^[A-Z][A-Z0-9]+$/.test(id)) break;
    const end = at + head + (old ? all.readUIntBE(at + 3, 3) : b[3] === 4 ? safe(at + 4) : all.readUInt32BE(at + 4));
    (/^(?:[TW]|COM|ULT|USLT|USER|IPL)/.test(id) ? words : text).push(all.subarray(at + head, end));
    at = end;
  }
  if (at < all.length) text.push(all.subarray(at));
}

/**
 * The parts of a model, a picture or a sound in which words may stand: `json` of a model, `words` that somebody or a program wrote, `text`
 * where words and numbers stand together, and `edges`, what a file begins and ends with. Broken files too, as far as it goes: `cut` says that
 * it has more parts than anybody reads.
 */
export function wordParts(b) {
  const json = [], words = [], text = [], edges = [b.subarray(0, EDGE), b.subarray(Math.max(EDGE, b.length - EDGE))];
  let cut = false;
  const word = (at) => b.toString('latin1', at, at + 4);
  const walk = (at, step) => { for (let n = 0; at >= 0 && at + 8 <= b.length; n += 1) { if (n === MOST_PARTS) { cut = true; return; } at = step(at); } };
  if (word(0) === 'glTF') {
    walk(12, (at) => {
      const end = at + 8 + b.readUInt32LE(at), kind = b.readUInt32LE(at + 4);
      if (kind !== BIN) (kind === JSON_PART ? json : text).push(b.subarray(at + 8, end));
      return end;
    });
  } else if (word(0) === '\x89PNG') {
    walk(8, (at) => {
      const end = at + 8 + b.readUInt32BE(at);
      const kind = word(at + 4), part = b.subarray(at + 8, end);
      // Behind its name, a zero and a 1 the words of an iTXt are packed.
      if (kind === 'tEXt' || (kind === 'iTXt' && part[part.indexOf(0) + 1] !== 1)) words.push(part);
      else if (!/^(?:IDAT|fdAT)$/.test(kind)) text.push(part);
      return end + 4;
    });
  } else if (word(0) === 'RIFF') {
    walk(12, (at) => {
      const long = b.readUInt32LE(at + 4), end = at + 8 + long;
      const kind = word(at), part = b.subarray(at + 8, end);
      if (/^id3 $/i.test(kind)) tagParts(part, words, text);
      else if (/^(?:LIST|XMP |iXML)$/.test(kind)) words.push(part);
      else if (!/^(?:data|VP8 |VP8L|ALPH|ANMF)$/.test(kind)) text.push(part);
      return end + (long % 2);
    });
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    // The picture itself begins at its first scan, and all that is said about it stands before.
    walk(2, (at) => {
      if (b[at] !== 0xff || b[at + 1] === 0xda || b[at + 1] === 0xd9) return -1;
      const end = at + 2 + b.readUInt16BE(at + 2), part = b.subarray(at + 4, end);
      (b[at + 1] === 0xfe || part.toString('latin1', 0, 20) === 'http://ns.adobe.com/' ? words : text).push(part);
      return end;
    });
  } else if (word(0).startsWith('ID3')) {
    tagParts(b, words, text);
  } else if (!(b[0] === 0xff && b[1] >= 0xe0)) {
    // Nothing that we know, and no sound that begins without a tag. No gift ends well with it, so it is read as words, as far as that goes.
    if (b.length <= MOST_WORDS) text.push(b); else cut = true;
  }
  // The older tags of a sound stand at its end.
  if (b.length > 128 && b.toString('latin1', b.length - 128, b.length - 125) === 'TAG') words.push(b.subarray(b.length - 125));
  if (edges[1].includes('APETAGEX')) text.push(edges[1]);
  return { json, words, text, edges, cut };
}

const FILE = new RegExp(`\\.(?:${FILE_END})$`, 'i');
// Each part of a host in small letters, perhaps after a large one, or in large ones alone.
const even = (host) => host.split('.').every((part) => /^(?:[A-Z]?[a-z0-9-]*|[A-Z0-9-]+)$/.test(part));

/**
 * Whether `text` holds something that can only be a mail address. `how`: 'any' where words stand, in whatever letters. 'even' where they may
 * stand, and 'strict' in packed bytes: one that chance hardly makes.
 */
function plainOne(text, how) {
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    if (!/[a-z0-9._%+-]/i.test(text[i - 1] ?? '') || !/[a-z0-9]/i.test(text[i + 1] ?? '')) continue;
    const left = /[a-z0-9._%+-]*$/i.exec(text.slice(Math.max(0, i - 64), i))[0];
    const host = /^(?:[a-z0-9-]+\.)+[a-z]{2,24}/i.exec(text.slice(i + 1, i + 200))?.[0] ?? '';
    const name = host.lastIndexOf('.');
    if (name < 1 || FILE.test(host) || (how !== 'any' && !even(host))) continue;
    // The name of a field may touch a hidden address here. Nobody has a mailbox at that host.
    if (/^users\.noreply\.github\.com$/i.test(host)) continue;
    if (how === 'strict' ? left.length < 3 || name < 2 || !ENDINGS.has(host.slice(name + 1).toLowerCase()) : left.length + name < 4) continue;
    if (addressesIn(`${left}@${host}`).length) return true;
  }
  return false;
}

/** `b` as words of two bytes for each sign, in both orders and wherever they begin. Chance makes no address there: each sign needs a zero. */
function* wide(b) {
  for (const from of [0, 1]) {
    const pairs = Buffer.from(b.subarray(from, b.length - ((b.length - from) % 2)));
    yield pairs.toString('utf16le');
    yield pairs.swap16().toString('utf16le');
  }
}

/** Whether words that stand between zeros, brackets and other signs of a program hold an address, written in whatever way, in one or two bytes for each sign. */
function addressInWords(part) {
  const all = [part.toString('utf8'), part.toString('latin1'), ...(part.includes(0) ? wide(part) : [])];
  return all.some((text) => addressInJson(text.replace(/[\0-\x1f<>]+/g, '\n'), pointed));
}

/**
 * Looks through a file, whatever it is and whether or not it is well. `address`: it holds something like a mail address. `cut`: there is more in
 * it where words stand than is read here. For pictures and sounds this is a net and no proof.
 */
export function searchFile(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const plain = isWords(b);
  if (plain && b.length <= MOST_WORDS) return { address: addressInJson(b), cut: false };
  const { json, words, text, edges, cut } = wordParts(b);
  const found = () => {
    if (json.some((part) => addressInJson(part.subarray(0, MOST_WORDS), pointed))) return true;
    if (words.some((part) => addressInWords(part.subarray(0, MOST_WORDS)))) return true;
    for (const part of text) {
      // A picture in a tag is as good as chance, and a long one holds many signs. Words begin with a name and a zero.
      const how = part.length <= MOST_TEXT || isWords(part) || isWords(part.filter((sign) => sign !== 0)) ? 'any' : 'even';
      if (plainOne(plainAt(part.toString('latin1')), how) || plainOne(plainAt(part.toString('utf8')), how)) return true;
    }
    if (edges.some((part) => plainOne(part.toString('latin1'), 'even'))) return true;
    if (b.includes(0)) for (const all of wide(b)) if (plainOne(plainAt(all), 'any')) return true;
    return plainOne(b.toString('latin1'), 'strict');
  };
  return { address: found(), cut: cut || plain || [...json, ...words].some((part) => part.length > MOST_WORDS) };
}

/** Whether it holds something like a mail address, as far as it is read. */
export const addressInFile = (bytes) => searchFile(bytes).address;
