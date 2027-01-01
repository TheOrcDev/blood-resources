import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { look as lookGlb } from '../lib/glb.mjs';
import { addressInFile, isWords, searchFile } from '../lib/parts.mjs';
import { addressesIn, pointed } from '../lib/words.mjs';

const REAL = 'someone@example.com', HIDDEN = '1+someone@users.noreply.github.com', SHORT = 'a@example.com';
/** Bytes that look like chance and are the same each time, without an @. */
const noise = (long, seed = 'x') => Buffer.concat(Array.from({ length: Math.ceil(long / 64) }, (_, i) => crypto.createHash('sha512').update(`${seed}${i}`).digest())).subarray(0, long).map((b) => (b === 64 ? 65 : b));
const le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, be = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, two = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const PAD = 9000, B = Buffer.from;
const png = (words, type = 'tEXt') => { const c = (t, d) => Buffer.concat([be(d.length), B(t), d, be(0)]); return Buffer.concat([B('\x89PNG\r\n\x1a\n', 'latin1'), c('IHDR', Buffer.alloc(13)), c('IDAT', noise(PAD)), c(type, words), c('IDAT', noise(PAD)), c('IEND', B(''))]); };
const jpeg = (words, mark = 0xfe) => { const c = (m, d) => Buffer.concat([B([0xff, m]), two(d.length + 2), d]); return Buffer.concat([B([0xff, 0xd8]), c(0xe0, noise(PAD)), c(mark, words), c(0xdb, noise(PAD)), B([0xff, 0xda]), noise(PAD)]); };
const riff = (words, type = 'LIST', kind = 'WAVE') => { const c = (t, d) => Buffer.concat([B(t), le(d.length), d, Buffer.alloc(d.length % 2)]); const all = Buffer.concat([B(kind), c('data', noise(PAD + 1)), c(type, words), c('data', noise(PAD))]); return Buffer.concat([B('RIFF'), le(all.length), all]); };
const id3 = (words) => { const t = Buffer.concat([noise(PAD), words, noise(PAD)]); return Buffer.concat([B('ID3\x04\0\0'), B([t.length >> 21 & 127, t.length >> 14 & 127, t.length >> 7 & 127, t.length & 127]), t, noise(PAD)]); };
const part = (type, d) => Buffer.concat([le(d.length), B(type), d]);
const glb = (...parts) => { const all = Buffer.concat(parts); return Buffer.concat([B('glTF'), le(2), le(12 + all.length), all]); };
const four = (text) => B(text + ' '.repeat((4 - text.length % 4) % 4));
const WIDE = (text) => [B(text, 'utf16le'), B(text, 'utf16le').swap16()];

test('words in the parts of a picture, a sound or a model are found, in one or two bytes for each sign', () => {
  for (const [what, make] of Object.entries({ png, jpeg, riff, id3, 'png eXIf': (w) => png(w, 'eXIf'), 'jpeg APP1': (w) => jpeg(w, 0xe1), webp: (w) => riff(w, 'XMP ', 'WEBP'), 'a part of a model that is none': (w) => glb(part('BIN\0', noise(PAD)), part('XXXX', w), part('BIN\0', noise(PAD))) })) {
    for (const words of [B(`Author\0${SHORT}`), B(REAL), ...WIDE(REAL), ...WIDE(REAL).map((w) => Buffer.concat([B([1]), w])), ...WIDE(SHORT).map((w) => Buffer.concat([B([1, 2]), w])), B('A@EXAMPLE.ORG'), B('someone@EXAMPLE.com'), B('someone@eXamPle.com'), B('someone%40example.com'), B('someone\uff20example.com')]) assert.equal(addressInFile(make(words)), true, `${what}: ${words.toString('latin1')}`);
    for (const words of ['Author\0A Studio', HIDDEN, 'a@b', 'x@1.5', 'bolt@2x.png', '']) assert.equal(addressInFile(make(B(words))), false, `${what}: ${words}`);
  }
  // The older tags at the end of a sound, and a long field: its words are read to the end, and a picture in it is not taken for words.
  const sound = Buffer.concat([B([0xff, 0xfb]), noise(PAD)]), mixed = 'someone@eXamPle.com';
  for (const tag of [B(`TAG${mixed}`.padEnd(128)), B(`APETAGEX ${mixed}`)]) assert.equal(addressInFile(Buffer.concat([sound, tag])), true); assert.equal(addressInFile(Buffer.concat([sound, B(mixed), noise(PAD)])), false);
  assert.equal(addressInFile(png(B(`XML:com.adobe.xmp\0\0\0\0\0${'<a>words</a>'.repeat(20_000)}${mixed}`), 'iTXt')), true); assert.equal(addressInFile(png(Buffer.concat([noise(70_000), B([0]), B(mixed), B([0]), noise(70_000)]), 'eXIf')), false);
  // Behind the end, and before the beginning of anything that we know.
  for (const all of [Buffer.concat([png(B('')), noise(PAD), B(SHORT)]), Buffer.concat([B([0]), B(SHORT), noise(PAD)])]) assert.equal(addressInFile(all), true);
});

test('where a picture or a sound holds words, an address counts in every way of writing it', () => {
  const field = (id, d, old) => Buffer.concat([B(id), old ? be(d.length).subarray(1) : be(d.length), old ? B('') : B([0, 0]), d]);
  const tag = (v, ...fields) => { const t = Buffer.concat(fields), n = t.length; return Buffer.concat([B('ID3'), B([v, 0, 0, n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127]), t]); };
  const sound = (t) => Buffer.concat([t, B([0xff, 0xfb]), noise(PAD)]);
  const places = { tEXt: (w) => png(Buffer.concat([B('Author\0'), w])), iTXt: (w) => png(Buffer.concat([B('Author\0\0\0\0\0'), w]), 'iTXt'), COM: jpeg, 'XMP of a JPEG': (w) => jpeg(Buffer.concat([B('http://ns.adobe.com/xap/1.0/\0<a>'), w]), 0xe1), LIST: (w) => riff(Buffer.concat([B('INFOIART'), le(w.length), w])), 'XMP of a WebP': (w) => riff(w, 'XMP ', 'WEBP'), iXML: (w) => riff(w, 'iXML'),
    'ID3 2.3': (w) => sound(tag(3, field('APIC', noise(PAD)), field('TPE1', Buffer.concat([B([0]), w])))), 'ID3 2.4': (w) => sound(tag(4, field('COMM', Buffer.concat([B('\x03eng\0'), w])))), 'ID3 2.2': (w) => sound(tag(2, field('PIC', noise(300), true), field('TP1', Buffer.concat([B([0]), w]), true))), 'ID3 in a WAV': (w) => riff(tag(3, field('TPE1', Buffer.concat([B([0]), w]))), 'id3 '), TAG: (w) => Buffer.concat([sound(B('')), B('TAG'), w, Buffer.alloc(125 - w.length)]) };
  const ways = [...['iCloud.test', 'eXample.Com', 'b\u00fccher.example.com', '127.0.0.1'].map((host) => `someone@${host}`), 'someone%40example.com', 'someone&#64;example.com', 'someone\uff20example.com', 'j\u00fc@example.com', 'someone @ example.com', `o'x@example.com`, ['a', 'b.io'].join('@')];
  for (const [what, make] of Object.entries(places)) {
    for (const way of ways) assert.equal(addressInFile(make(B(way))), true, `${what}: ${way}`);
    for (const way of ['A Studio', HIDDEN, 'hero@walk', 'bolt@2x.png', 'at @ 44.1 kHz', 'A door @ home', '']) assert.equal(addressInFile(make(B(way))), false, `${what}: ${way}`);
  }
  for (const way of ways.slice(0, 8)) assert.equal(addressInFile(places['ID3 2.3'](Buffer.concat([B([0xff, 0xfe]), B(way, 'utf16le')]))), true, way);
  // A picture in a tag, packed words and a broken tag are no words: chance in them holds nobody, but a plain address counts there too.
  const like = Buffer.concat([noise(70_000), B('\0x @ y.zz\0'), noise(70_000)]);
  for (const make of [(d) => sound(tag(3, field('APIC', d))), (d) => sound(tag(3, B('\0\0\0\0'), d)), (d) => png(Buffer.concat([B('Author\0\x01\0'), d]), 'iTXt')]) { assert.equal(addressInFile(make(like)), false); assert.equal(addressInFile(make(Buffer.concat([noise(100), B(`\0${REAL}\0`)]))), true); }
  assert.deepEqual(searchFile(places.iTXt(B('x'.repeat(1_100_000)))), { address: false, cut: true });
});

test('the description of a model is found wherever it stands, and read with its escapes taken out', () => {
  const j = (asset, more = {}) => part('JSON', four(JSON.stringify({ asset: { version: '2.0', ...asset }, ...more }).replaceAll('#', '\\u0040'))), bin = part('BIN\0', noise(PAD));
  for (const asset of [{ generator: REAL }, { generator: 'someone#example.com' }, { generator: 'someone@ example.com' }, ...['127.0.0.1', 'png.example.com', 'a.png.example.com'].map((host) => ({ copyright: `someone@${host}` }))]) for (const parts of [[j(asset), bin], [bin, j(asset)], [j({}), bin, j(asset)], [bin, bin, j(asset)]]) assert.equal(addressInFile(glb(...parts)), true);
  for (const name of ['hero@walk', 'hero@walk.001', ...['walk.fbx', 'walk.fbx.001', '2k.png'].map((end) => `hero@${end}`), 'sheet@2x', HIDDEN]) assert.equal(addressInFile(glb(j({ generator: 'A tool v1.2' }, { materials: [{ name }] }), bin)), false, name);
  assert.ok(lookGlb(glb(bin, j({})), 'a.glb').problems.some((p) => /its description is not its first part/.test(p.what)));
  assert.deepEqual(['hero@walk', `hero@walk ${REAL}`].map((w) => addressesIn(pointed(w)).length), [0, 1]);
});

test('words by any name are read as words, and broken parts end nothing', () => {
  for (const text of [`Ask ${SHORT}`, 'Ask someone%40example.com', 'a\n'.repeat(5000) + REAL]) { assert.equal(addressInFile(B(text)), true); for (const wide of WIDE(text)) { assert.ok(isWords(wide)); assert.equal(addressInFile(wide), true); } }
  // With a mark at its beginning it is words, also in a script that leaves hardly a zero.
  for (const wide of [...WIDE('\ufeff木 someone\uff20example.com'), ...WIDE(`\ufeff${'木'.repeat(3000)} someone\uff20example.com`)]) assert.equal(addressInFile(wide), true);
  for (const bytes of [noise(PAD), png(B('x')), Buffer.alloc(PAD), Buffer.concat([noise(50), Buffer.alloc(50)])]) assert.equal(isWords(bytes), false);
  for (const all of [png(B(REAL)), jpeg(B(REAL)), riff(B(REAL)), id3(B(REAL)), glb(part('JSON', B(REAL)))]) for (const end of [0, 1, 3, 9, 13, 21, 40, all.length >> 1]) assert.equal(typeof addressInFile(all.subarray(0, end)), 'boolean');
  for (const head of ['glTF\x02\0\0\0\0\0\0\0', '\x89PNG\r\n\x1a\n', 'RIFF\0\0\0\0WAVE', '\xff\xd8', 'ID3\x04\0\0']) for (const fill of [0, 255]) assert.equal(addressInFile(Buffer.concat([B(head, 'latin1'), Buffer.alloc(PAD, fill)])), false);
});

test('what is not read to its end is named', () => {
  const words = B('x'.repeat(1_100_000)), j = (long) => glb(part('JSON', four('{}'.padEnd(long))), part('BIN\0', noise(PAD)));
  for (const all of [words, B('\ufeff' + 'x'.repeat(600_000), 'utf16le'), j(1_100_000), Buffer.concat([B([0, 255]), noise(1_100_000)]), Buffer.concat([B('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(1_300_000)])]) assert.deepEqual(searchFile(all), { address: false, cut: true });
  for (const all of [words.subarray(0, 1_000_000), j(1_000_000), noise(5000), png(noise(2_000_000), 'IDAT'), Buffer.concat([B([0xff, 0xfb]), noise(2_000_000)]), jpeg(B('x')), riff(B('x')), id3(B('x'))]) assert.deepEqual(searchFile(all), { address: false, cut: false });
});

test('chance in a packed picture makes nobody wait, and a whole address between it is found all the same', () => {
  // What chance makes now and then: too short, or with an ending that hardly anybody has.
  for (const like of ['a@example.com', 'ab@example.com', ...['x.com', 'xy.qz', 'Xy.cOm', 'xY.com'].map((host) => `abc@${host}`)]) assert.equal(addressInFile(Buffer.concat([B('\x89PNG\r\n\x1a\n', 'latin1'), part('', Buffer.alloc(0)).subarray(0, 0), be(3 * PAD), B('IDAT'), noise(PAD), B([0]), B(like), B([0]), noise(2 * PAD)])), false, like);
  assert.equal(addressInFile(Buffer.concat([noise(PAD), B([0]), B(REAL), B([0]), noise(PAD)])), true);
  for (let i = 0; i < 6; i += 1) assert.equal(addressInFile(noise(1_000_000, `n${i}`)), false);
});

test('files made to be slow are not', () => {
  const t0 = performance.now(), M = 10_000_000, fill = (s, n = M) => B(s.repeat(Math.ceil(n / s.length)).slice(0, n));
  const cases = { at: fill('\xff@'), pairs: fill('\xffa@b.'), letters: Buffer.concat([B([0xff]), fill('a')]), points: Buffer.concat([B([0xff]), fill('abc@a.b.c.d.e.')]), 'png parts': Buffer.concat([B('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(M)]), json: glb(part('JSON', fill('"a@'))), zeros: Buffer.alloc(M) };
  for (const [what, bytes] of Object.entries(cases)) { const t = performance.now(); addressInFile(bytes); assert.ok(performance.now() - t < 6000, `${what}: ${(performance.now() - t).toFixed(0)} ms`); }
  assert.ok(performance.now() - t0 < 25_000);
});
