// Where a mail address may stand in a file of any kind. Loosely looked for where people write words, and strictly in all other bytes: packed
// pictures and sounds look like chance, and chance makes something like an address now and then. A gift would wait for it for good.
import { addressInJson } from './json.mjs';
import { addressesIn, pointed } from './words.mjs';

const MOST_WORDS = 1024 * 1024;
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

/** The parts of a model, a picture or a sound in which words may stand: `json` of a model, and `other`. Broken files too, as far as it goes. */
export function wordParts(b) {
  const json = [];
  // What a file begins and ends with: most tags of sounds, and whatever was put behind a picture.
  const other = [b.subarray(0, EDGE), b.subarray(Math.max(EDGE, b.length - EDGE))];
  const word = (at) => b.toString('latin1', at, at + 4);
  const walk = (at, step) => { for (let n = 0; at >= 0 && at + 8 <= b.length && n < 100_000; n += 1) at = step(at); };
  if (word(0) === 'glTF') {
    walk(12, (at) => {
      const end = at + 8 + b.readUInt32LE(at), kind = b.readUInt32LE(at + 4);
      if (kind !== BIN) (kind === JSON_PART ? json : other).push(b.subarray(at + 8, end));
      return end;
    });
  } else if (word(0) === '\x89PNG') {
    walk(8, (at) => {
      const end = at + 8 + b.readUInt32BE(at);
      if (!/^(?:IDAT|fdAT)$/.test(word(at + 4))) other.push(b.subarray(at + 8, end));
      return end + 4;
    });
  } else if (word(0) === 'RIFF') {
    walk(12, (at) => {
      const long = b.readUInt32LE(at + 4), end = at + 8 + long;
      if (!/^(?:data|VP8 |VP8L|ALPH|ANMF)$/.test(word(at))) other.push(b.subarray(at + 8, end));
      return end + (long % 2);
    });
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    // The picture itself begins at its first scan, and all that is said about it stands before.
    walk(2, (at) => {
      if (b[at] !== 0xff || b[at + 1] === 0xda || b[at + 1] === 0xd9) return -1;
      const end = at + 2 + b.readUInt16BE(at + 2);
      other.push(b.subarray(at + 4, end));
      return end;
    });
  } else if (word(0).startsWith('ID3')) {
    other.push(b.subarray(10, 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127))));
  }
  return { json, other };
}

/** Whether `text` holds something that can only be a mail address. `strict`: and one that chance doesn't make. */
function plainOne(text, strict) {
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    if (!/[a-z0-9._%+-]/i.test(text[i - 1] ?? '') || !/[a-z0-9]/i.test(text[i + 1] ?? '')) continue;
    const left = /[a-z0-9._%+-]*$/i.exec(text.slice(Math.max(0, i - 64), i))[0];
    const host = /^(?:[a-z0-9-]+\.)+[a-z]{2,24}/i.exec(text.slice(i + 1, i + 200))?.[0] ?? '';
    const name = host.lastIndexOf('.');
    // Small letters, perhaps after a large one, or large ones alone.
    if (name < 1 || !/^(?:[A-Z]?[a-z0-9.-]+|[A-Z0-9.-]+)$/.test(host)) continue;
    // In the raw bytes the name of a part may touch a hidden address. Nobody has a mailbox at that host.
    if (strict && /^users\.noreply\.github\.com$/i.test(host)) continue;
    if (strict ? left.length < 3 || name < 2 || !ENDINGS.has(host.slice(name + 1).toLowerCase()) : left.length + name < 4) continue;
    if (addressesIn(`${left}@${host}`).length) return true;
  }
  return false;
}

/** Whether a file holds something like a mail address, whatever it is and whether or not it is well. For pictures and sounds this is a net and no proof. */
export function addressInFile(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  if (b.length <= MOST_WORDS && isWords(b)) return addressInJson(b);
  const { json, other } = wordParts(b);
  if (json.some((part) => addressInJson(part.subarray(0, MOST_WORDS), pointed))) return true;
  const beside = Buffer.concat(other.flatMap((part) => [part, Buffer.from('\n\n')]));
  // One or two bytes for each sign, wherever it begins.
  if ([beside.toString('latin1'), beside.toString('utf16le'), beside.subarray(1).toString('utf16le')].some((text) => plainOne(text, false))) return true;
  return plainOne(b.toString('latin1'), true);
}
