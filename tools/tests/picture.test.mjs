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

/** The colours of sRGB, as a cHRM part says them. */
const CHRM = Buffer.alloc(32); [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].forEach((n, i) => CHRM.writeUInt32BE(n, i * 4));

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
  scan,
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
  // Two tables with one word each, a single 0: nothing changes from block to block. So each block is two bits.
  const dht = Buffer.concat([0, 0x10].map((id) => Buffer.from([id, 1, ...Array(15).fill(0), 0])));
  const sos = Buffer.from([1, 1, 0, 0, 0x3f, 0]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSeg(0xe0, app0),
    jpegSeg(0xdb, dqt),
    jpegSeg(0xc0, sof),
    jpegSeg(0xc4, dht),
    ...beforeSos,
    jpegSeg(0xda, sos),
    scan ?? Buffer.alloc(Math.ceil((Math.ceil(wide / 8) * Math.ceil(high / 8)) / 4)),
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

test('PNG and JPEG for things and for previews, and no WebP', () => {
  noProblems(thing(makePng({ wide: 32, high: 32 }), 'a.png'));
  noProblems(thing(makeJpeg({ wide: 32, high: 32 }), 'a.jpg'));
  noProblems(preview(makePng({ wide: 800, high: 600 }), 'preview.png'));
  noProblems(preview(makeJpeg({ wide: 800, high: 600 }), 'preview.jpg'));
  // Nobody can say where the points of a WebP end without showing it. So none is taken, and no clean helps.
  const webp = Buffer.concat([Buffer.from('RIFF\x16\0\0\0WEBPVP8 \x0a\0\0\0', 'latin1'), Buffer.alloc(10)]);
  for (const see of [thing, preview, inside]) { const r = see(webp, 'preview.webp'); has(r, /not a PNG or JPEG/); allHaveFix(r); }
  assert.deepEqual(clean(webp).removed, []);

  noProblems(inside(makePng({ wide: 64, high: 64 }), 'tex.png'));
  noProblems(inside(makeJpeg({ wide: 64, high: 64 }), 'tex.jpg'));
});

test('it tells the type by what is inside, and says so when the name says something else', () => {
  const png = makePng({ wide: 8, high: 8 });
  const jpeg = makeJpeg({ wide: 8, high: 8 });

  const a = thing(png, 'stone.jpg');
  has(a, /its name says something else/);
  has(a, /PNG/);
  allHaveFix(a);

  const b = thing(jpeg, 'stone.png');
  has(b, /its name says something else/);
  has(b, /JPEG/);
  allHaveFix(b);

  const unknown = thing(Buffer.from('hello'), 'a.png');
  has(unknown, /not a PNG or JPEG/);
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
      { type: 'cHRM', data: CHRM },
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

test('a colour profile is refused, and clean takes it out', () => {
  const png = makePng({ wide: 8, high: 8, extra: [{ type: 'iCCP', data: Buffer.concat([Buffer.from('words\0\0'), deflateSync(Buffer.from('x'))]) }] });
  const jpeg = makeJpeg({ wide: 8, high: 8, beforeSos: [iccApp2(Buffer.alloc(400), 1, 2), iccApp2(Buffer.alloc(300), 2, 2)] });
  for (const [bytes, name, see] of [[png, 'a.png', thing], [jpeg, 'a.jpg', thing]]) {
    const r = see(bytes, name); assert.deepEqual(r.problems.map((p) => p.what), ['it has a colour profile']); assert.match(r.problems[0].fix, /sRGB without a profile/);
    const out = clean(bytes); assert.deepEqual(out.removed, ['a colour profile']); noProblems(see(out.bytes, name));
  }
});

test('a comment is refused wherever it stands, and nothing of it is repeated', () => {
  const com = jpegSeg(0xfe, Buffer.from('SECRET')), plain = makeJpeg({ wide: 8, high: 8 }), end = plain.length - 2;
  for (const bytes of [Buffer.concat([plain.subarray(0, 2), com, plain.subarray(2)]), Buffer.concat([plain.subarray(0, end), com, plain.subarray(end)]), Buffer.concat([plain.subarray(0, plain.indexOf(Buffer.from([0xff, 0xda]))), com, plain.subarray(plain.indexOf(Buffer.from([0xff, 0xda])))])]) {
    const r = thing(bytes, 'a.jpg'); assert.deepEqual(r.problems.map((p) => p.what), ['it has a comment']); assert.equal(r.problems[0].fix, 'This file carries text besides the picture. Save it again without metadata, or run the check with --clean.'); noProblems(thing(clean(bytes).bytes, 'a.jpg'));
  }
  // The name of a part that nobody knows is a word too.
  const odd = [makePng({ wide: 8, high: 8, extra: [{ type: 'joEy', data: Buffer.from('SECRET') }] }), 'a.png', thing];
  for (const [bytes, name, see] of [odd]) { const r = see(bytes, name); has(r, /^it has a part that nobody here knows/); assert.doesNotMatch(JSON.stringify([r, clean(bytes).removed]), /joEy|SECRET/); }
});

test('the points of a PNG are the picture and nothing else', () => {
  const points = deflateSync(Buffer.alloc(8 * 25)), none = /points are not as many as its size says/;
  noProblems(thing(makePng({ wide: 8, high: 8, idat: points.subarray(0, 5), afterIdat: [{ type: 'IDAT', data: points.subarray(5) }] }), 'a.png'));
  for (const idat of [Buffer.concat([points, Buffer.from('SECRET')]), deflateSync(Buffer.alloc(8 * 25 + 1)), deflateSync(Buffer.alloc(8 * 25 - 1)), Buffer.from('SECRET')]) has(thing(makePng({ wide: 8, high: 8, idat }), 'a.png'), none);
  has(thing(makePng({ wide: 8, high: 8, extra: [{ type: 'IDAT', data: Buffer.from('SECRET') }] }), 'a.png'), none);
  for (const at of [0, 1]) has(thing(makePng({ wide: 8, high: 8, idat: at ? points : Buffer.alloc(0), afterIdat: [{ type: 'IDAT', data: at ? Buffer.alloc(0) : points }] }), 'a.png'), /./);
  // Bits for each point, kinds, and interlaced ones: 8 by 5 points in seven small pictures.
  const head = (bytes, ...more) => { const b = Buffer.from(bytes); more.forEach((v, k) => { b[24 + k] = v; }); b.writeUInt32BE(crc32(b.subarray(12, 29)), 29); return b; };
  const lines = [[1, 1], [1, 1], [1, 2], [2, 2], [1, 4], [3, 4], [2, 8]].map(([h, w]) => h * (1 + Math.ceil(w / 8))).reduce((a, b) => a + b);
  noProblems(thing(head(makePng({ wide: 8, high: 5, idat: deflateSync(Buffer.alloc(lines)) }), 1, 0, 0, 0, 1), 'a.png'));
  noProblems(thing(head(makePng({ wide: 9, high: 5, idat: deflateSync(Buffer.alloc(5 * 3)) }), 1, 0), 'a.png'));
  noProblems(thing(head(makePng({ wide: 9, high: 5, idat: deflateSync(Buffer.alloc(5 * 37)) }), 16, 4), 'a.png'));
  // No such kind of colours, too few bits, and three ways to pack that there are not.
  for (const wrong of [[8, 5], [4, 2], [16, 3], [3, 0], [8, 2, 1], [8, 2, 0, 1], [8, 2, 0, 0, 2]]) has(thing(head(makePng({ wide: 8, high: 8 }), ...wrong), 'a.png'), /its IHDR part/);
  // A line begins with how it is written, and there are five ways. In each of the seven small pictures too.
  for (const way of [0, 1, 4, 5, 200]) for (const line of [0, 7]) { const all = Buffer.alloc(8 * 25); all[line * 25] = way; const r = thing(makePng({ wide: 8, high: 8, idat: deflateSync(all) }), 'a.png'); if (way < 5) noProblems(r); else has(r, none); }
  const seven = Buffer.alloc(lines); seven[2] = 77; has(thing(head(makePng({ wide: 8, high: 5, idat: deflateSync(seven) }), 1, 0, 0, 0, 1), 'a.png'), none);
});

test('the parts that a picture needs hold nothing else either', () => {
  for (const extra of [[{ type: 'PLTE', data: Buffer.alloc(771) }], [{ type: 'PLTE', data: Buffer.alloc(4) }], [{ type: 'PLTE', data: Buffer.alloc(3) }, { type: 'PLTE', data: Buffer.alloc(3) }], [{ type: 'tRNS', data: Buffer.alloc(257) }]]) has(thing(makePng({ wide: 8, high: 8, extra }), 'a.png'), /(?:PLTE|tRNS) part is there twice or has the wrong length/);
  const table = Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)]), codes = Buffer.concat([Buffer.from([0x10, 1]), Buffer.alloc(15), Buffer.from([7])]), more = Buffer.from('SECRET');
  noProblems(thing(makeJpeg({ wide: 8, high: 8, beforeSos: [jpegSeg(0xdd, [0, 4])] }), 'a.jpg'));
  for (const seg of [jpegSeg(0xdb, Buffer.concat([table, more])), jpegSeg(0xc4, Buffer.concat([codes, more])), jpegSeg(0xdd, Buffer.concat([Buffer.from([0, 4]), more])), jpegSeg(0xda, Buffer.concat([Buffer.from([1, 1, 0, 0, 63, 0]), more]))]) has(thing(makeJpeg({ wide: 8, high: 8, beforeSos: [seg] }), 'a.jpg'), /a header with more in it than it needs/);
  const sof = makeJpeg({ wide: 8, high: 8 }), at = sof.indexOf(Buffer.from([0xff, 0xc0])); const long = Buffer.concat([sof.subarray(0, at + 13), more, sof.subarray(at + 13)]); long[at + 3] += 6; has(thing(long, 'a.jpg'), /a header with more in it than it needs/);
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
});

test('it refuses pictures that move', () => {
  const apng = makePng({
    wide: 8,
    high: 8,
    extra: [{ type: 'acTL', data: Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]) }],
  });
  has(thing(apng, 'a.png'), /moves/);
  allHaveFix(thing(apng, 'a.png'));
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

test('each table of a PNG is exactly as long as its kind of colours needs', () => {
  const picture = (kind, bits, extra) => { const b = Buffer.from(makePng({ wide: 8, high: 8, colorType: 2, extra, idat: deflateSync(Buffer.alloc(8 * (1 + Math.ceil(8 * bits * { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind] / 8)))) })); b[24] = bits; b[25] = kind; b.writeUInt32BE(crc32(b.subarray(12, 29)), 29); return thing(b, 'a.png').problems.map((p) => p.what); };
  const T = (n) => ({ type: 'tRNS', data: Buffer.alloc(n) }), P = (n) => ({ type: 'PLTE', data: Buffer.alloc(n * 3) });
  for (const [kind, bits, ...extra] of [[0, 8], [0, 1, T(2)], [0, 16, T(2)], [2, 8, T(6)], [2, 16, T(6)], [3, 8, P(256), T(256)], [3, 1, P(2), T(1)], [3, 4, P(16)], [4, 8], [6, 16]]) assert.deepEqual(picture(kind, bits, extra), [], `${kind}, ${bits}`);
  const W = (...all) => ({ type: 'tRNS', data: Buffer.from(all) }); for (const [kind, bits, x, good] of [[0, 8, W(0, 255), true], [0, 8, W(1, 0), false], [0, 1, W(0, 1), true], [0, 1, W(0, 2), false], [0, 16, W(97, 64), true], [2, 8, W(0, 1, 0, 2, 0, 3), true], [2, 8, W(...Buffer.from('mail m')), false]]) assert.equal(picture(kind, bits, [x]).length === 0, good, `${kind}, ${bits}, ${[...x.data]}`);
  for (const [kind, bits, ...extra] of [[0, 8, T(1)], [0, 8, T(3)], [0, 8, T(0)], [2, 8, T(2)], [2, 8, T(5)], [2, 8, T(7)], [2, 8, T(256)], [3, 8, P(2), T(3)], [3, 8, T(1), P(2)], [3, 8, P(2), T(0)], [3, 1, P(3)], [3, 4, P(17)], [3, 8, P(0)], [4, 8, T(2)], [6, 8, T(8)], [0, 8, P(2)], [2, 8, P(2)], [4, 8, P(2)], [6, 8, P(2)]]) assert.ok(picture(kind, bits, extra).some((w) => /part is there twice or has the wrong length/.test(w)), `${kind}, ${bits}, ${extra.map((e) => e.data.length)}`);
});

test('the parts of a PNG that say how to show it say only that', () => {
  const see = (type, data, more = {}) => thing(makePng({ wide: 8, high: 8, extra: [{ type, data }], ...more }), 'a.png'), u = (...all) => { const b = Buffer.alloc(all.length * 4); all.forEach((n, i) => b.writeUInt32BE(n, i * 4)); return b; }, odd = CHRM.map((x, i) => (i === 31 ? x + 1 : x));
  for (const [type, data] of [['gAMA', u(45455)], ['cHRM', CHRM], ['sRGB', Buffer.from([3])], ['pHYs', Buffer.concat([u(2835, 2835), Buffer.from([0])])]]) { noProblems(see(type, data)); has(thing(makePng({ wide: 8, high: 8, extra: [{ type, data }, { type, data }] }), 'a.png'), /part is there twice/); has(thing(makePng({ wide: 8, high: 8, afterIdat: [{ type, data }] }), 'a.png'), /part is there twice/); }
  for (const [type, data] of [['gAMA', u(0)], ['gAMA', u(1)], ['gAMA', u(100_000)], ['gAMA', u(1_000_000)], ['gAMA', Buffer.from('mail')], ['cHRM', Buffer.from('mail someone, and some more words')], ['cHRM', odd], ['sRGB', Buffer.from([4])], ['pHYs', Buffer.from('mail you!')], ['pHYs', Buffer.concat([u(1, 1), Buffer.from('x')])]]) { const bytes = makePng({ wide: 8, high: 8, extra: [{ type, data: Buffer.from(data) }] }); has(thing(bytes, 'a.png'), new RegExp(`its ${type} part`)); noProblems(thing(clean(bytes).bytes, 'a.png')); }
  // The check sum behind a part is right, whatever the part is.
  const good = makePng({ wide: 8, high: 8, extra: [{ type: 'gAMA', data: u(45455) }] }); let at = 8, parts = 0;
  while (at < good.length) { at += 12 + good.readUInt32BE(at); const b = Buffer.from(good); b.write('mail', at - 4); has(thing(b, 'a.png'), /part is there twice/); parts += 1; }
  assert.equal(parts, 4);
});

/** Bits as the bytes of a scan: `ones` fills up the last byte, and behind each 255 stands a 0. */
const bits = (text, fill = '1') => Buffer.from([...text.replace(/ /g, '').padEnd(Math.ceil(text.replace(/ /g, '').length / 8) * 8, fill).matchAll(/.{8}/g)].flatMap(([x]) => { const n = parseInt(x, 2); return n === 255 ? [255, 0] : [n]; }));

test('the points of a JPEG are the picture and nothing else', () => {
  const none = /points are not as many as its size says/, good = { wide: 64, high: 64 }, of = (scan, more = {}) => thing(makeJpeg({ ...good, scan, ...more }), 'a.jpg');
  // 64 blocks of two bits each are 16 bytes.
  noProblems(of(Buffer.alloc(16)));
  for (const scan of [Buffer.alloc(15), Buffer.alloc(17), Buffer.concat([Buffer.alloc(16), Buffer.from('SECRET')]), Buffer.from('SECRET'), Buffer.alloc(0), Buffer.concat([Buffer.alloc(16), Buffer.from([0xff, 0])]), Buffer.concat([Buffer.alloc(16), Buffer.from([0xff, 0xd0])]), Buffer.concat([Buffer.alloc(15), Buffer.from([1])])]) has(of(scan), none);
  // What is left of the last byte is all ones or all zeros.
  for (const [last, fine] of [[0, true], [0x3f, true], [0x20, false], [0x01, false]]) { const r = thing(makeJpeg({ wide: 8, high: 8, scan: Buffer.from([last]) }), 'a.jpg'); if (fine) noProblems(r); else has(r, none); }
  // Marks to go on at: each in its turn, and only where the file says.
  const dri = [jpegSeg(0xdd, [0, 32])], half = Buffer.alloc(8), mark = (n) => Buffer.from([0xff, 0xd0 + n]);
  noProblems(of(Buffer.concat([half, mark(0), half]), { beforeSos: dri })); for (const scan of [Buffer.concat([half, mark(1), half]), Buffer.concat([half, half]), Buffer.concat([half, mark(0), half, mark(1)]), Buffer.concat([half, Buffer.from('SECRET'), mark(0), half])]) has(of(scan, { beforeSos: dri }), none);
  has(of(Buffer.concat([half, mark(0), half])), none); noProblems(of(Buffer.alloc(16), { beforeSos: [jpegSeg(0xdd, [0, 99])] })); has(of(Buffer.alloc(16), { beforeSos: [jpegSeg(0xdd, Buffer.from('ma')), jpegSeg(0xdd, Buffer.from('il'))] }), none);
});

test('each table and each header of a JPEG is used, and says only what it can say', () => {
  const Q = (id, n = 1) => Buffer.concat([Buffer.from([id]), Buffer.alloc(64, n)]), H = (id, ...w) => Buffer.from([id, w.length > 1 ? 0 : 1, w.length > 1 ? w.length : 0, ...Array(14).fill(0), ...w]), none = /points are not as many|a header with more in it than it needs/;
  const of = (...beforeSos) => thing(makeJpeg({ wide: 8, high: 8, beforeSos }), 'a.jpg');
  for (const segs of [[jpegSeg(0xdb, Q(1))], [jpegSeg(0xdb, Q(0))], [jpegSeg(0xdb, Q(9))], Array(50).fill(jpegSeg(0xdb, Q(2, 0x61))), [jpegSeg(0xc4, H(1, 0))], [jpegSeg(0xc4, H(0, 0))], [jpegSeg(0xc4, H(9, 0))], [jpegSeg(0xc4, Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 200, ...Array(8).fill(0), ...Array(200).fill(0x61)]))], [jpegSeg(0xff, Buffer.alloc(0))]]) has(of(...segs), /./);
  const plain = makeJpeg({ wide: 8, high: 8 }), swap = (from, to) => { const at = plain.indexOf(from); assert.ok(at > 0); return thing(Buffer.concat([plain.subarray(0, at), to, plain.subarray(at + from.length)]), 'a.jpg'); };
  const sof = jpegSeg(0xc0, Buffer.from([8, 0, 8, 0, 8, 1, 1, 0x11, 0])), sos = jpegSeg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), many = (n, size) => Buffer.from(Array.from({ length: n * size }, () => 0x61));
  noProblems(swap(sof, sof));
  for (const head of [[8, 0, 8, 0, 8, 60, ...many(60, 3)], [8, 0, 8, 0, 8, 2, 1, 0x11, 0, 2, 0x11, 0], [12, 0, 8, 0, 8, 1, 1, 0x11, 0], [8, 0, 8, 0, 8, 1, 1, 0x51, 0], [8, 0, 8, 0, 8, 1, 1, 0x10, 0], [8, 0, 8, 0, 8, 1, 1, 0x11, 4], [8, 0, 8, 0, 8, 3, 1, 0x11, 0, 1, 0x11, 0, 1, 0x11, 0]]) has(swap(sof, jpegSeg(0xc0, Buffer.from(head))), none);
  for (const head of [[0, 0, 63, 0], [90, ...many(90, 2), 0, 63, 0], [1, 2, 0, 0, 63, 0], [1, 1, 0x11, 0, 63, 0], [1, 1, 0, 1, 63, 0], [1, 1, 0, 0, 62, 0], [1, 1, 0, 0, 63, 1], [2, 1, 0, 1, 0, 0, 63, 0]]) has(swap(sos, jpegSeg(0xda, Buffer.from(head))), none);
  // A table stands in front of the scan that needs it, not behind.
  const table = jpegSeg(0xdb, Q(0)), from = plain.indexOf(table), without = Buffer.concat([plain.subarray(0, from), plain.subarray(from + table.length)]), late = Buffer.concat([without.subarray(0, -2), table, without.subarray(-2)]); assert.ok(from > 0); has(thing(late, 'a.jpg'), none); noProblems(thing(Buffer.concat([without.subarray(0, 2), table, without.subarray(2)]), 'a.jpg'));
  // Nothing fills the place between two parts, and no mark of a scan stands outside of one.
  has(swap(sof, Buffer.concat([Buffer.alloc(200, 255), sof])), none); has(swap(sof, Buffer.concat([Buffer.from([0xff, 0xd3]), sof])), none);
  // The two parts of programs have fixed values.
  const adobe = (...end) => jpegSeg(0xee, Buffer.concat([Buffer.from('Adobe'), Buffer.from(end)]));
  noProblems(of(adobe(0, 100, 0, 0, 0, 0, 1))); for (const seg of [adobe(...Buffer.from('mail me')), adobe(0, 100, 0, 0, 0, 0, 9)]) { has(of(seg), /APP14/); noProblems(thing(clean(makeJpeg({ wide: 8, high: 8, beforeSos: [seg] })).bytes, 'a.jpg')); }
});

test('a picture table of a JPEG may have numbers of 16 bits', () => {
  const plain = makeJpeg({ wide: 8, high: 8 }), old = jpegSeg(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)])), at = plain.indexOf(old); assert.ok(at > 0);
  const see = (table) => thing(Buffer.concat([plain.subarray(0, at), jpegSeg(0xdb, table), plain.subarray(at + old.length)]), 'a.jpg');
  noProblems(see(Buffer.concat([Buffer.from([0x10]), Buffer.alloc(128, 1)]))); for (const long of [64, 127, 129]) has(see(Buffer.concat([Buffer.from([0x10]), Buffer.alloc(long, 1)])), /./);
});

test('a code table of a JPEG, and the numbers of its tables, say only what such a one says', () => {
  const plain = makeJpeg({ wide: 8, high: 8 }), old = jpegSeg(0xc4, Buffer.concat([0, 0x10].map((id) => Buffer.from([id, 1, ...Array(15).fill(0), 0])))), at = plain.indexOf(old); assert.ok(at > 0);
  const see = (dc, ac) => thing(Buffer.concat([plain.subarray(0, at), jpegSeg(0xc4, Buffer.concat([[0, dc], [0x10, ac]].map(([id, more]) => Buffer.from([id, 1, 0, 0, 0, 0, more.length, ...Array(10).fill(0), 0, ...more])))), plain.subarray(at + old.length)]), 'a.jpg');
  noProblems(see([], [])); noProblems(see([1, 11], [0x01, 0xfa, 0xf0])); for (const [dc, ac] of [[[12], []], [Buffer.from('mail'), []], [[], [0x0b]], [[], [0x10]], [[], Buffer.from('mailbox')]]) has(see(dc, ac), /points are not as many/);
});

test('a JPEG in several scans is followed to its last bit', () => {
  // One grey block: first the evenness, then five numbers of it, and then one bit more of each.
  const sof = jpegSeg(0xc2, Buffer.from([8, 0, 8, 0, 8, 1, 1, 0x11, 0])), dqt = jpegSeg(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)])), table = (id, ...words) => jpegSeg(0xc4, Buffer.from([id, 0, words.length, ...Array(14).fill(0), ...words])), scan = (from, to, how, data) => Buffer.concat([jpegSeg(0xda, Buffer.from([1, 1, 0, from, to, how])), data]);
  const whole = (...parts) => thing(Buffer.concat([Buffer.from([0xff, 0xd8]), dqt, sof, ...parts, Buffer.from([0xff, 0xd9])]), 'a.jpg');
  // Words of two bits: 00 is the first of a table, 01 the second. 0x01 is a number of one bit, 0x00 the end of the block, 0x10 the end of two or three.
  const dc = [table(0, 0), scan(0, 0, 0x01, bits('00'))], dc2 = scan(0, 0, 0x10, bits('1')), ac = [table(0x10, 0x01, 0), scan(1, 5, 0x01, bits('00 1 01'))], ac2 = [table(0x10, 0x01, 0), scan(1, 5, 0x10, bits('01 1'))];
  noProblems(whole(...dc, dc2, ...ac, ...ac2)); noProblems(whole(...dc, ...ac));
  for (const parts of [[...dc, dc2, dc2], [dc2, ...dc], [...dc, ...dc], [...dc, ...ac, ...ac], [...dc, ...ac2], [...dc, ...ac, table(0x10, 0x01, 0), scan(1, 5, 0x10, Buffer.concat([bits('01 1'), Buffer.from('SECRET')]))], [...dc, table(0x10, 0x10, 0), scan(1, 5, 0x01, bits('00 0'))], [...dc, table(0x10, 0x51, 0), scan(1, 5, 0x01, bits('00 1'))], [...dc, scan(1, 5, 0x01, bits('00'))], [...dc, table(0x10, 0)], [...ac]]) has(whole(...parts), /points are not as many/);
  // A later scan for the evenness needs no table, so it names none, and the first one names none for the rest.
  const named = (from, how, which, data) => Buffer.concat([jpegSeg(0xda, Buffer.from([1, 1, which, from, from, how])), data]);
  for (const parts of [[...dc, named(0, 0x10, 0x61, bits('1'))], [dc[0], named(0, 0x01, 0x01, bits('00'))]]) has(whole(...parts), /points are not as many/); noProblems(whole(dc[0], named(0, 0x01, 0, bits('00')), named(0, 0x10, 0, bits('1'))));
});

test('ten megabytes of very many parts are read in a moment', () => {
  const many = (one, count) => Buffer.concat(Array(count).fill(one)), good = makePng({ wide: 8, high: 8 }), palette = makePng({ wide: 8, high: 8 }); palette[25] = 3; const end = makeJpeg({ wide: 8, high: 8 });
  for (const bytes of [Buffer.concat([palette.subarray(0, 33), many(pngChunk('IDAT', Buffer.alloc(0)), 400_000), many(pngChunk('gAMA', Buffer.alloc(0)), 400_000)]), Buffer.concat([good.subarray(0, 33), many(good.subarray(8, 33), 200_000), many(pngChunk('gAMA', Buffer.from([0, 0, 177, 143])), 300_000)]), Buffer.concat([end.subarray(0, 20), many(jpegSeg(0xc4, Buffer.from([0, 1, ...Array(16).fill(0)])), 400_000)]), Buffer.concat([end.subarray(0, -2), many(Buffer.from([0xff, 0xd0]), 4_000_000), end.subarray(-2)])]) {
    const t0 = performance.now(), r = thing(bytes, 'a.png'); assert.ok(r.problems.length); clean(bytes); assert.ok(performance.now() - t0 < 8000, `${performance.now() - t0} ms`);
  }
});
