// Check a sound or a piece of music. Called by tools/check.mjs (#1).
// facts.wave is what the page (#5) draws for a .wav.

import { emptyGaps, readFrames } from './mp3.mjs';
import { say } from './say.mjs';

const LIMIT_BYTES = 6_000_000;
const SOUND_SECONDS = 30;
const MUSIC_SECONDS = 6 * 60;
const WAVE_BINS = 64;
const PCM = 1;
const BITS = 16;

const MPEG1_L3_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_L3_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const MPEG1_HZ = [44100, 48000, 32000];
const MPEG2_HZ = [22050, 24000, 16000];
const MPEG25_HZ = [11025, 12000, 8000];

const AGAIN = say(700);
export function look(bytes, name, opts = {}) {
  const u8 = asU8(bytes);
  const kind = opts.kind;
  const problems = [];
  const looks = [];
  const facts = {};

  if (u8.length > LIMIT_BYTES) {
    problems.push({
      what: say(701, mb(u8.length)),
      fix: say(702),
      limit: true,
    });
  }

  const named = typeFromName(name), type = typeFromBytes(u8) || named;
  if (named && named !== type) problems.push({ what: say(705, type === 'wav' ? say(703) : say(704)), fix: say(708, type === 'wav' ? say(706) : say(707)), limit: true });
  if (type === 'wav') {
    const wav = readWav(u8);
    if (wav.fatal) problems.push(wav.fatal);
    else {
      Object.assign(facts, wav.facts);
      looks.push(...wav.looks);
      problems.push(...wav.problems);
      if (wav.facts.loudest === 0) {
        problems.push({
          what: say(709),
          fix: say(710),
          limit: true,
        });
      }
    }
  } else if (type === 'mp3') {
    const mp3 = readMp3(u8);
    if (mp3.fatal) problems.push(mp3.fatal);
    else {
      Object.assign(facts, mp3.facts);
      looks.push(...mp3.looks);
      problems.push(...mp3.problems);
    }
  } else {
    problems.push({
      what: say(711),
      fix: say(712),
    });
  }

  if (typeof facts.seconds === 'number') {
    const limit = kind === 'music' ? MUSIC_SECONDS : SOUND_SECONDS;
    const label = kind === 'music' ? say(713) : say(714);
    if (facts.seconds > limit) {
      problems.push({
        what: say(715, tenth(facts.seconds), limit, label),
        fix: say(716),
        limit: true,
      });
    }
    facts.seconds = tenth(facts.seconds);
  }

  return { facts, looks, problems };
}

export function clean(bytes) {
  const u8 = asU8(bytes);
  const type = typeFromBytes(u8);
  if (type === 'wav') return cleanWav(u8);
  if (type === 'mp3') return cleanMp3(u8);
  return {
    bytes: u8,
    removed: [],
    left: [{ what: say(717), why: say(718) }],
  };
}

function asU8(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  return new Uint8Array(bytes);
}

function typeFromName(name) {
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.wav')) return 'wav';
  if (n.endsWith('.mp3')) return 'mp3';
  return '';
}

function typeFromBytes(u8) {
  if (isWavHead(u8)) return 'wav';
  if (isMp3ish(u8)) return 'mp3';
  return '';
}

function isWavHead(u8) {
  return u8.length >= 12 && four(u8, 0) === 'RIFF' && four(u8, 8) === 'WAVE';
}

function isMp3ish(u8) {
  return id3v2At(u8, 0) !== null || apeHeaderAt(u8, 0) !== null || frameAt(u8, 0) !== null;
}

function readWav(u8) {
  const looks = [];
  const problems = [];
  if (!isWavHead(u8)) {
    return { fatal: { what: say(719), fix: say(720) } };
  }

  const declared = u32(u8, 4);
  // Size in the head is often 0 or a lie, so walk the real bytes.
  if (declared === 0) {
    looks.push({
      what: say(721),
      fix: say(722),
    });
  }

  const chunks = [];
  // The size in the head is that of the file, or none if the sound was written in one go.
  let loose = ![0, 0xffffffff, u8.length - 8].includes(declared);
  let i = 12;
  while (i + 8 <= u8.length) {
    const id = four(u8, i);
    const size = u32(u8, i + 4);
    const dataStart = i + 8;
    if (dataStart + size > u8.length) {
      if (id === 'fmt ' || id === 'data') {
        return {
          fatal: {
            what: say(723, id.trim()),
            fix: say(724),
          },
        };
      }
      break;
    }
    chunks.push({ id, size, start: i, dataStart });
    i = dataStart + size;
    if (size % 2 === 1 && i < u8.length) {
      if (u8[i] !== 0) loose = true;
      i += 1;
    }
  }
  const leftover = u8.length - i;
  if (leftover > 0) {
    problems.push({
      what: say(725, leftover),
      fix: AGAIN,
    });
  }

  const fmtChunks = chunks.filter((c) => c.id === 'fmt ');
  const dataChunks = chunks.filter((c) => c.id === 'data');
  for (const c of chunks) {
    if (c.id !== 'fmt ' && c.id !== 'data') {
      problems.push({
        what: say(726, labelPart(c.id)),
        fix: AGAIN,
      });
    }
  }
  if (fmtChunks.length === 0) {
    return { fatal: { what: say(727), fix: say(728) } };
  }
  if (dataChunks.length === 0) {
    return { fatal: { what: say(729), fix: say(724) } };
  }
  if (fmtChunks.length > 1) {
    problems.push({
      what: say(730),
      fix: say(724),
    });
  }
  if (dataChunks.length > 1) {
    problems.push({
      what: say(731),
      fix: say(724),
    });
  }

  const fmt = parseFmt(u8, fmtChunks[0]);
  if (fmt.error) return { fatal: fmt.error };

  const data = dataChunks[0];
  if (loose || data.size % (fmt.sides * 2)) problems.push({ what: say(756), fix: say(724) });
  const measured = measurePcm(u8, data.dataStart, data.size, fmt.sides);
  const seconds = fmt.rate ? measured.frames / fmt.rate : 0;

  return {
    looks,
    problems,
    facts: {
      seconds,
      rate: fmt.rate,
      sides: fmt.sides,
      loudest: measured.loudest,
      wave: measured.wave,
    },
  };
}

function parseFmt(u8, chunk) {
  if (chunk.size < 16) {
    return { error: { what: say(732), fix: say(728) } };
  }
  const format = u16(u8, chunk.dataStart);
  const sides = u16(u8, chunk.dataStart + 2);
  const rate = u32(u8, chunk.dataStart + 4);
  const byteRate = u32(u8, chunk.dataStart + 8);
  const align = u16(u8, chunk.dataStart + 12);
  const bits = u16(u8, chunk.dataStart + 14);
  if (format !== PCM) {
    return { error: { what: say(733), fix: say(728) } };
  }
  if (bits !== BITS) {
    return {
      error: {
        what: say(734, bits),
        fix: say(728),
      },
    };
  }
  if (sides !== 1 && sides !== 2) {
    return {
      error: {
        what: say(735, sides),
        fix: say(736),
      },
    };
  }
  if (!rate) {
    return { error: { what: say(737), fix: say(724) } };
  }
  if (rate < 8000 || rate > 96000) {
    return { error: { what: say(738, rate), fix: say(739) } };
  }
  // Some programs write two more bytes, both 0. Anything else in there is no part of a sound.
  const more = u8.subarray(chunk.dataStart + 16, chunk.dataStart + chunk.size);
  if (more.length !== 0 && !(more.length === 2 && more[0] === 0 && more[1] === 0)) {
    return { error: { what: say(740), fix: say(741) } };
  }
  const wantAlign = sides * (BITS / 8);
  const wantByteRate = rate * wantAlign;
  if (align !== wantAlign || byteRate !== wantByteRate) {
    return {
      error: {
        what: say(742),
        fix: say(728),
      },
    };
  }
  return { format, sides, rate, bits };
}

function measurePcm(u8, start, size, sides) {
  const frameBytes = sides * 2;
  const frames = Math.floor(size / frameBytes);
  const wave = new Array(WAVE_BINS).fill(0);
  let maxAbs = 0;
  if (frames === 0) return { frames: 0, loudest: 0, wave };

  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let b = 0; b < WAVE_BINS; b++) {
    let a = Math.floor((b * frames) / WAVE_BINS);
    let z = Math.floor(((b + 1) * frames) / WAVE_BINS);
    if (z <= a && a < frames) z = a + 1;
    let peak = 0;
    for (let f = a; f < z; f++) {
      for (let c = 0; c < sides; c++) {
        const s = Math.abs(view.getInt16(start + (f * sides + c) * 2, true));
        if (s > peak) peak = s;
        if (s > maxAbs) maxAbs = s;
      }
    }
    wave[b] = peak / 32768;
  }
  return { frames, loudest: maxAbs / 32768, wave };
}

function cleanWav(u8) {
  if (!isWavHead(u8)) {
    return {
      bytes: u8,
      removed: [],
      left: [{ what: say(719), why: say(720) }],
    };
  }
  const removed = [];
  const kept = [];
  let i = 12;
  while (i + 8 <= u8.length) {
    const id = four(u8, i);
    const size = u32(u8, i + 4);
    const dataStart = i + 8;
    if (dataStart + size > u8.length) {
      if (id === 'fmt ' || id === 'data') {
        return {
          bytes: u8,
          removed,
          left: [{ what: say(723, id.trim()), why: say(724) }],
        };
      }
      break;
    }
    let next = dataStart + size;
    if (size % 2 === 1 && next < u8.length) next += 1;
    if (id === 'fmt ' || id === 'data') kept.push(u8.subarray(i, next));
    else removed.push(say(743, labelPart(id)));
    i = next;
  }
  const leftover = u8.length - i;
  if (leftover > 0) removed.push(say(744, leftover));
  if (removed.length === 0) return { bytes: u8, removed: [], left: [] };

  let body = 4;
  for (const part of kept) body += part.length;
  const out = new Uint8Array(8 + body);
  out[0] = 0x52; out[1] = 0x49; out[2] = 0x46; out[3] = 0x46;
  writeU32(out, 4, body);
  out[8] = 0x57; out[9] = 0x41; out[10] = 0x56; out[11] = 0x45;
  let o = 12;
  for (const part of kept) {
    out.set(part, o);
    o += part.length;
  }
  return { bytes: out, removed, left: [] };
}

function readMp3(u8) {
  const scan = scanMp3(u8);
  if (scan.fatal) return { fatal: scan.fatal };
  const problems = [];
  for (const tag of scan.tags) {
    problems.push({
      what: say(745, tag.what),
      fix: AGAIN,
    });
  }
  if (scan.leftover > 0) {
    problems.push({
      what: say(725, scan.leftover),
      fix: AGAIN,
    });
  }
  if (scan.frames.length === 0) {
    return { fatal: { what: say(746), fix: say(747) } };
  }
  if (!scan.fatal) {
    const inside = readFrames(u8, scan.frames);
    if (inside.broken) problems.push({ what: say(753), fix: say(724) });
    if (!inside.info || inside.gaps.length) problems.push({ what: say(754), fix: AGAIN });
  }
  const first = scan.frames[0];
  let samples = 0;
  for (const f of scan.frames) samples += f.samples;
  if (scan.frames.some((f) => f.rate !== first.rate || f.sides !== first.sides)) {
    problems.push({
      what: say(748),
      fix: say(749),
    });
  }
  const seconds = first.rate ? samples / first.rate : 0;
  return {
    looks: [],
    problems,
    facts: {
      seconds,
      rate: first.rate,
      sides: first.sides,
    },
  };
}

function cleanMp3(u8) {
  const scan = scanMp3(u8);
  if (scan.fatal) {
    return {
      bytes: u8,
      removed: [],
      left: [{ what: scan.fatal.what, why: scan.fatal.fix }],
    };
  }
  const removed = [];
  for (const tag of scan.tags) removed.push(tag.what);
  if (scan.leftover > 0) removed.push(say(744, scan.leftover));
  const inside = scan.frames.length ? readFrames(u8, scan.frames) : null, filled = inside && !inside.broken && (!inside.info || inside.gaps.length > 0);
  if (filled) removed.push(say(755));
  if (removed.length === 0) return { bytes: u8, removed: [], left: [] };
  if (scan.frames.length === 0) {
    return {
      bytes: u8,
      removed,
      left: [{ what: say(746), why: say(747) }],
    };
  }
  const from = filled ? emptyGaps(u8, inside) : u8;
  if (filled && !inside.info) scan.frames.shift();
  let total = 0;
  for (const f of scan.frames) total += f.size;
  const out = new Uint8Array(total);
  let o = 0;
  for (const f of scan.frames) {
    out.set(from.subarray(f.start, f.start + f.size), o);
    o += f.size;
  }
  return { bytes: out, removed, left: [] };
}

function scanMp3(u8) {
  const tags = [];
  let i = 0;

  const id3 = id3v2At(u8, 0);
  if (id3) {
    tags.push({ kind: 'ID3', start: 0, end: id3.end, what: say(750) });
    i = id3.end;
  }
  const apeStart = apeHeaderAt(u8, i);
  if (apeStart) {
    tags.push({ kind: 'APE', start: apeStart.start, end: apeStart.end, what: say(751) });
    i = apeStart.end;
  }

  const frames = [];
  while (i + 4 <= u8.length) {
    const frame = frameAt(u8, i);
    if (!frame) break;
    if (i + frame.size > u8.length) {
      return {
        fatal: { what: say(752), fix: say(724) },
      };
    }
    frames.push({ start: i, ...frame });
    i += frame.size;
  }

  let end = u8.length;
  if (end - 128 >= i && isId3v1(u8, end - 128)) {
    tags.push({ kind: 'ID3', start: end - 128, end, what: say(750) });
    end -= 128;
  }
  const apeFoot = apeFooterEndingAt(u8, end);
  if (apeFoot && apeFoot.start >= i) {
    tags.push({ kind: 'APE', start: apeFoot.start, end: apeFoot.end, what: say(751) });
    end = apeFoot.start;
  } else {
    const apeMid = apeHeaderAt(u8, i);
    if (apeMid && apeMid.end <= end) {
      tags.push({ kind: 'APE', start: apeMid.start, end: apeMid.end, what: say(751) });
      end = apeMid.start;
    }
  }

  const leftover = Math.max(0, end - i);
  return { tags, frames, leftover };
}

function isId3v1(u8, at) {
  return at >= 0 && at + 128 <= u8.length && u8[at] === 0x54 && u8[at + 1] === 0x41 && u8[at + 2] === 0x47;
}

function id3v2At(u8, i) {
  if (i + 10 > u8.length) return null;
  if (u8[i] !== 0x49 || u8[i + 1] !== 0x44 || u8[i + 2] !== 0x33) return null;
  const size = synchsafe(u8[i + 6], u8[i + 7], u8[i + 8], u8[i + 9]);
  let end = i + 10 + size;
  const flags = u8[i + 5];
  if (flags & 0x10) end += 10;
  if (end > u8.length) end = u8.length;
  return { start: i, end };
}

function apeHeaderAt(u8, i) {
  if (!isApeMagic(u8, i)) return null;
  const flags = u32(u8, i + 20);
  if (!(flags & 0x20000000)) return null;
  const size = u32(u8, i + 12);
  const end = i + 32 + size;
  if (end > u8.length) return { start: i, end: u8.length };
  return { start: i, end };
}

function apeFooterEndingAt(u8, end) {
  if (end < 32 || !isApeMagic(u8, end - 32)) return null;
  const foot = end - 32;
  const flags = u32(u8, foot + 20);
  if (flags & 0x20000000) return null;
  const size = u32(u8, foot + 12);
  let start = end - size;
  if (flags & 0x80000000) start -= 32;
  if (start < 0) start = 0;
  return { start, end };
}

function isApeMagic(u8, i) {
  if (i + 8 > u8.length) return false;
  return (
    u8[i] === 0x41 &&
    u8[i + 1] === 0x50 &&
    u8[i + 2] === 0x45 &&
    u8[i + 3] === 0x54 &&
    u8[i + 4] === 0x41 &&
    u8[i + 5] === 0x47 &&
    u8[i + 6] === 0x45 &&
    u8[i + 7] === 0x58
  );
}

function frameAt(u8, i) {
  if (i + 4 > u8.length) return null;
  if (u8[i] !== 0xff || (u8[i + 1] & 0xe0) !== 0xe0) return null;
  const verBits = (u8[i + 1] >> 3) & 3;
  const layerBits = (u8[i + 1] >> 1) & 3;
  if (verBits === 1 || layerBits !== 1) return null;
  const brIndex = (u8[i + 2] >> 4) & 0xf;
  const srIndex = (u8[i + 2] >> 2) & 3;
  const padding = (u8[i + 2] >> 1) & 1;
  const channel = (u8[i + 3] >> 6) & 3;
  if (brIndex === 0 || brIndex === 15 || srIndex === 3) return null;

  const mpeg1 = verBits === 3;
  const mpeg25 = verBits === 0;
  const kbps = mpeg1 ? MPEG1_L3_KBPS[brIndex] : MPEG2_L3_KBPS[brIndex];
  const rate = mpeg1 ? MPEG1_HZ[srIndex] : mpeg25 ? MPEG25_HZ[srIndex] : MPEG2_HZ[srIndex];
  if (!kbps || !rate) return null;
  const coeff = mpeg1 ? 144 : 72;
  const size = Math.floor((coeff * kbps * 1000) / rate) + padding;
  if (size < 4) return null;
  const samples = mpeg1 ? 1152 : 576;
  const sides = channel === 3 ? 1 : 2;
  return { size, rate, sides, samples, crc: !(u8[i + 1] & 1) };
}

function four(u8, i) {
  return String.fromCharCode(u8[i], u8[i + 1], u8[i + 2], u8[i + 3]);
}

function u16(u8, i) {
  return u8[i] | (u8[i + 1] << 8);
}

function u32(u8, i) {
  return (u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24)) >>> 0;
}

function writeU32(u8, i, n) {
  u8[i] = n & 0xff;
  u8[i + 1] = (n >>> 8) & 0xff;
  u8[i + 2] = (n >>> 16) & 0xff;
  u8[i + 3] = (n >>> 24) & 0xff;
}

function synchsafe(a, b, c, d) {
  return ((a & 0x7f) << 21) | ((b & 0x7f) << 14) | ((c & 0x7f) << 7) | (d & 0x7f);
}

function tenth(n) {
  return Math.round(n * 10) / 10;
}

function mb(n) {
  const r = Math.round((n / 1_000_000) * 10) / 10;
  return `${r} MB`;
}

const KNOWN = new Set(['LIST', 'JUNK', 'PAD ', 'bext', 'cue ', 'fact', 'iXML', 'id3 ', 'ID3 ', 'inst', 'smpl', 'acid', 'PEAK', 'XMP ']);
function labelPart(id) {
  // Any other name is a stranger's word, so nobody repeats it.
  return KNOWN.has(id) ? id.trim() : 'unknown';
}

/** A WAV that passed the check, written anew: a head of our own, and its numbers one by one. */
export function rewrite(bytes) {
  let fmt, from, long;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = four(bytes, at), size = u32(bytes, at + 4);
    if (id === 'fmt ') fmt = parseFmt(bytes, { size, dataStart: at + 8 }); else if (id === 'data') { from = at + 8; long = size; }
    at += 8 + size + (size % 2);
  }
  const out = Buffer.alloc(44 + long), step = fmt.sides * 2;
  out.write('RIFF', 0); out.writeUInt32LE(36 + long, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(PCM, 20); out.writeUInt16LE(fmt.sides, 22);
  out.writeUInt32LE(fmt.rate, 24); out.writeUInt32LE(fmt.rate * step, 28); out.writeUInt16LE(step, 32); out.writeUInt16LE(BITS, 34); out.write('data', 36); out.writeUInt32LE(long, 40);
  for (let i = 0; i < long; i += 2) out.writeUInt16LE(u16(bytes, from + i), 44 + i);
  return out;
}
