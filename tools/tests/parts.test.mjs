import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { look as lookGlb } from '../lib/glb.mjs';
import { addressInFile, isWords } from '../lib/parts.mjs';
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
    for (const words of [B(`Author\0${SHORT}`), B(REAL), ...WIDE(REAL), ...WIDE(REAL).map((w) => Buffer.concat([B([1]), w])), ...WIDE(SHORT).map((w) => Buffer.concat([B([1, 2]), w])), B('A@EXAMPLE.ORG')]) assert.equal(addressInFile(make(words)), true, `${what}: ${words.toString('latin1')}`);
    for (const words of ['Author\0A Studio', HIDDEN, 'a@b', 'x@1.5', 'bolt@2x.png', '']) assert.equal(addressInFile(make(B(words))), false, `${what}: ${words}`);
  }
  // Behind the end, and before the beginning of anything that we know.
  for (const all of [Buffer.concat([png(B('')), noise(PAD), B(SHORT)]), Buffer.concat([B([0]), B(SHORT), noise(PAD)])]) assert.equal(addressInFile(all), true);
});

test('the description of a model is found wherever it stands, and read with its escapes taken out', () => {
  const j = (asset, more = {}) => part('JSON', four(JSON.stringify({ asset: { version: '2.0', ...asset }, ...more }).replaceAll('#', '\\u0040'))), bin = part('BIN\0', noise(PAD));
  for (const asset of [{ generator: REAL }, { generator: 'someone#example.com' }, { generator: 'someone@ example.com' }, { copyright: 'someone@127.0.0.1' }]) for (const parts of [[j(asset), bin], [bin, j(asset)], [j({}), bin, j(asset)], [bin, bin, j(asset)]]) assert.equal(addressInFile(glb(...parts)), true);
  for (const name of ['hero@walk', 'hero@walk.001', 'sheet@2x', HIDDEN]) assert.equal(addressInFile(glb(j({ generator: 'A tool v1.2' }, { materials: [{ name }] }), bin)), false, name);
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

test('chance in a packed picture makes nobody wait, and a whole address between it is found all the same', () => {
  // What chance makes now and then: too short, or with an ending that hardly anybody has.
  for (const like of ['a@example.com', 'ab@example.com', ...['x.com', 'xy.qz', 'Xy.Com', 'xY.com'].map((host) => `abc@${host}`)]) assert.equal(addressInFile(Buffer.concat([B('\x89PNG\r\n\x1a\n', 'latin1'), part('', Buffer.alloc(0)).subarray(0, 0), be(3 * PAD), B('IDAT'), noise(PAD), B([0]), B(like), B([0]), noise(2 * PAD)])), false, like);
  assert.equal(addressInFile(Buffer.concat([noise(PAD), B([0]), B(REAL), B([0]), noise(PAD)])), true);
  for (let i = 0; i < 6; i += 1) assert.equal(addressInFile(noise(1_000_000, `n${i}`)), false);
});

test('files made to be slow are not', () => {
  const t0 = performance.now(), M = 10_000_000, fill = (s, n = M) => B(s.repeat(Math.ceil(n / s.length)).slice(0, n));
  const cases = { at: fill('\xff@'), pairs: fill('\xffa@b.'), letters: Buffer.concat([B([0xff]), fill('a')]), points: Buffer.concat([B([0xff]), fill('abc@a.b.c.d.e.')]), 'png parts': Buffer.concat([B('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(M)]), json: glb(part('JSON', fill('"a@'))), zeros: Buffer.alloc(M) };
  for (const [what, bytes] of Object.entries(cases)) { const t = performance.now(); addressInFile(bytes); assert.ok(performance.now() - t < 6000, `${what}: ${(performance.now() - t).toFixed(0)} ms`); }
  assert.ok(performance.now() - t0 < 25_000);
});
