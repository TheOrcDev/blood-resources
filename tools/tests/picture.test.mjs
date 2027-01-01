import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { look, clean } from '../lib/picture.mjs';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const d = Buffer.from(data);
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(d.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, d])));
  return Buffer.concat([len, t, d, crc]);
}

function makePng({
  wide,
  high,
  colorType = 2,
  extra = [],
  afterIdat = [],
  after = Buffer.alloc(0),
  idat = wide * high < 1e8 ? deflateSync(Buffer.alloc(high * (1 + wide * ({ 2: 3, 6: 4 }[colorType])))) : Buffer.alloc(9),
} = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(wide, 0);
  ihdr.writeUInt32BE(high, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const parts = [PNG_SIG, pngChunk('IHDR', ihdr)];
  for (const e of extra) {
    parts.push(typeof e === 'string' ? pngChunk(e, Buffer.alloc(1)) : pngChunk(e.type, e.data));
  }
  parts.push(pngChunk('IDAT', idat));
  for (const e of afterIdat) {
    parts.push(typeof e === 'string' ? pngChunk(e, Buffer.alloc(1)) : pngChunk(e.type, e.data));
  }
  parts.push(pngChunk('IEND', Buffer.alloc(0)));
  if (after.length) parts.push(after);
  return Buffer.concat(parts);
}

function jpegSeg(marker, payload) {
  const p = Buffer.from(payload);
  const len = p.length + 2;
  return Buffer.concat([Buffer.from([0xff, marker, (len >> 8) & 0xff, len & 0xff]), p]);
}

function makeJpeg({
  wide,
  high,
  beforeSos = [],
  after = Buffer.alloc(0),
} = {}) {
  const app0 = Buffer.from([
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  ]);
  const sof = Buffer.from([
    8,
    (high >> 8) & 0xff,
    high & 0xff,
    (wide >> 8) & 0xff,
    wide & 0xff,
    1,
    1,
    0x11,
    0,
  ]);
  const dqt = Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)]);
  const dht = Buffer.concat([Buffer.from([0]), Buffer.alloc(16, 0)]);
  const sos = Buffer.from([1, 1, 0, 0, 0x3f, 0]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSeg(0xe0, app0),
    jpegSeg(0xdb, dqt),
    jpegSeg(0xc0, sof),
    jpegSeg(0xc4, dht),
    ...beforeSos,
    jpegSeg(0xda, sos),
    Buffer.from([0xff, 0xd9]),
    after,
  ]);
}

function jpegWithBytes(total, { wide = 8, high = 8 } = {}) {
  const head = makeJpeg({ wide, high });
  const out = Buffer.alloc(total);
  head.copy(out, 0, 0, head.length - 2);
  out[total - 2] = 0xff;
  out[total - 1] = 0xd9;
  return out;
}

function makeExif({ orientation = 1, gps = false } = {}) {
  const entries = gps ? 2 : 1;
  const buf = Buffer.alloc(8 + 2 + entries * 12 + 4);
  buf[0] = 0x49;
  buf[1] = 0x49;
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(8, 4);
  buf.writeUInt16LE(entries, 8);
  buf.writeUInt16LE(0x0112, 10);
  buf.writeUInt16LE(3, 12);
  buf.writeUInt32LE(1, 14);
  buf.writeUInt16LE(orientation, 18);
  if (gps) {
    buf.writeUInt16LE(0x8825, 22);
    buf.writeUInt16LE(4, 24);
    buf.writeUInt32LE(1, 26);
    buf.writeUInt32LE(8 + 2 + entries * 12 + 4, 30);
  }
  return Buffer.concat([Buffer.from([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]), buf]);
}

function iccApp2(profile, seq = 1, total = 1) {
  const head = Buffer.concat([
    Buffer.from('ICC_PROFILE\0', 'latin1'),
    Buffer.from([seq, total]),
  ]);
  return jpegSeg(0xe2, Buffer.concat([head, profile]));
}

function webpChunk(type, data) {
  const d = Buffer.from(data);
  const h = Buffer.alloc(8);
  h.write(type.padEnd(4, ' '), 0, 4, 'ascii');
  h.writeUInt32LE(d.length, 4);
  if (d.length & 1) return Buffer.concat([h, d, Buffer.from([0])]);
  return Buffer.concat([h, d]);
}

function vp8Payload(wide, high) {
  const d = Buffer.alloc(10);
  d[3] = 0x9d;
  d[4] = 0x01;
  d[5] = 0x2a;
  d.writeUInt16LE(wide & 0x3fff, 6);
  d.writeUInt16LE(high & 0x3fff, 8);
  return d;
}

function vp8xPayload(wide, high, flags) {
  const d = Buffer.alloc(10);
  d[0] = flags;
  const wm = wide - 1;
  const hm = high - 1;
  d[4] = wm & 0xff;
  d[5] = (wm >> 8) & 0xff;
  d[6] = (wm >> 16) & 0xff;
  d[7] = hm & 0xff;
  d[8] = (hm >> 8) & 0xff;
  d[9] = (hm >> 16) & 0xff;
  return d;
}

function makeWebp({ wide, high, chunks, after = Buffer.alloc(0) } = {}) {
  const body = chunks
    ? Buffer.concat(chunks)
    : webpChunk('VP8 ', vp8Payload(wide, high));
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0);
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write('WEBP', 8);
  return Buffer.concat([riff, body, after]);
}

function thing(bytes, name) {
  return look(bytes, name, { kind: 'picture', role: 'thing' });
}

function preview(bytes, name) {
  return look(bytes, name, { kind: 'model', role: 'preview' });
}

function inside(bytes, name) {
  return look(bytes, name, { kind: 'model', role: 'inside' });
}

function whats(r) {
  return r.problems.map((p) => p.what).join('\n');
}

function has(r, re) {
  assert.ok(
    r.problems.some((p) => re.test(p.what)),
    `expected a problem matching ${re} in:\n${whats(r)}`,
  );
}

function noProblems(r) {
  assert.equal(r.problems.length, 0, whats(r));
  for (const p of r.problems) assert.ok(p.fix);
}

function allHaveFix(r) {
  for (const p of r.problems) {
    assert.equal(typeof p.what, 'string');
    assert.equal(typeof p.fix, 'string');
    assert.ok(p.what.length);
    assert.ok(p.fix.length);
  }
}

test('a good PNG thing', () => {
  const bytes = makePng({ wide: 8, high: 8 });
  const r = thing(bytes, 'stone.png');
  noProblems(r);
  assert.equal(r.facts.wide, 8);
  assert.equal(r.facts.high, 8);
  assert.equal(r.facts.clear, false);
  assert.deepEqual(r.looks, []);
});

test('a good JPEG thing', () => {
  const bytes = makeJpeg({ wide: 16, high: 12 });
  const r = thing(bytes, 'stone.jpg');
  noProblems(r);
  assert.equal(r.facts.wide, 16);
  assert.equal(r.facts.high, 12);
  assert.equal(r.facts.clear, false);
});

test('a good PNG preview', () => {
  const bytes = makePng({ wide: 640, high: 480 });
  const r = preview(bytes, 'preview.png');
  noProblems(r);
  assert.equal(r.facts.wide, 640);
  assert.equal(r.facts.high, 480);
});

test('a good JPEG preview', () => {
  const bytes = makeJpeg({ wide: 1280, high: 960 });
  const r = preview(bytes, 'preview.jpg');
  noProblems(r);
  assert.equal(r.facts.wide, 1280);
  assert.equal(r.facts.high, 960);
});

test('a good WebP preview', () => {
  const bytes = makeWebp({ wide: 640, high: 480 });
  const r = preview(bytes, 'preview.webp');
  noProblems(r);
  assert.equal(r.facts.wide, 640);
  assert.equal(r.facts.high, 480);
  assert.equal(r.facts.clear, false);
});

test('PNG and JPEG for things and for previews, WebP for previews alone', () => {
  noProblems(thing(makePng({ wide: 32, high: 32 }), 'a.png'));
  noProblems(thing(makeJpeg({ wide: 32, high: 32 }), 'a.jpg'));
  noProblems(preview(makePng({ wide: 800, high: 600 }), 'preview.png'));
  noProblems(preview(makeJpeg({ wide: 800, high: 600 }), 'preview.jpg'));
  noProblems(preview(makeWebp({ wide: 800, high: 600 }), 'preview.webp'));

  const webp = makeWebp({ wide: 32, high: 32 });
  const asThing = thing(webp, 'a.webp');
  has(asThing, /WebP is only for a preview/);
  allHaveFix(asThing);

  const asInside = inside(webp, 'tex.webp');
  has(asInside, /WebP is only for a preview/);
  allHaveFix(asInside);

  noProblems(inside(makePng({ wide: 64, high: 64 }), 'tex.png'));
  noProblems(inside(makeJpeg({ wide: 64, high: 64 }), 'tex.jpg'));
});

test('it tells the type by what is inside, and says so when the name says something else', () => {
  const png = makePng({ wide: 8, high: 8 });
  const jpeg = makeJpeg({ wide: 8, high: 8 });
  const webp = makeWebp({ wide: 640, high: 480 });

  const a = thing(png, 'stone.jpg');
  has(a, /its name says something else/);
  has(a, /PNG/);
  allHaveFix(a);

  const b = thing(jpeg, 'stone.png');
  has(b, /its name says something else/);
  has(b, /JPEG/);
  allHaveFix(b);

  const c = preview(webp, 'preview.jpg');
  has(c, /its name says something else/);
  has(c, /WebP/);
  allHaveFix(c);

  const unknown = thing(Buffer.from('hello'), 'a.png');
  has(unknown, /not a PNG, JPEG or WebP/);
  allHaveFix(unknown);
});

test('it refuses more than 4096 a side', () => {
  const r = thing(makePng({ wide: 4097, high: 10 }), 'big.png');
  has(r, /4097 by 10/);
  has(r, /4096/);
  allHaveFix(r);
  assert.equal(r.facts.wide, 4097);
  noProblems(thing(makePng({ wide: 4096, high: 4096 }), 'ok.png'));
});

test('it refuses more than 2048 a side for the role inside', () => {
  const r = inside(makeJpeg({ wide: 2049, high: 8 }), 'tex.jpg');
  has(r, /2049 by 8/);
  has(r, /2048/);
  has(r, /in a model/);
  allHaveFix(r);
  noProblems(inside(makeJpeg({ wide: 2048, high: 2048 }), 'tex.jpg'));
  noProblems(inside(makePng({ wide: 2048, high: 1 }), 'tex.png'));
});

test('it refuses a preview that is not four to three', () => {
  const r = preview(makePng({ wide: 800, high: 800 }), 'preview.png');
  has(r, /800 by 800/);
  has(r, /four wide to three high/);
  allHaveFix(r);
  noProblems(preview(makePng({ wide: 640, high: 480 }), 'preview.png'));
});

test('it refuses a preview not 640 to 1280 wide', () => {
  const small = preview(makeJpeg({ wide: 636, high: 477 }), 'preview.jpg');
  has(small, /636 wide/);
  has(small, /640 to 1280/);
  allHaveFix(small);

  const big = preview(makeJpeg({ wide: 1284, high: 963 }), 'preview.jpg');
  has(big, /1284 wide/);
  allHaveFix(big);
});

test('it refuses a preview over 300 KB', () => {
  const bytes = makePng({
    wide: 640,
    high: 480,
    idat: Buffer.alloc(300 * 1024),
  });
  assert.ok(bytes.length > 300 * 1024);
  const r = preview(bytes, 'preview.png');
  has(r, /300 KB is the limit/);
  allHaveFix(r);
});

test('only named PNG parts may be there', () => {
  const bad = thing(
    makePng({
      wide: 8,
      high: 8,
      extra: [{ type: 'tEXt', data: Buffer.from('title\0hi') }],
    }),
    'a.png',
  );
  has(bad, /comment/);
  allHaveFix(bad);

  const exif = thing(
    makePng({
      wide: 8,
      high: 8,
      extra: [{ type: 'eXIf', data: makeExif() }],
    }),
    'a.png',
  );
  has(exif, /camera data/);

  const allowed = makePng({
    wide: 8,
    high: 8,
    extra: [
      { type: 'gAMA', data: Buffer.from([0, 0, 0xb1, 0x8f]) },
      { type: 'sRGB', data: Buffer.from([0]) },
      { type: 'pHYs', data: Buffer.from([0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1]) },
      { type: 'cHRM', data: Buffer.alloc(32) },
    ],
  });
  noProblems(thing(allowed, 'a.png'));
});

test('PNG tRNS means the picture can be seen through', () => {
  const r = thing(
    makePng({
      wide: 8,
      high: 8,
      extra: [{ type: 'tRNS', data: Buffer.alloc(6) }],
    }),
    'a.png',
  );
  noProblems(r);
  assert.equal(r.facts.clear, true);

  const rgba = thing(makePng({ wide: 8, high: 8, colorType: 6 }), 'a.png');
  noProblems(rgba);
  assert.equal(rgba.facts.clear, true);
});

test('only named JPEG parts may be there', () => {
  const com = thing(
    makeJpeg({
      wide: 8,
      high: 8,
      beforeSos: [jpegSeg(0xfe, Buffer.from('hi'))],
    }),
    'a.jpg',
  );
  has(com, /comment/);
  allHaveFix(com);

  const app1 = thing(
    makeJpeg({
      wide: 8,
      high: 8,
      beforeSos: [jpegSeg(0xe1, makeExif())],
    }),
    'a.jpg',
  );
  has(app1, /camera data/);

  const place = thing(
    makeJpeg({
      wide: 8,
      high: 8,
      beforeSos: [jpegSeg(0xe1, makeExif({ gps: true }))],
    }),
    'a.jpg',
  );
  has(place, /place/);

  const adobe = Buffer.from([
    0x41, 0x64, 0x6f, 0x62, 0x65, 0x00, 0x64, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  const ok = makeJpeg({
    wide: 8,
    high: 8,
    beforeSos: [jpegSeg(0xee, adobe)],
  });
  noProblems(thing(ok, 'a.jpg'));
});

test('only named WebP parts may be there', () => {
  const bad = preview(
    makeWebp({
      wide: 640,
      high: 480,
      chunks: [
        webpChunk('VP8X', vp8xPayload(640, 480, 0x08)),
        webpChunk('VP8 ', vp8Payload(640, 480)),
        webpChunk('EXIF', makeExif()),
      ],
    }),
    'preview.webp',
  );
  has(bad, /camera data/);
  allHaveFix(bad);

  const xmp = preview(
    makeWebp({
      wide: 640,
      high: 480,
      chunks: [
        webpChunk('VP8X', vp8xPayload(640, 480, 0x04)),
        webpChunk('VP8 ', vp8Payload(640, 480)),
        webpChunk('XMP ', Buffer.from('<x/>')),
      ],
    }),
    'preview.webp',
  );
  has(xmp, /extra words/);

  const ok = preview(
    makeWebp({
      wide: 640,
      high: 480,
      chunks: [
        webpChunk('VP8X', vp8xPayload(640, 480, 0x10)),
        webpChunk('ALPH', Buffer.alloc(4)),
        webpChunk('VP8 ', vp8Payload(640, 480)),
      ],
    }),
    'preview.webp',
  );
  noProblems(ok);
  assert.equal(ok.facts.clear, true);
});

test('a colour profile is refused, and clean takes it out', () => {
  const png = makePng({ wide: 8, high: 8, extra: [{ type: 'iCCP', data: Buffer.concat([Buffer.from('words\0\0'), deflateSync(Buffer.from('x'))]) }] });
  const jpeg = makeJpeg({ wide: 8, high: 8, beforeSos: [iccApp2(Buffer.alloc(400), 1, 2), iccApp2(Buffer.alloc(300), 2, 2)] });
  const webp = makeWebp({ wide: 640, high: 480, chunks: [webpChunk('VP8X', vp8xPayload(640, 480, 0x20)), webpChunk('ICCP', Buffer.alloc(9)), webpChunk('VP8 ', vp8Payload(640, 480))] });
  for (const [bytes, name, see] of [[png, 'a.png', thing], [jpeg, 'a.jpg', thing], [webp, 'preview.webp', preview]]) {
    const r = see(bytes, name); assert.deepEqual(r.problems.map((p) => p.what), ['it has a colour profile']); assert.match(r.problems[0].fix, /sRGB without a profile/);
    const out = clean(bytes); assert.deepEqual(out.removed, ['a colour profile']); noProblems(see(out.bytes, name));
  }
  assert.equal(clean(webp).bytes[20], 0);
});

test('a comment is refused wherever it stands, and nothing of it is repeated', () => {
  const com = jpegSeg(0xfe, Buffer.from('SECRET')), plain = makeJpeg({ wide: 8, high: 8 }), end = plain.length - 2, sos = plain.subarray(end - 10, end);
  for (const bytes of [Buffer.concat([plain.subarray(0, 2), com, plain.subarray(2)]), Buffer.concat([plain.subarray(0, end), com, plain.subarray(end)]), Buffer.concat([plain.subarray(0, end), Buffer.from([1, 2, 0xff, 0, 3]), com, sos, plain.subarray(end)])]) {
    const r = thing(bytes, 'a.jpg'); assert.deepEqual(r.problems.map((p) => p.what), ['it has a comment']); assert.equal(r.problems[0].fix, 'This file carries text besides the picture. Save it again without metadata, or run the check with --clean.'); noProblems(thing(clean(bytes).bytes, 'a.jpg'));
  }
  // The name of a part that nobody knows is a word too.
  const odd = [makePng({ wide: 8, high: 8, extra: [{ type: 'joEy', data: Buffer.from('SECRET') }] }), 'a.png', thing], webp = [makeWebp({ wide: 640, high: 480, chunks: [webpChunk('VP8 ', vp8Payload(640, 480)), webpChunk('joEy', Buffer.from('SECRET'))] }), 'preview.webp', preview];
  for (const [bytes, name, see] of [odd, webp]) { const r = see(bytes, name); has(r, /^it has a part that nobody here knows/); assert.doesNotMatch(JSON.stringify([r, clean(bytes).removed]), /joEy|SECRET/); }
});

test('the points of a PNG are the picture and nothing else', () => {
  const points = deflateSync(Buffer.alloc(8 * 25)), none = /points are not as many as its size says/;
  noProblems(thing(makePng({ wide: 8, high: 8, idat: points.subarray(0, 5), afterIdat: [{ type: 'IDAT', data: points.subarray(5) }] }), 'a.png'));
  for (const idat of [Buffer.concat([points, Buffer.from('SECRET')]), deflateSync(Buffer.alloc(8 * 25 + 1)), deflateSync(Buffer.alloc(8 * 25 - 1)), Buffer.from('SECRET')]) has(thing(makePng({ wide: 8, high: 8, idat }), 'a.png'), none);
  has(thing(makePng({ wide: 8, high: 8, extra: [{ type: 'IDAT', data: Buffer.from('SECRET') }] }), 'a.png'), none);
  // Bits for each point, kinds, and interlaced ones: 8 by 5 points in seven small pictures.
  const head = (bytes, ...more) => { const b = Buffer.from(bytes); more.forEach((v, k) => { b[24 + k] = v; }); return b; };
  const lines = [[1, 1], [1, 1], [1, 2], [2, 2], [1, 4], [3, 4], [2, 8]].map(([h, w]) => h * (1 + Math.ceil(w / 8))).reduce((a, b) => a + b);
  noProblems(thing(head(makePng({ wide: 8, high: 5, idat: deflateSync(Buffer.alloc(lines)) }), 1, 0, 0, 0, 1), 'a.png'));
  noProblems(thing(head(makePng({ wide: 9, high: 5, idat: deflateSync(Buffer.alloc(5 * 3)) }), 1, 0), 'a.png'));
  noProblems(thing(head(makePng({ wide: 9, high: 5, idat: deflateSync(Buffer.alloc(5 * 37)) }), 16, 4), 'a.png'));
  has(thing(head(makePng({ wide: 8, high: 8 }), 8, 5), 'a.png'), none); has(thing(head(makePng({ wide: 8, high: 8 }), 8, 2, 0, 0, 2), 'a.png'), none);
});

test('the parts that a picture needs hold nothing else either', () => {
  for (const extra of [[{ type: 'PLTE', data: Buffer.alloc(771) }], [{ type: 'PLTE', data: Buffer.alloc(4) }], [{ type: 'PLTE', data: Buffer.alloc(3) }, { type: 'PLTE', data: Buffer.alloc(3) }], [{ type: 'tRNS', data: Buffer.alloc(257) }]]) has(thing(makePng({ wide: 8, high: 8, extra }), 'a.png'), /(?:PLTE|tRNS) part is there twice or has the wrong length/);
  const table = Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)]), codes = Buffer.concat([Buffer.from([0x10, 1]), Buffer.alloc(15), Buffer.from([7])]), more = Buffer.from('SECRET');
  noProblems(thing(makeJpeg({ wide: 8, high: 8, beforeSos: [jpegSeg(0xdb, Buffer.concat([table, table])), jpegSeg(0xdb, Buffer.concat([Buffer.from([0x11]), Buffer.alloc(128, 1)])), jpegSeg(0xc4, Buffer.concat([codes, codes])), jpegSeg(0xdd, [0, 4])] }), 'a.jpg'));
  for (const seg of [jpegSeg(0xdb, Buffer.concat([table, more])), jpegSeg(0xc4, Buffer.concat([codes, more])), jpegSeg(0xdd, Buffer.concat([Buffer.from([0, 4]), more])), jpegSeg(0xda, Buffer.concat([Buffer.from([1, 1, 0, 0, 63, 0]), more]))]) has(thing(makeJpeg({ wide: 8, high: 8, beforeSos: [seg] }), 'a.jpg'), /a header with more in it than it needs/);
  const sof = makeJpeg({ wide: 8, high: 8 }), at = sof.indexOf(Buffer.from([0xff, 0xc0])); const long = Buffer.concat([sof.subarray(0, at + 13), more, sof.subarray(at + 13)]); long[at + 3] += 6; has(thing(long, 'a.jpg'), /a header with more in it than it needs/);
  const x = vp8xPayload(640, 480, 0x10), pic = webpChunk('VP8 ', vp8Payload(640, 480)), alpha = webpChunk('ALPH', Buffer.alloc(4));
  for (const chunks of [[webpChunk('VP8X', Buffer.concat([x, more])), pic], [webpChunk('VP8X', x), alpha, alpha, pic]]) has(preview(makeWebp({ wide: 640, high: 480, chunks }), 'preview.webp'), /a second (?:VP8X|ALPH) part or one of the wrong length/);
});

test('clean takes out a place, camera data and comments', () => {
  const png = makePng({
    wide: 8,
    high: 8,
    extra: [{ type: 'tEXt', data: Buffer.from('Comment\0hi') }],
  });
  has(thing(png, 'a.png'), /comment/);
  const pngOut = clean(png);
  assert.ok(pngOut.removed.includes('a comment'));
  noProblems(thing(pngOut.bytes, 'a.png'));

  const jpeg = makeJpeg({
    wide: 8,
    high: 8,
    beforeSos: [
      jpegSeg(0xe1, makeExif({ orientation: 1, gps: true })),
      jpegSeg(0xfe, Buffer.from('hi')),
    ],
  });
  has(thing(jpeg, 'a.jpg'), /camera data/);
  has(thing(jpeg, 'a.jpg'), /place/);
  const jpegOut = clean(jpeg);
  assert.ok(jpegOut.removed.includes('camera data'));
  assert.ok(jpegOut.removed.includes('a comment'));
  assert.equal(jpegOut.left.length, 0);
  noProblems(thing(jpegOut.bytes, 'a.jpg'));

  const webp = makeWebp({
    wide: 640,
    high: 480,
    chunks: [
      webpChunk('VP8X', vp8xPayload(640, 480, 0x08)),
      webpChunk('VP8 ', vp8Payload(640, 480)),
      webpChunk('EXIF', makeExif({ orientation: 1 })),
    ],
  });
  has(preview(webp, 'preview.webp'), /camera data/);
  const webpOut = clean(webp);
  assert.ok(webpOut.removed.includes('camera data'));
  noProblems(preview(webpOut.bytes, 'preview.webp'));
});

test('clean leaves JPEG camera data when it says which way up the picture is', () => {
  const jpeg = makeJpeg({
    wide: 8,
    high: 8,
    beforeSos: [jpegSeg(0xe1, makeExif({ orientation: 6 }))],
  });
  has(thing(jpeg, 'a.jpg'), /camera data/);
  const out = clean(jpeg);
  assert.ok(out.left.some((x) => /way up/.test(x)));
  assert.ok(!out.removed.includes('camera data'));
  has(thing(out.bytes, 'a.jpg'), /camera data/);
});

test('it refuses bytes after the end', () => {
  const png = makePng({ wide: 8, high: 8, after: Buffer.from('TAIL') });
  has(thing(png, 'a.png'), /after the end/);
  allHaveFix(thing(png, 'a.png'));
  const pngOut = clean(png);
  assert.ok(pngOut.removed.includes('bytes after the end'));
  noProblems(thing(pngOut.bytes, 'a.png'));

  const jpeg = makeJpeg({ wide: 8, high: 8, after: Buffer.from([0, 1, 2, 3]) });
  has(thing(jpeg, 'a.jpg'), /after the end/);
  const jpegOut = clean(jpeg);
  noProblems(thing(jpegOut.bytes, 'a.jpg'));

  const webp = makeWebp({
    wide: 640,
    high: 480,
    after: Buffer.from('xxxx'),
  });
  has(preview(webp, 'preview.webp'), /after the end/);
  const webpOut = clean(webp);
  noProblems(preview(webpOut.bytes, 'preview.webp'));
});

test('it refuses pictures that move', () => {
  const apng = makePng({
    wide: 8,
    high: 8,
    extra: [{ type: 'acTL', data: Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]) }],
  });
  has(thing(apng, 'a.png'), /moves/);
  allHaveFix(thing(apng, 'a.png'));

  const webp = makeWebp({
    wide: 640,
    high: 480,
    chunks: [
      webpChunk('VP8X', vp8xPayload(640, 480, 0x02)),
      webpChunk('ANIM', Buffer.alloc(6)),
      webpChunk('ANMF', Buffer.alloc(16)),
      webpChunk('VP8 ', vp8Payload(640, 480)),
    ],
  });
  has(preview(webp, 'preview.webp'), /moves/);
  const left = clean(webp);
  assert.ok(left.left.some((x) => /moving/.test(x)));
});

test('it does not unpack a picture that claims a huge size', () => {
  const t0 = Date.now();
  const bytes = makePng({ wide: 1_000_000_000, high: 1_000_000_000 });
  const r = thing(bytes, 'huge.png');
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(r.facts.wide, 1_000_000_000);
  has(r, /4096/);
});

test('it does not trust a length in the file', () => {
  const b = Buffer.alloc(20);
  PNG_SIG.copy(b, 0);
  b.writeUInt32BE(0xfffffff0, 8);
  b.write('IHDR', 12);
  assert.doesNotThrow(() => thing(b, 'x.png'));
  const r = thing(b, 'x.png');
  has(r, /longer than the file|cut off|no PNG header|no picture data/i);
  allHaveFix(r);
});

test('it refuses a thing over 4 MB', () => {
  const bytes = jpegWithBytes(4 * 1024 * 1024 + 1);
  const r = thing(bytes, 'big.jpg');
  has(r, /4 MB is the limit/);
  allHaveFix(r);
});

test('clean does not make the picture anew', () => {
  const idat = Buffer.from([9, 8, 7, 6, 5, 4, 3, 2]);
  const bytes = makePng({
    wide: 8,
    high: 8,
    extra: [{ type: 'tEXt', data: Buffer.from('k\0v') }],
    idat,
  });
  const out = clean(bytes);
  const again = makePng({ wide: 8, high: 8, idat });
  assert.deepEqual(Buffer.from(out.bytes), again);
});

test('a picture inside a model is judged by its bytes, not by its name', () => {
  noProblems(inside(makePng({ wide: 64, high: 64 }), 'image 0'));
  noProblems(inside(makeJpeg({ wide: 64, high: 64 }), 'image 1'));
  noProblems(inside(makePng({ wide: 32, high: 32 }), 'skin'));
  noProblems(inside(makeJpeg({ wide: 32, high: 32 }), ''));
  has(inside(makeWebp({ wide: 64, high: 64 }), 'image 0'), /WebP is only for a preview/);
});

test('JPEG APP0 and APP14 must match their header, size and count', () => {
  const badApp0 = makeJpeg({
    wide: 8,
    high: 8,
    beforeSos: [jpegSeg(0xe0, Buffer.from('NOTJFIF-extra-words-here'))],
  });
  has(thing(badApp0, 'a.jpg'), /APP0/);
  const cleanApp0 = clean(badApp0);
  noProblems(thing(cleanApp0.bytes, 'a.jpg'));

  const thumbApp0 = Buffer.from([
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0, 0, 0,
  ]);
  const withThumb = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSeg(0xe0, thumbApp0),
    makeJpeg({ wide: 8, high: 8 }).subarray(2 + 18),
  ]);
  has(thing(withThumb, 'thumb.jpg'), /APP0/);

  const badApp14 = makeJpeg({
    wide: 8,
    high: 8,
    beforeSos: [jpegSeg(0xee, Buffer.from('not-adobe-header-payload'))],
  });
  has(thing(badApp14, 'b.jpg'), /APP14/);
  const cleanApp14 = clean(badApp14);
  noProblems(thing(cleanApp14.bytes, 'b.jpg'));

  const adobe = Buffer.from([
    0x41, 0x64, 0x6f, 0x62, 0x65, 0x00, 0x64, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  const twoApp14 = makeJpeg({
    wide: 8,
    high: 8,
    beforeSos: [jpegSeg(0xee, adobe), jpegSeg(0xee, adobe)],
  });
  has(thing(twoApp14, 'two14.jpg'), /more than one APP14/);
  const cleanTwo14 = clean(twoApp14);
  noProblems(thing(cleanTwo14.bytes, 'two14.jpg'));
});

test('a second SOF in JPEG or a second IHDR in PNG is refused', () => {
  const tinySof = Buffer.from([8, 0, 16, 0, 16, 1, 1, 0x11, 0]);
  const twoSof = makeJpeg({
    wide: 5000,
    high: 5000,
    beforeSos: [jpegSeg(0xc0, tinySof)],
  });
  const rJpeg = thing(twoSof, 'two-sof.jpg');
  has(rJpeg, /more than one frame header/);
  has(rJpeg, /4096/);
  assert.equal(rJpeg.facts.wide, 5000);

  const tinyIhdr = Buffer.alloc(13);
  tinyIhdr.writeUInt32BE(16, 0);
  tinyIhdr.writeUInt32BE(16, 4);
  tinyIhdr[8] = 8;
  tinyIhdr[9] = 2;
  const twoIhdr = makePng({
    wide: 5000,
    high: 5000,
    extra: [{ type: 'IHDR', data: tinyIhdr }],
  });
  const rPng = thing(twoIhdr, 'two-ihdr.png');
  has(rPng, /more than one IHDR header/);
  has(rPng, /4096/);
  assert.equal(rPng.facts.wide, 5000);
});

test('a WebP is as big as the picture in it, whatever its header says', () => {
  const says = (chunks) => preview(makeWebp({ chunks }), 'preview.webp');
  const lying = says([webpChunk('VP8X', vp8xPayload(960, 720, 0)), webpChunk('VP8 ', vp8Payload(16000, 16000))]);
  has(lying, /says it is 960 by 720, but its picture is 16000 by 16000/);
  assert.equal(lying.facts.wide, 16000);
  const two = says([webpChunk('VP8 ', vp8Payload(960, 720)), webpChunk('VP8 ', vp8Payload(16000, 16000))]);
  has(two, /more than one picture/);
  assert.equal(two.facts.wide, 16000);
  has(says([webpChunk('VP8X', vp8xPayload(960, 720, 0))]), /no size/);
  noProblems(says([webpChunk('VP8X', vp8xPayload(960, 720, 0)), webpChunk('VP8 ', vp8Payload(960, 720))]));
});

test('ten megabytes of very many parts are read in a moment', () => {
  const many = (one, count) => Buffer.concat(Array(count).fill(one)), vp8l = webpChunk('VP8L', Buffer.from([0x2f, 0, 0, 0, 0])), alph = webpChunk('ALPH', Buffer.alloc(2));
  const body = Buffer.concat([Buffer.from('WEBP'), many(vp8l, 300_000), many(alph, 500_000)]), head = Buffer.alloc(8); head.write('RIFF'); head.writeUInt32LE(body.length, 4);
  const t0 = performance.now(), r = preview(Buffer.concat([head, body]), 'preview.webp');
  assert.ok(r.problems.length); assert.ok(performance.now() - t0 < 8000, `${performance.now() - t0} ms`);
});

test('each table of a PNG is exactly as long as its kind of colours needs', () => {
  const picture = (kind, bits, extra) => { const b = Buffer.from(makePng({ wide: 8, high: 8, colorType: 2, extra, idat: deflateSync(Buffer.alloc(8 * (1 + Math.ceil(8 * bits * { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind] / 8)))) })); b[24] = bits; b[25] = kind; b.writeUInt32BE(crc32(b.subarray(12, 29)), 29); return thing(b, 'a.png').problems.map((p) => p.what); };
  const T = (n) => ({ type: 'tRNS', data: Buffer.alloc(n) }), P = (n) => ({ type: 'PLTE', data: Buffer.alloc(n * 3) });
  for (const [kind, bits, ...extra] of [[0, 8], [0, 1, T(2)], [0, 16, T(2)], [2, 8, T(6)], [2, 16, T(6)], [3, 8, P(256), T(256)], [3, 1, P(2), T(1)], [3, 4, P(16)], [4, 8], [6, 16]]) assert.deepEqual(picture(kind, bits, extra), [], `${kind}, ${bits}`);
  for (const [kind, bits, ...extra] of [[0, 8, T(1)], [0, 8, T(3)], [0, 8, T(0)], [2, 8, T(2)], [2, 8, T(5)], [2, 8, T(7)], [2, 8, T(256)], [3, 8, P(2), T(3)], [3, 8, T(1), P(2)], [3, 8, P(2), T(0)], [3, 1, P(3)], [3, 4, P(17)], [3, 8, P(0)], [4, 8, T(2)], [6, 8, T(8)], [0, 8, P(2)], [2, 8, P(2)], [4, 8, P(2)], [6, 8, P(2)]]) assert.ok(picture(kind, bits, extra).some((w) => /part is there twice or has the wrong length/.test(w)), `${kind}, ${bits}, ${extra.map((e) => e.data.length)}`);
});
