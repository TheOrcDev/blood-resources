// Picture check: PNG, JPEG and WebP. Only the parts that show it. The points of a PNG are unpacked and counted; those of a JPEG or WebP are not.
// Limits hang on opts.role: 'thing', 'preview' or 'inside'.

import { inflateSync } from 'node:zlib';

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
const PNG_MOST = { PLTE: 768, tRNS: 256 };
// Parts that programs write and we don't take. Any other name is a stranger's word, so nobody repeats it.
const KNOWN = new Set(['bKGD', 'hIST', 'oFFs', 'pCAL', 'sBIT', 'sCAL', 'sPLT', 'sTER', 'vpAg', 'caNv', 'orNT', 'dSIG']);
const known = (type) => (KNOWN.has(type) ? `a ${type} part` : 'a part that nobody here knows');
const AGAIN = 'This file carries text besides the picture. Save it again without metadata, or run the check with --clean.';
const PROFILE = ['it has a colour profile', 'Save it again in sRGB without a profile, or run the check with --clean.'];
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
        'this is not a PNG, JPEG or WebP',
        'Save it as PNG or JPEG, or as WebP for a preview',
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
          `the name is ${baseName(name)}, but the file is a ${kindLabel(kind)}`,
          `Name it .${extFor(kind)}, or save it as ${kindLabel(named)}`,
        ),
      );
    } else if (!named) {
      problems.push(
        tooMuch(
          `the name is ${baseName(name)}, but the file is a ${kindLabel(kind)}`,
          `Give it a .${extFor(kind)} ending`,
        ),
      );
    }
  }

  if (kind === 'webp' && role !== 'preview') {
    problems.push(
      tooMuch(
        'WebP is only for a preview',
        role === 'inside'
          ? 'Use PNG or JPEG for a picture in a model'
          : 'Save it as PNG or JPEG',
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
    left: ['the whole file, because it is not a PNG, JPEG or WebP'],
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
  return i >= 0 ? s.slice(i + 1) : s || '(no name)';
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
          `this preview is ${wide} by ${high}, and a preview has to be four wide to three high`,
          'Make it 4:3, 640 to 1280 wide',
        ),
      );
    }
    if (wide < PREVIEW_MIN_W || wide > PREVIEW_MAX_W) {
      out.push(
        tooMuch(
          `this preview is ${wide} wide, and a preview has to be 640 to 1280 wide`,
          'Make it 640 to 1280 wide',
        ),
      );
    }
    if (size > BYTES_PREVIEW) {
      out.push(
        tooMuch(
          `it is ${sizeWords(size)}, and 300 KB is the limit`,
          'Make the preview smaller',
        ),
      );
    }
    return out;
  }

  const side = role === 'inside' ? SIDE_INSIDE : SIDE_THING;
  if (wide > side || high > side) {
    out.push(
      tooMuch(
        `it is ${wide} by ${high}, and ${side} a side is the limit${
          role === 'inside' ? ' for a picture in a model' : ''
        }`,
        `Make the picture ${side} a side or smaller`,
      ),
    );
  }
  if (role !== 'inside' && size > BYTES_THING) {
    out.push(
      tooMuch(
        `it is ${sizeWords(size)}, and 4 MB is the limit`,
        'Make its pictures smaller',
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
  'IHDR, PLTE, tRNS, gAMA, cHRM, sRGB, pHYs, IDAT and IEND';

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
          'there are bytes after the end of the picture',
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
        issue('the PNG does not begin with IHDR', 'Save the picture again'),
      );
    }

    if (Object.hasOwn(PNG_LONG, type)) {
      if (length !== PNG_LONG[type] || once.has(type)) {
        problems.push(
          issue(`its ${type} part is there twice or has the wrong length`, 'Save the picture again'),
        );
      }
      once.add(type);
    }

    if (Object.hasOwn(PNG_MOST, type)) {
      if (length > PNG_MOST[type] || once.has(type) || (type === 'PLTE' && length % 3)) {
        problems.push(
          issue(`its ${type} part is there twice or has the wrong length`, 'Save the picture again'),
        );
      }
      once.add(type);
    }

    if (type === 'IHDR') {
      if (sawIHDR) {
        problems.push(
          issue('the PNG has more than one IHDR header', 'Save the picture again'),
        );
      } else if (length !== 13 || data.length < 13) {
        problems.push(
          issue('the PNG header is not 13 bytes', 'Save the picture again'),
        );
      } else {
        wide = u32be(data, 0);
        high = u32be(data, 4);
        colorType = data[9];
        if (wide === 0 || high === 0) {
          problems.push(
            issue('the PNG has no size', 'Save a picture with a width and height'),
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
    problems.push(issue('it has no PNG header', 'Save it as a real PNG'));
  }
  if (!sawIDAT) {
    problems.push(issue('it has no picture data', 'Save it as a real PNG'));
  }
  if (!sawIEND) {
    problems.push(
      issue('it has no end', 'The file is cut off or not a real PNG'),
    );
  }
  if (moving) {
    problems.push(
      issue('this picture moves', 'Save a still picture'),
    );
  }
  for (const type of unique(extra)) {
    problems.push(pngExtraProblem(type));
  }

  if (!problems.length && !pngIsPicture(chunks, wide, high)) {
    problems.push(issue('its points are not as many as its size says, or something else is packed with them', 'Save the picture again'));
  }

  return { wide, high, clear, problems, chunks, sawIEND, rest: i };
}

/** How many bytes the packed points of a PNG have to give: a line begins with one more, and an interlaced picture is seven small ones. */
function pngRaw(head, wide, high) {
  const bits = head[8] * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head[9]] ?? NaN);
  const part = (w, h) => (w && h ? h * (1 + Math.ceil((w * bits) / 8)) : 0);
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
  if (type === 'eXIf') return issue('it has camera data', AGAIN);
  if (PNG_WORDS.has(type)) return issue('it has a comment', AGAIN);
  if (type === 'tIME') return issue('it has a time stamp', AGAIN);
  return issue(`it has ${known(type)}, and only ${PNG_OK_WORDS} may be in a PNG`, AGAIN);
}

function cutOff(kind) {
  return issue(
    `a ${kind} part says it is longer than the file`,
    'The file is cut off or not a real picture',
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
        'the moving parts, because taking them out would change what one sees',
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
    removed.push('bytes after the end');
  }
  if (parsed.chunks.length === 0) {
    return {
      bytes,
      removed: [],
      left: ['the whole file, because it could not be read as a PNG'],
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
  if (type === 'eXIf') return 'camera data';
  if (PNG_WORDS.has(type)) return 'a comment';
  if (type === 'tIME') return 'a time stamp';
  if (type === 'iCCP') return 'a colour profile';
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
        'Save it as a real JPEG',
      ),
    );
  }
  if (walk.cut) problems.push(cutOff('JPEG'));

  for (const part of walk.parts) {
    const m = part.marker;
    if (JPEG_NEED.has(m) && !jpegFits(m, part.payload)) extra.push('a table or a header with more in it than it needs');
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      sofCount += 1;
      if (sofCount > 1) {
        problems.push(
          issue('the JPEG has more than one frame header', 'Save the picture again'),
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
        extra.push('more than one APP0 part');
      } else if (!isValidJfifApp0(part.payload)) {
        extra.push('an APP0 part that is not a plain JFIF header');
      }
      continue;
    }
    if (m === 0xee) {
      app14Count += 1;
      if (app14Count > 1) {
        extra.push('more than one APP14 part');
      } else if (!isValidAdobeApp14(part.payload)) {
        extra.push('an APP14 part that is not a plain Adobe header');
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
      issue(`it is painted in ${scans} rounds, and ${MOST_SCANS} is the limit`, 'Save the picture again'),
    );
  }
  if ((wide === 0 || high === 0) && !walk.cut && !walk.bad) {
    problems.push(
      issue('it has no size', 'Save it as a real JPEG'),
    );
  }
  if (walk.missingEnd) {
    problems.push(
      issue('it has no end', 'The file is cut off or not a real JPEG'),
    );
  }
  if (walk.trailing) {
    problems.push(
      issue(
        'there are bytes after the end of the picture',
        AGAIN,
      ),
    );
  }
  if (camera && place) {
    problems.push(
      issue(
        'it has camera data and a place where it was taken',
        AGAIN,
      ),
    );
  } else if (camera) {
    problems.push(
      issue('it has camera data', AGAIN),
    );
  }
  if (words) {
    problems.push(
      issue('it has extra words', AGAIN),
    );
  }
  if (comment) {
    problems.push(
      issue('it has a comment', AGAIN),
    );
  }
  if (profile) problems.push(issue(...PROFILE));
  for (const name of unique(extra)) {
    problems.push(
      issue(
        `it has ${name}, and only APP0, APP14, and what the picture itself needs may be in a JPEG`,
        AGAIN,
      ),
    );
  }

  return { wide, high, clear: false, problems, walk };
}

function jpegMarkerName(marker, payload) {
  if (marker === 0xed) return 'a Photoshop part';
  if (marker === 0xe2 && payload && startsWith(payload, 'MPF\0')) {
    return 'extra pictures';
  }
  if (marker >= 0xe0 && marker <= 0xef) {
    return `an APP${marker - 0xe0} part`;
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
    return { parts, bad: 'this is not a JPEG' };
  }
  parts.push({ marker: 0xd8, start: 0, end: 2 });
  let i = 2;
  let sawEoi = false;
  let trailing = false;
  let cut = false;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      return { parts, bad: 'the JPEG is broken between markers', cut: true };
    }
    const start = i;
    while (i < bytes.length && bytes[i] === 0xff) i++;
    if (i >= bytes.length) {
      cut = true;
      break;
    }
    const marker = bytes[i++];
    if (marker === 0x00) {
      return { parts, bad: 'the JPEG is broken between markers', cut: true };
    }
    if (marker === 0xd9) {
      parts.push({ marker, start, end: i });
      sawEoi = true;
      trailing = i < bytes.length;
      break;
    }
    if (marker === 0xd8) {
      return { parts, bad: 'the JPEG has a second start marker' };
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
  if (m === 0xfe) return 'a comment';
  if (m === 0xe1 && part.payload && startsWith(part.payload, 'Exif\0\0')) {
    return 'camera data';
  }
  if (m === 0xe1) return 'extra words';
  if (m === 0xe2 && isIccApp2(part.payload)) return 'a colour profile';
  return jpegMarkerName(m, part.payload);
}

function cleanJpeg(bytes) {
  const walk = walkJpeg(bytes);
  if (walk.parts.length === 0) {
    return {
      bytes,
      removed: [],
      left: ['the whole file, because it could not be read as a JPEG'],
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
        'camera data, because it says which way up the picture is',
      );
      continue;
    }
    removed.push(jpegRemovedWord(part));
  }
  if (walk.trailing) removed.push('bytes after the end');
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

const WEBP_OK_WORDS = 'VP8, VP8L, VP8X and ALPH';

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

    if ((type === 'VP8X' && data.length !== 10) || (type === 'ALPH' && chunks.some((c) => c.type === 'ALPH' && c.start !== start))) {
      extra.push(type);
    } else if (type === 'VP8X') {
      if (sawVp8x) {
        problems.push(
          issue('the WebP has more than one VP8X header', 'Save the picture again'),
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
        'there are bytes after the end of the picture',
        AGAIN,
      ),
    );
  } else if (i < limit && chunks.length) {
    problems.push(
      issue(
        'there are bytes after the end of the picture',
        AGAIN,
      ),
    );
  }

  // The size is the one of the picture itself. What the header says has to be the same.
  if (frames > 1) {
    problems.push(
      issue('the WebP has more than one picture in it', 'Save one still picture'),
    );
  }
  if (sawVp8x && frames && (wide !== frameWide || high !== frameHigh)) {
    problems.push(
      issue(
        `the WebP says it is ${wide} by ${high}, but its picture is ${frameWide} by ${frameHigh}`,
        'Save the picture again',
      ),
    );
  }
  if (frames || !moving) {
    wide = frameWide;
    high = frameHigh;
  }
  if (!wide || !high) {
    problems.push(
      issue('it has no size', 'Save it as a real WebP'),
    );
  }
  if (moving) {
    problems.push(issue('this picture moves', 'Save a still picture'));
  }
  if (camera && place) {
    problems.push(
      issue(
        'it has camera data and a place where it was taken',
        AGAIN,
      ),
    );
  } else if (camera) {
    problems.push(
      issue('it has camera data', AGAIN),
    );
  }
  if (words) {
    problems.push(
      issue('it has extra words', AGAIN),
    );
  }
  for (const type of unique(extra)) {
    problems.push(
      issue(
        `it has ${type ? `a second ${type} part or one of the wrong length` : known('')}, and only ${WEBP_OK_WORDS} may be in a WebP`,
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
  if (type === 'EXIF') return 'camera data';
  if (type === 'XMP ') return 'extra words';
  if (type === 'ICCP') return 'a colour profile';
  return known(type);
}

function cleanWebp(bytes) {
  const parsed = readWebp(bytes);
  if (parsed.chunks.length === 0) {
    return {
      bytes,
      removed: [],
      left: ['the whole file, because it could not be read as a WebP'],
    };
  }
  const removed = [];
  const left = [];
  const keep = [];
  for (const ch of parsed.chunks) {
    if (WEBP_MOVE.has(ch.type)) {
      left.push(
        'the moving parts, because taking them out would change what one sees',
      );
      keep.push(ch);
      continue;
    }
    if (ch.type === 'EXIF') {
      const meta = tiffMeta(exifTiff(ch.data));
      if (!meta.readable || (meta.orientation >= 2 && meta.orientation <= 8)) {
        keep.push({ ...ch, leave: true });
        left.push(
          'camera data, because it says which way up the picture is',
        );
        continue;
      }
      removed.push('camera data');
      continue;
    }
    if (ch.type === 'XMP ') {
      removed.push('extra words');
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
  if (trailing) removed.push('bytes after the end');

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
