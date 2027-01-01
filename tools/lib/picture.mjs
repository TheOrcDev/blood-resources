// Picture check: PNG, JPEG and WebP. Only the parts that show it. The points of a PNG are unpacked and counted; those of a JPEG or WebP are not.
// Limits hang on opts.role: 'thing', 'preview' or 'inside'.

import { inflateSync } from 'node:zlib';

import { say } from './say.mjs';

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_OK = new Set([
  'IHDR',
  'PLTE',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'pHYs',
  'IDAT',
  'IEND',
]);
// How long each of these parts is. Longer, it would carry something else.
const PNG_LONG = { gAMA: 4, cHRM: 32, sRGB: 1, pHYs: 9, IEND: 0 };
const PNG_TABLES = new Set(['PLTE', 'tRNS']);
// Parts that programs write and we don't take. Any other name is a stranger's word, so nobody repeats it.
const KNOWN = new Set(['bKGD', 'hIST', 'oFFs', 'pCAL', 'sBIT', 'sCAL', 'sPLT', 'sTER', 'vpAg', 'caNv', 'orNT', 'dSIG']);
const known = (type) => (KNOWN.has(type) ? say(500, type) : say(501));
const AGAIN = say(502);
const PROFILE = [say(503), say(504)];
const MOST_SCANS = 100;
const MOST_RAW = 4096 * 4096 * 8 + 4096;
const PNG_MOVE = new Set(['acTL', 'fcTL', 'fdAT']);
const PNG_WORDS = new Set(['tEXt', 'zTXt', 'iTXt']);
const WEBP_OK = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH']);
const WEBP_MOVE = new Set(['ANIM', 'ANMF']);

const SIDE_THING = 4096;
const SIDE_INSIDE = 2048;
const BYTES_THING = 4 * 1024 * 1024;
const BYTES_PREVIEW = 300 * 1024;
const PREVIEW_MIN_W = 640;
const PREVIEW_MAX_W = 1280;

const VP8X_ICC = 0x20;
const VP8X_ALPHA = 0x10;
const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;
const VP8X_ANIM = 0x02;

export function look(bytes, name, opts = {}) {
  bytes = asBytes(bytes);
  const role = opts.role || 'thing';
  const problems = [];
  const looks = [];
  const facts = {};

  const kind = detect(bytes);
  if (!kind) {
    problems.push(
      issue(
        say(505),
        say(506),
      ),
    );
    return { facts, looks, problems };
  }

  const parsed =
    kind === 'png'
      ? readPng(bytes)
      : kind === 'jpeg'
        ? readJpeg(bytes)
        : readWebp(bytes);

  if (parsed.wide) facts.wide = parsed.wide;
  if (parsed.high) facts.high = parsed.high;
  if (parsed.wide || parsed.high) facts.clear = !!parsed.clear;

  if (role !== 'inside') {
    const named = typeFromName(name);
    if (named && named !== kind) {
      problems.push(
        tooMuch(
          say(507, kindLabel(kind)),
          say(508, extFor(kind)),
        ),
      );
    } else if (!named) {
      problems.push(
        tooMuch(
          say(507, kindLabel(kind)),
          say(509, extFor(kind)),
        ),
      );
    }
  }

  if (kind === 'webp' && role !== 'preview') {
    problems.push(
      tooMuch(
        say(510),
        role === 'inside' ? say(511) : say(512),
      ),
    );
  }

  for (const p of parsed.problems) problems.push(p);

  if (parsed.wide && parsed.high) {
    for (const p of limitProblems(bytes.length, parsed.wide, parsed.high, role)) {
      problems.push(p);
    }
  }

  return { facts, looks, problems };
}

export function clean(bytes) {
  bytes = asBytes(bytes);
  const kind = detect(bytes);
  if (kind === 'png') return cleanPng(bytes);
  if (kind === 'jpeg') return cleanJpeg(bytes);
  if (kind === 'webp') return cleanWebp(bytes);
  return {
    bytes,
    removed: [],
    left: [say(513)],
  };
}

function asBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  return new Uint8Array(bytes);
}

/** What is wrong with a picture of which every part was read: it is too large, say, or has the wrong name. */
function tooMuch(what, fix) {
  return { what, fix, limit: true };
}

function issue(what, fix) {
  return { what, fix };
}

function detect(bytes) {
  if (bytes.length >= 8 && PNG_SIG.every((b, i) => bytes[i] === b)) return 'png';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (
    bytes.length >= 12 &&
    four(bytes, 0) === 'RIFF' &&
    four(bytes, 8) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function typeFromName(name) {
  const base = baseName(name);
  const dot = base.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  if (ext === 'png') return 'png';
  if (ext === 'jpg' || ext === 'jpeg') return 'jpeg';
  if (ext === 'webp') return 'webp';
  return ext;
}

function baseName(name) {
  const s = String(name ?? '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i >= 0 ? s.slice(i + 1) : s || say(514);
}

function extFor(kind) {
  if (kind === 'jpeg') return 'jpg';
  return kind;
}

function kindLabel(kind) {
  if (kind === 'png') return 'PNG';
  if (kind === 'jpeg') return 'JPEG';
  if (kind === 'webp') return 'WebP';
  return String(kind).toUpperCase();
}

function limitProblems(size, wide, high, role) {
  const out = [];
  if (role === 'preview') {
    if (wide * 3 !== high * 4) {
      out.push(
        tooMuch(
          say(515, wide, high),
          say(516),
        ),
      );
    }
    if (wide < PREVIEW_MIN_W || wide > PREVIEW_MAX_W) {
      out.push(
        tooMuch(
          say(517, wide),
          say(518),
        ),
      );
    }
    if (size > BYTES_PREVIEW) {
      out.push(
        tooMuch(
          say(519, sizeWords(size)),
          say(520),
        ),
      );
    }
    return out;
  }

  const side = role === 'inside' ? SIDE_INSIDE : SIDE_THING;
  if (wide > side || high > side) {
    out.push(
      tooMuch(
        say(522, wide, high, side, role === 'inside' ? say(521) : ''),
        say(523, side),
      ),
    );
  }
  if (role !== 'inside' && size > BYTES_THING) {
    out.push(
      tooMuch(
        say(524, sizeWords(size)),
        say(525),
      ),
    );
  }
  return out;
}

function sizeWords(n) {
  if (n >= 1024 * 1024) {
    const mb = n / (1024 * 1024);
    const t = Number.isInteger(mb) ? String(mb) : mb.toFixed(1);
    return `${t} MB`;
  }
  if (n >= 1024) return `${Math.ceil(n / 1024)} KB`;
  return `${n} bytes`;
}

function four(bytes, i) {
  return String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
}

function u16be(bytes, i) {
  return (bytes[i] << 8) | bytes[i + 1];
}

function u16le(bytes, i) {
  return bytes[i] | (bytes[i + 1] << 8);
}

function u32be(bytes, i) {
  return (
    ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>>
    0
  );
}

function u32le(bytes, i) {
  return (
    (bytes[i] |
      (bytes[i + 1] << 8) |
      (bytes[i + 2] << 16) |
      (bytes[i + 3] << 24)) >>>
    0
  );
}

function startsWith(bytes, text, at = 0) {
  if (at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[at + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function unique(list) {
  const seen = new Set();
  const out = [];
  for (const x of list) {
    if (seen.has(x)) continue;
    seen.add(x);
    out.push(x);
  }
  return out;
}

const PNG_OK_WORDS =
  say(526);

function readPng(bytes) {
  const problems = [];
  const chunks = [];
  let wide = 0;
  let high = 0;
  let clear = false;
  let colorType = -1;
  let sawIHDR = false;
  let sawIDAT = false;
  let sawIEND = false;
  let moving = false;
  let extra = [];
  const once = new Set();
  let i = 8;

  while (i < bytes.length) {
    if (sawIEND) {
      problems.push(
        issue(
          say(527),
          AGAIN,
        ),
      );
      break;
    }
    if (bytes.length < i + 12) {
      problems.push(cutOff('PNG'));
      break;
    }
    const length = u32be(bytes, i);
    if (length > bytes.length - i - 12) {
      problems.push(cutOff('PNG'));
      break;
    }
    const type = four(bytes, i + 4);
    const data = bytes.subarray(i + 8, i + 8 + length);
    const start = i;
    const end = i + 12 + length;
    chunks.push({ type, start, end, data });

    if (!sawIHDR && type !== 'IHDR') {
      problems.push(
        issue(say(528), say(529)),
      );
    }

    if (Object.hasOwn(PNG_LONG, type)) {
      if (length !== PNG_LONG[type] || once.has(type)) {
        problems.push(
          issue(say(530, type), say(529)),
        );
      }
      once.add(type);
    }

    if (PNG_TABLES.has(type)) {
      if (once.has(type) || !pngTableFits(type, length, chunks)) {
        problems.push(
          issue(say(530, type), say(529)),
        );
      }
      once.add(type);
    }

    if (type === 'IHDR') {
      if (sawIHDR) {
        problems.push(
          issue(say(531), say(529)),
        );
      } else if (length !== 13 || data.length < 13) {
        problems.push(
          issue(say(532), say(529)),
        );
      } else {
        wide = u32be(data, 0);
        high = u32be(data, 4);
        colorType = data[9];
        if (wide === 0 || high === 0) {
          problems.push(
            issue(say(533), say(534)),
          );
        }
        if (colorType === 4 || colorType === 6) clear = true;
      }
      sawIHDR = true;
    } else if (type === 'tRNS') {
      clear = true;
    } else if (type === 'IDAT') {
      sawIDAT = true;
    } else if (type === 'IEND') {
      sawIEND = true;
    } else if (PNG_MOVE.has(type)) {
      moving = true;
    } else if (!PNG_OK.has(type)) {
      extra.push(type);
    }

    i = end;
  }

  if (!sawIHDR) {
    problems.push(issue(say(535), say(536)));
  }
  if (!sawIDAT) {
    problems.push(issue(say(537), say(536)));
  }
  if (!sawIEND) {
    problems.push(
      issue(say(538), say(539)),
    );
  }
  if (moving) {
    problems.push(
      issue(say(540), say(541)),
    );
  }
  for (const type of unique(extra)) {
    problems.push(pngExtraProblem(type));
  }

  if (!problems.length && !pngIsPicture(chunks, wide, high)) {
    problems.push(issue(say(542), say(529)));
  }

  return { wide, high, clear, problems, chunks, sawIEND, rest: i };
}

/**
 * Whether a table of a PNG is as long as its kind of colours needs. Only a picture with a palette has one, with no more colours than its points
 * can name. What can be seen through is one colour of two or six bytes, or one byte for each colour of the palette, which stands before it.
 */
function pngTableFits(type, length, chunks) {
  const head = chunks[0].data, kind = head[9], colours = (chunks.find((c) => c.type === 'PLTE')?.data.length ?? 0) / 3;
  if (type === 'PLTE') return kind === 3 && length > 0 && length % 3 === 0 && length / 3 <= 2 ** head[8];
  return kind === 0 ? length === 2 : kind === 2 ? length === 6 : kind === 3 && length > 0 && length <= colours;
}

/** How many bytes the packed points of a PNG have to give: a line begins with one more, and an interlaced picture is seven small ones. */
function pngRaw(head, wide, high) {
  const bits = head[8] * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head[9]] ?? NaN);
  const part = (w, h) => (w && h ? h * (1 + Math.ceil((w * bits) / 8)) : 0);
  // How it is packed and filtered is always 0.
  if (head[10] || head[11]) return NaN;
  if (head[12] === 0) return part(wide, high);
  const passes = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
  return head[12] === 1 ? passes.reduce((all, [x, y, dx, dy]) => all + part(Math.ceil((wide - x) / dx), Math.ceil((high - y) / dy)), 0) : NaN;
}

/** Whether the packed points of a PNG are this picture and nothing else: unpacked they fill it to the last byte, and no packed byte is left over. */
function pngIsPicture(chunks, wide, high) {
  const head = chunks[0].data, want = pngRaw(head, wide, high), packed = concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  if (!(want <= MOST_RAW)) return false;
  try {
    const { buffer, engine } = inflateSync(packed, { info: true, maxOutputLength: want + 1 });
    return buffer.length === want && engine.bytesWritten === packed.length;
  } catch { return false; }
}

function pngExtraProblem(type) {
  if (type === 'iCCP') return issue(...PROFILE);
  if (type === 'eXIf') return issue(say(543), AGAIN);
  if (PNG_WORDS.has(type)) return issue(say(544), AGAIN);
  if (type === 'tIME') return issue(say(545), AGAIN);
  return issue(say(546, known(type), PNG_OK_WORDS), AGAIN);
}

function cutOff(kind) {
  return issue(
    say(547, kind),
    say(548),
  );
}

function cleanPng(bytes) {
  const parsed = readPng(bytes);
  const removed = [];
  const left = [];
  const keep = [];
  for (const ch of parsed.chunks) {
    if (PNG_MOVE.has(ch.type)) {
      left.push(
        say(549),
      );
      keep.push(ch);
      continue;
    }
    if (PNG_OK.has(ch.type)) {
      keep.push(ch);
      continue;
    }
    removed.push(pngRemovedWord(ch.type));
  }
  if (parsed.sawIEND && parsed.rest < bytes.length) {
    removed.push(say(550));
  }
  if (parsed.chunks.length === 0) {
    return {
      bytes,
      removed: [],
      left: [say(551)],
    };
  }
  if (removed.length === 0 && left.length === 0 && keep.length === parsed.chunks.length) {
    const end = parsed.sawIEND ? parsed.rest : bytes.length;
    if (end === bytes.length) return { bytes, removed: [], left: [] };
  }
  const pieces = [bytes.subarray(0, 8), ...keep.map((ch) => bytes.subarray(ch.start, ch.end))];
  return { bytes: concat(pieces), removed: unique(removed), left: unique(left) };
}

function pngRemovedWord(type) {
  if (type === 'eXIf') return say(552);
  if (PNG_WORDS.has(type)) return say(553);
  if (type === 'tIME') return say(554);
  if (type === 'iCCP') return say(555);
  return known(type);
}

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

const JPEG_NEED = new Set([
  0xd8, 0xd9, 0xda, 0xdb, 0xc4, 0xdd, 0xc0, 0xc1, 0xc2,
]);
for (let m = 0xd0; m <= 0xd7; m++) JPEG_NEED.add(m);

function readJpeg(bytes) {
  const walk = walkJpeg(bytes);
  const problems = [];
  let wide = 0;
  let high = 0;
  let profile = false;
  let sofCount = 0;
  let app0Count = 0;
  let app14Count = 0;
  const extra = [];
  let camera = false;
  let place = false;
  let words = false;
  let comment = false;

  if (walk.bad) {
    problems.push(
      issue(
        walk.bad,
        say(556),
      ),
    );
  }
  if (walk.cut) problems.push(cutOff('JPEG'));

  for (const part of walk.parts) {
    const m = part.marker;
    if (JPEG_NEED.has(m) && !jpegFits(m, part.payload)) extra.push(say(557));
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      sofCount += 1;
      if (sofCount > 1) {
        problems.push(
          issue(say(558), say(529)),
        );
      } else if (part.payload && part.payload.length >= 5) {
        high = u16be(part.payload, 1);
        wide = u16be(part.payload, 3);
      }
      continue;
    }
    if (JPEG_NEED.has(m)) continue;
    if (m === 0xe0) {
      app0Count += 1;
      if (app0Count > 1) {
        extra.push(say(559));
      } else if (!isValidJfifApp0(part.payload)) {
        extra.push(say(560));
      }
      continue;
    }
    if (m === 0xee) {
      app14Count += 1;
      if (app14Count > 1) {
        extra.push(say(561));
      } else if (!isValidAdobeApp14(part.payload)) {
        extra.push(say(562));
      }
      continue;
    }
    if (m === 0xe2) {
      if (isIccApp2(part.payload)) {
        profile = true;
        continue;
      }
      extra.push(jpegMarkerName(m, part.payload));
      continue;
    }
    if (m === 0xe1) {
      if (part.payload && startsWith(part.payload, 'Exif\0\0')) {
        camera = true;
        const meta = tiffMeta(part.payload.subarray(6));
        if (meta.gps) place = true;
      } else {
        words = true;
      }
      continue;
    }
    if (m === 0xfe) {
      comment = true;
      continue;
    }
    extra.push(jpegMarkerName(m, part.payload));
  }

  const scans = walk.parts.filter((part) => part.marker === 0xda).length;
  if (scans > MOST_SCANS) {
    problems.push(
      issue(say(563, scans, MOST_SCANS), say(529)),
    );
  }
  if ((wide === 0 || high === 0) && !walk.cut && !walk.bad) {
    problems.push(
      issue(say(564), say(556)),
    );
  }
  if (walk.missingEnd) {
    problems.push(
      issue(say(538), say(565)),
    );
  }
  if (walk.trailing) {
    problems.push(
      issue(
        say(527),
        AGAIN,
      ),
    );
  }
  if (camera && place) {
    problems.push(
      issue(
        say(566),
        AGAIN,
      ),
    );
  } else if (camera) {
    problems.push(
      issue(say(543), AGAIN),
    );
  }
  if (words) {
    problems.push(
      issue(say(567), AGAIN),
    );
  }
  if (comment) {
    problems.push(
      issue(say(544), AGAIN),
    );
  }
  if (profile) problems.push(issue(...PROFILE));
  for (const name of unique(extra)) {
    problems.push(
      issue(
        say(568, name),
        AGAIN,
      ),
    );
  }

  return { wide, high, clear: false, problems, walk };
}

function jpegMarkerName(marker, payload) {
  if (marker === 0xed) return say(569);
  if (marker === 0xe2 && payload && startsWith(payload, 'MPF\0')) {
    return say(570);
  }
  if (marker >= 0xe0 && marker <= 0xef) {
    return say(571, marker - 0xe0);
  }
  return `a ${marker.toString(16).toUpperCase()} marker`;
}

function isValidJfifApp0(payload) {
  return (
    payload &&
    payload.length === 14 &&
    startsWith(payload, 'JFIF\0') &&
    payload[12] === 0 &&
    payload[13] === 0
  );
}

function isValidAdobeApp14(payload) {
  return payload && payload.length === 12 && startsWith(payload, 'Adobe');
}

/** Whether a table or a header that a JPEG needs is exactly as long as what it says, so that nothing else stands in it. */
function jpegFits(marker, payload) {
  if (!payload) return true;
  const long = payload.length;
  if (marker === 0xdd) return long === 2;
  if (marker === 0xda) return long === 4 + 2 * payload[0];
  if (marker >= 0xc0 && marker <= 0xc2) return long === 6 + 3 * payload[5];
  let at = 0;
  while (at < long) at += marker === 0xdb ? (payload[at] >> 4 ? 129 : 65) : 17 + payload.subarray(at + 1, at + 17).reduce((a, b) => a + b, 0);
  return at === long;
}

function isIccApp2(payload) {
  return (
    payload &&
    payload.length >= 14 &&
    startsWith(payload, 'ICC_PROFILE\0') &&
    payload[13] >= 1 &&
    payload[12] >= 1 &&
    payload[12] <= payload[13]
  );
}

function walkJpeg(bytes) {
  const parts = [];
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { parts, bad: say(572) };
  }
  parts.push({ marker: 0xd8, start: 0, end: 2 });
  let i = 2;
  let sawEoi = false;
  let trailing = false;
  let cut = false;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      return { parts, bad: say(573), cut: true };
    }
    const start = i;
    while (i < bytes.length && bytes[i] === 0xff) i++;
    if (i >= bytes.length) {
      cut = true;
      break;
    }
    const marker = bytes[i++];
    if (marker === 0x00) {
      return { parts, bad: say(573), cut: true };
    }
    if (marker === 0xd9) {
      parts.push({ marker, start, end: i });
      sawEoi = true;
      trailing = i < bytes.length;
      break;
    }
    if (marker === 0xd8) {
      return { parts, bad: say(574) };
    }
    if (marker >= 0xd0 && marker <= 0xd7) {
      parts.push({ marker, start, end: i });
      continue;
    }
    if (i + 2 > bytes.length) {
      cut = true;
      break;
    }
    const len = u16be(bytes, i);
    if (len < 2 || i + len > bytes.length) {
      cut = true;
      break;
    }
    const payload = bytes.subarray(i + 2, i + len);
    i += len;
    const part = { marker, start, end: i, payload };
    if (marker === 0xda) {
      i = skipScan(bytes, i);
      part.scanEnd = i;
      part.end = i;
    }
    parts.push(part);
  }
  const missingEnd = !sawEoi;
  return { parts, trailing, cut, missingEnd, rest: i };
}

function skipScan(bytes, i) {
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    if (i + 1 >= bytes.length) return i;
    const n = bytes[i + 1];
    if (n === 0x00) {
      i += 2;
      continue;
    }
    if (n === 0xff) {
      i++;
      continue;
    }
    if (n >= 0xd0 && n <= 0xd7) {
      i += 2;
      continue;
    }
    return i;
  }
  return i;
}

function jpegKeepPart(part, state) {
  const m = part.marker;
  if (JPEG_NEED.has(m)) return 'keep';
  if (m === 0xe0) {
    if (state.app0 === 0 && isValidJfifApp0(part.payload)) {
      state.app0 += 1;
      return 'keep';
    }
    return 'drop';
  }
  if (m === 0xee) {
    if (state.app14 === 0 && isValidAdobeApp14(part.payload)) {
      state.app14 += 1;
      return 'keep';
    }
    return 'drop';
  }
  if (m === 0xe1 && part.payload && startsWith(part.payload, 'Exif\0\0')) {
    const meta = tiffMeta(part.payload.subarray(6));
    if (!meta.readable) return 'leave';
    if (meta.orientation >= 2 && meta.orientation <= 8) return 'leave';
    return 'drop';
  }
  return 'drop';
}

function jpegRemovedWord(part) {
  const m = part.marker;
  if (m === 0xfe) return say(553);
  if (m === 0xe1 && part.payload && startsWith(part.payload, 'Exif\0\0')) {
    return say(552);
  }
  if (m === 0xe1) return say(575);
  if (m === 0xe2 && isIccApp2(part.payload)) return say(555);
  return jpegMarkerName(m, part.payload);
}

function cleanJpeg(bytes) {
  const walk = walkJpeg(bytes);
  if (walk.parts.length === 0) {
    return {
      bytes,
      removed: [],
      left: [say(576)],
    };
  }
  const removed = [];
  const left = [];
  const pieces = [];
  const state = { app0: 0, app14: 0 };
  for (const part of walk.parts) {
    const act = jpegKeepPart(part, state);
    if (act === 'keep') {
      pieces.push(bytes.subarray(part.start, part.end));
      continue;
    }
    if (act === 'leave') {
      pieces.push(bytes.subarray(part.start, part.end));
      left.push(
        say(577),
      );
      continue;
    }
    removed.push(jpegRemovedWord(part));
  }
  if (walk.trailing) removed.push(say(550));
  if (removed.length === 0 && left.length === 0 && !walk.trailing) {
    return { bytes, removed: [], left: [] };
  }
  return { bytes: concat(pieces), removed: unique(removed), left: unique(left) };
}

function tiffMeta(data) {
  const out = { orientation: 1, gps: false, readable: false };
  if (data.length < 8) return out;
  let le;
  if (data[0] === 0x49 && data[1] === 0x49) le = true;
  else if (data[0] === 0x4d && data[1] === 0x4d) le = false;
  else return out;
  const u16 = (i) => {
    if (i + 2 > data.length) return 0;
    return le ? data[i] | (data[i + 1] << 8) : (data[i] << 8) | data[i + 1];
  };
  const u32 = (i) => {
    if (i + 4 > data.length) return 0;
    return le
      ? (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)) >>> 0
      : ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
  };
  if (u16(2) !== 42) return out;
  const ifd0 = u32(4);
  if (ifd0 > data.length - 2) return out;
  const n = u16(ifd0);
  if (n > 256 || ifd0 + 2 + n * 12 > data.length) return out;
  out.readable = true;
  let found = false;
  for (let k = 0; k < n; k++) {
    const p = ifd0 + 2 + k * 12;
    const tag = u16(p);
    const type = u16(p + 2);
    const count = u32(p + 4);
    if (tag === 0x0112 && type === 3 && count === 1) {
      out.orientation = u16(p + 8);
      found = true;
    }
    if (tag === 0x8825) out.gps = true;
  }
  if (!found) out.orientation = 1;
  return out;
}

const WEBP_OK_WORDS = say(578);

function readWebp(bytes) {
  const problems = [];
  const chunks = [];
  let wide = 0;
  let high = 0;
  let clear = false;
  let moving = false;
  let extra = [];
  let camera = false;
  let place = false;
  let words = false;
  let profile = false;
  let sawVp8x = false;
  let sawAlph = false;
  let frames = 0;
  let frameWide = 0;
  let frameHigh = 0;

  if (bytes.length < 12) {
    problems.push(cutOff('WebP'));
    return { wide, high, clear, problems, chunks, riffEnd: bytes.length };
  }
  const riffSize = u32le(bytes, 4);
  const riffEnd = 8 + riffSize;
  if (riffEnd > bytes.length) {
    problems.push(cutOff('WebP'));
  }
  const limit = Math.min(bytes.length, riffEnd);
  let i = 12;
  while (i + 8 <= limit) {
    const type = four(bytes, i);
    const size = u32le(bytes, i + 4);
    if (size > limit - i - 8) {
      problems.push(cutOff('WebP'));
      break;
    }
    const data = bytes.subarray(i + 8, i + 8 + size);
    const start = i;
    let end = i + 8 + size;
    if (size & 1) end = Math.min(end + 1, limit);
    chunks.push({ type, start, end, size, data });

    if ((type === 'VP8X' && data.length !== 10) || (type === 'ALPH' && sawAlph)) {
      extra.push(type);
    } else if (type === 'VP8X') {
      if (sawVp8x) {
        problems.push(
          issue(say(579), say(529)),
        );
      } else {
        sawVp8x = true;
        const flags = data[0];
        if (flags & VP8X_ANIM) moving = true;
        if (flags & VP8X_ALPHA) clear = true;
        wide = 1 + (data[4] | (data[5] << 8) | (data[6] << 16));
        high = 1 + (data[7] | (data[8] << 8) | (data[9] << 16));
      }
    } else if (type === 'VP8 ' || type === 'VP8L') {
      frames += 1;
      const dim = type === 'VP8L' ? vp8lSize(data) : vp8Size(data);
      if (dim) {
        frameWide = Math.max(frameWide, dim.wide);
        frameHigh = Math.max(frameHigh, dim.high);
        if (dim.clear) clear = true;
      }
    } else if (type === 'ALPH') {
      sawAlph = true;
      clear = true;
    } else if (type === 'ICCP') {
      profile = true;
    } else if (type === 'EXIF') {
      camera = true;
      const meta = tiffMeta(exifTiff(data));
      if (meta.gps) place = true;
    } else if (type === 'XMP ') {
      words = true;
    } else if (WEBP_MOVE.has(type)) {
      moving = true;
    } else if (!WEBP_OK.has(type)) {
      extra.push('');
    }

    i = end;
  }

  if (limit < bytes.length && riffEnd < bytes.length) {
    problems.push(
      issue(
        say(527),
        AGAIN,
      ),
    );
  } else if (i < limit && chunks.length) {
    problems.push(
      issue(
        say(527),
        AGAIN,
      ),
    );
  }

  // The size is the one of the picture itself. What the header says has to be the same.
  if (frames > 1) {
    problems.push(
      issue(say(580), say(581)),
    );
  }
  if (sawVp8x && frames && (wide !== frameWide || high !== frameHigh)) {
    problems.push(
      issue(
        say(582, wide, high, frameWide, frameHigh),
        say(529),
      ),
    );
  }
  if (frames || !moving) {
    wide = frameWide;
    high = frameHigh;
  }
  if (!wide || !high) {
    problems.push(
      issue(say(564), say(583)),
    );
  }
  if (moving) {
    problems.push(issue(say(540), say(541)));
  }
  if (camera && place) {
    problems.push(
      issue(
        say(566),
        AGAIN,
      ),
    );
  } else if (camera) {
    problems.push(
      issue(say(543), AGAIN),
    );
  }
  if (words) {
    problems.push(
      issue(say(567), AGAIN),
    );
  }
  for (const type of unique(extra)) {
    problems.push(
      issue(
        say(585, type ? say(584, type) : known(''), WEBP_OK_WORDS),
        AGAIN,
      ),
    );
  }
  if (profile) problems.push(issue(...PROFILE));

  return { wide, high, clear, problems, chunks, riffEnd };
}

function vp8Size(data) {
  if (data.length < 10) return null;
  const key = (data[0] & 1) === 0;
  if (!key) return null;
  if (data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return null;
  return {
    wide: u16le(data, 6) & 0x3fff,
    high: u16le(data, 8) & 0x3fff,
  };
}

function vp8lSize(data) {
  if (data.length < 5 || data[0] !== 0x2f) return null;
  const bits = u32le(data, 1);
  return {
    wide: (bits & 0x3fff) + 1,
    high: ((bits >> 14) & 0x3fff) + 1,
    clear: ((bits >> 28) & 1) === 1,
  };
}

function exifTiff(data) {
  if (startsWith(data, 'Exif\0\0')) return data.subarray(6);
  return data;
}

function webpRemovedWord(type) {
  if (type === 'EXIF') return say(552);
  if (type === 'XMP ') return say(575);
  if (type === 'ICCP') return say(555);
  return known(type);
}

function cleanWebp(bytes) {
  const parsed = readWebp(bytes);
  if (parsed.chunks.length === 0) {
    return {
      bytes,
      removed: [],
      left: [say(586)],
    };
  }
  const removed = [];
  const left = [];
  const keep = [];
  for (const ch of parsed.chunks) {
    if (WEBP_MOVE.has(ch.type)) {
      left.push(
        say(549),
      );
      keep.push(ch);
      continue;
    }
    if (ch.type === 'EXIF') {
      const meta = tiffMeta(exifTiff(ch.data));
      if (!meta.readable || (meta.orientation >= 2 && meta.orientation <= 8)) {
        keep.push({ ...ch, leave: true });
        left.push(
          say(577),
        );
        continue;
      }
      removed.push(say(552));
      continue;
    }
    if (ch.type === 'XMP ') {
      removed.push(say(575));
      continue;
    }
    if (WEBP_OK.has(ch.type)) {
      keep.push(ch);
      continue;
    }
    removed.push(webpRemovedWord(ch.type));
  }

  const dropExif = removed.includes('camera data');
  const dropXmp = removed.includes('extra words');
  const dropIcc = removed.includes('a colour profile');
  const trailing = parsed.riffEnd < bytes.length;
  if (trailing) removed.push(say(550));

  const unchanged =
    removed.length === 0 &&
    left.length === 0 &&
    keep.length === parsed.chunks.length &&
    !trailing;
  if (unchanged) return { bytes, removed: [], left: [] };

  const body = [];
  for (const ch of keep) {
    if (ch.type === 'VP8X' && ch.data.length >= 1 && (dropExif || dropXmp || dropIcc)) {
      const data = Uint8Array.from(ch.data);
      if (dropExif) data[0] &= ~VP8X_EXIF;
      if (dropXmp) data[0] &= ~VP8X_XMP;
      if (dropIcc) data[0] &= ~VP8X_ICC;
      body.push(webpChunk('VP8X', data));
      continue;
    }
    const raw = bytes.subarray(ch.start, ch.start + 8 + ch.size);
    if (ch.size & 1) {
      const pad = new Uint8Array(raw.length + 1);
      pad.set(raw);
      body.push(pad);
    } else {
      body.push(raw);
    }
  }
  const inner = concat(body);
  const out = new Uint8Array(12 + inner.length);
  out.set(bytes.subarray(0, 8), 0);
  out[4] = (4 + inner.length) & 0xff;
  out[5] = ((4 + inner.length) >> 8) & 0xff;
  out[6] = ((4 + inner.length) >> 16) & 0xff;
  out[7] = ((4 + inner.length) >> 24) & 0xff;
  out.set(bytes.subarray(8, 12), 8);
  out.set(inner, 12);
  return { bytes: out, removed: unique(removed), left: unique(left) };
}

function webpChunk(type, data) {
  const size = data.length;
  const padded = size & 1;
  const out = new Uint8Array(8 + size + padded);
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  out[4] = size & 0xff;
  out[5] = (size >> 8) & 0xff;
  out[6] = (size >> 16) & 0xff;
  out[7] = (size >> 24) & 0xff;
  out.set(data, 8);
  return out;
}
