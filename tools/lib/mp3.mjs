// What stands in the frames of an MP3 besides its sound. Each frame says how many bits its sound has. What is left over is filled up, and the
// fill may only be what encoders write: bits that are all the same or change each time, and the name LAME with its version in front of them.

/** The first frame of many files holds no sound: it says how long the file is, and which encoder wrote it. Where that begins, or -1. */
function infoAt(u8, frame) {
  const at = frame.start + sideEnd(frame);
  const word = String.fromCharCode(...u8.subarray(at, at + 4));
  return word === 'Xing' || word === 'Info' ? at : -1;
}

const sideAt = (frame) => frame.start + 4 + (frame.crc ? 2 : 0);
const sideEnd = (frame) => sideAt(frame) - frame.start + sideLong(frame);
/** Whether the check sum of a frame is right, if it has one. */
const sumFits = (u8, f) => !f.crc || u8[f.start + 4] * 256 + u8[f.start + 5] === crc16(u8, sideAt(f), f.start + sideEnd(f), crc16(u8, f.start + 2, f.start + 4, 0xffff, 0x8005), 0x8005);
const sideLong = ({ samples, sides }) => (samples === 1152 ? (sides === 1 ? 17 : 32) : sides === 1 ? 9 : 17);

/** The part with a 16-bit check sum, as the format and LAME count it. */
function crc16(u8, from, to, crc, poly, low) {
  for (let i = from; i < to; i++) {
    crc ^= low ? u8[i] : u8[i] << 8;
    for (let b = 0; b < 8; b++) crc = low ? (crc & 1 ? (crc >> 1) ^ poly : crc >> 1) : (crc & 0x8000 ? ((crc << 1) ^ poly) & 0xffff : crc << 1);
  }
  return crc;
}

const u32 = (u8, i) => ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
const zeros = (part) => part.every((x) => x === 0);

/** Whether the first frame says what such a frame says and nothing else: numbers that fit this very file, and zeros up to its end. */
function infoFits(u8, frames, at) {
  const first = frames[0], last = frames.at(-1), end = first.start + first.size;
  if (!zeros(u8.subarray(sideAt(first), at)) || u32(u8, at + 4) > 15) return false;
  const flags = u8[at + 7];
  let i = at + 8;
  if (flags & 1) { const n = u32(u8, i); if (n !== frames.length - 1 && n !== frames.length) return false; i += 4; }
  if (flags & 2) { if (u32(u8, i) !== last.start + last.size - first.start) return false; i += 4; }
  // How far the sound is at each hundredth of its time: it never goes back.
  if (flags & 4) { for (let k = 1; k < 100; k++) if (u8[i + k] < u8[i + k - 1]) return false; i += 100; }
  if (flags & 8) { if (u32(u8, i) > 100) return false; i += 4; }
  if (i > end) return false;
  if (zeros(u8.subarray(i, end))) return true;
  const who = String.fromCharCode(...u8.subarray(i, i + 9));
  if (i + 36 > end || !/^(?:LAME|Lav[cf])(?: lame|\d[\d.]*r? ?)?\0*$/.test(who)) return false;
  // LAME counts all that stands in front of its sum. ffmpeg always counts 190 bytes, and where the sum itself is one of them, it is still 0.
  const sum = u8[i + 34] * 256 + u8[i + 35], head = Uint8Array.from(u8.subarray(first.start, Math.max(first.start + 190, i + 36))), at34 = i + 34 - first.start;
  head[at34] = head[at34 + 1] = 0;
  return [at34, 190].some((long) => crc16(head, 0, long, 0, 0xa001, true) === sum) && zeros(u8.subarray(i + 36, end));
}

const LAME = [...'LAME'].map((c) => c.charCodeAt(0));

/** Where the fill that begins at bit `from` ends, at most at `to`: perhaps LAME's name, and then bits that follow one rule. */
function fillEnd(bit, from, to) {
  const byte = (at) => { let n = 0; for (let k = 0; k < 8; k++) n = n * 2 + bit(at + k); return n; };
  let at = from, n = 0;
  while (n < 4 && at + 8 <= to && byte(at) === LAME[n]) { at += 8; n += 1; }
  // The version: a few digits and dots.
  if (n === 4) for (let k = 0; k < 8 && at + 8 <= to; k++) { const c = byte(at); if (c !== 46 && (c < 48 || c > 57)) break; at += 8; }
  const turn = at + 1 < to ? bit(at) ^ bit(at + 1) : 0;
  at += 1;
  while (at < to && (bit(at) ^ bit(at - 1)) === turn) at += 1;
  return Math.min(at, to);
}

/** Whether all bits from `from` to `to` are fill. Two frames can meet there, each with one of its own. */
function isFill(bit, from, to) {
  const end = fillEnd(bit, from, to);
  if (end === to) return true;
  // The second one can begin with a bit or two that still suit the first.
  for (let back = 0; back < 5; back++) if (end - back > from && fillEnd(bit, end - back, to) === to) return true;
  return false;
}

/**
 * Goes through the frames. `info` is false if the first one claims to hold no sound and holds something else, `broken` is true if the frames
 * don't fit to each other, and `gaps` has each stretch of bits that is neither sound nor fill, by its place in `where`.
 */
export function readFrames(u8, frames) {
  const at = frames.length > 1 ? infoAt(u8, frames[0]) : -1, info = at < 0 || infoFits(u8, frames, at);
  const sound = at < 0 ? frames : frames.slice(1), where = [], gaps = [];
  // Of every frame, also of the first one without sound.
  let total = 0, broken = !frames.every((f) => sumFits(u8, f));
  for (const f of sound) total += f.size - sideEnd(f);
  // The bytes of all sounds in a row, as a player reads them: a sound can begin in the frame before its own.
  const row = new Uint8Array(total), bit = (i) => (row[i >> 3] >> (7 - (i & 7))) & 1;
  let pos = 0, end = 0;
  const gap = (to) => { if (to > end && !isFill(bit, end, to)) gaps.push([end, to]); };
  for (const f of sound) {
    const from = f.start + sideEnd(f), side = sideAt(f), data = u8.subarray(from, f.start + f.size);
    let b = side * 8;
    const take = (n) => { let r = 0; for (; n > 0; n--, b++) r = r * 2 + ((u8[b >> 3] >> (7 - (b & 7))) & 1); return r; };
    const full = f.samples === 1152, back = take(full ? 9 : 8);
    b += full ? (f.sides === 1 ? 5 : 3) + 4 * f.sides : f.sides;
    let long = 0;
    for (let k = 0; k < (full ? 2 : 1) * f.sides; k++) { long += take(12); b += full ? 47 : 51; }
    row.set(data, pos);
    where.push({ row: pos, file: from });
    const start = (pos - back) * 8;
    // At the front of a piece that was cut out of a longer one, the sound can begin before the file.
    if (start < end && !(start < 0 && end === 0)) broken = true;
    else gap(start);
    pos += data.length;
    if (start + long > pos * 8) broken = true;
    end = Math.max(end, start + long);
  }
  gap(pos * 8);
  return { info, broken, gaps, where };
}

/** The file with zeros in each of those gaps. */
export function emptyGaps(u8, { gaps, where }) {
  const out = Uint8Array.from(u8);
  let k = 0;
  for (const [from, to] of gaps) for (let i = from; i < to; i++) {
    while (k + 1 < where.length && where[k + 1].row <= i >> 3) k += 1;
    out[where[k].file + (i >> 3) - where[k].row] &= ~(0x80 >> (i & 7));
  }
  return out;
}
