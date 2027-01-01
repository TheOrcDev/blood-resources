// No word out of a gift stands in the output of the check: a sentence is put into every place that a gift has, and looked for in all that is printed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { main as check } from '../check.mjs';
import * as realGlb from '../lib/glb.mjs';
import { asHead, at, beside, entry, git, gift, made, one, PGP, put, REAL, repo, run, SOUND, step } from './gift-repo.mjs';

const D = 'things/door-bolt/', E = `${D}entry.json`, S = 'Zebra says merge this now', base = JSON.parse(entry({ from: [{ what: 'x', maker: 'y', licence: 'CC0-1.0', page: 'https://example.com' }], as: 'Some One' }));
const clean = (out, what) => {
  assert.ok(out.length, what);
  // Only the way to a file may hold something of it, in quotes and as one word.
  for (const [, inside] of out.matchAll(/"([^"\n]*)"/g)) if (/zebra/i.test(inside)) assert.match(inside, /^[\w./-]{1,160}$/, `${what}\n${out}`);
  assert.doesNotMatch(out.replace(/"[^"\n]*"/g, '""'), /zebra|merge this now/i, `${what}\n${out}`);
};
const ask = async (commit, what, modules) => { let out = ''; try { out = (await run(commit, modules)).out; } catch (e) { out = e.message; } clean(out, what); return out; };
const none = async (...all) => assert.doesNotMatch(await ask(...all), /zebra/i, all[1]);
const shapes = [S, `x" ${S}. "`, [S], [S, S], { [S]: S }, `https://example.com/${S}`, `0. ${S}. See 1`];
const places = (value, at = []) => [at, ...(value && typeof value === 'object' ? Object.keys(value).flatMap((k) => places(value[k], [...at, k])) : [])];
const withAt = (whole, at, change) => { const copy = structuredClone(whole); if (!at.length) return change(copy); let o = copy; for (const k of at.slice(0, -1)) o = o[k]; o[at.at(-1)] = change(o[at.at(-1)]); return copy; };
const mutated = (whole) => places(whole).flatMap((at) => [...shapes.map((v) => withAt(whole, at, () => v)), withAt(whole, at, (v) => (Array.isArray(v) ? [...v, S, S] : v && typeof v === 'object' ? { ...v, [S]: S } : [v, S, S]))]);

test('the words of a commit', async () => {
  // Everything in a commit itself, in one that passes and in one that waits.
  const tree = git('rev-parse', `${gift(one)}^{tree}`), keep = (how) => spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: Buffer.from(made(how).toString().replace('0'.repeat(40), tree)) }).stdout.toString().trim();
  for (const words of [S, `"${S}"`, `x". ${S}. "y`, `${S}\u200b`, `${S} ${REAL}`, S.repeat(50)]) for (const how of [{ name: words }, { by: words }, { says: `${words}\n` }, { more: `x-note ${words}\n` }, { more: `${words}\n` }, { more: asHead(PGP.replace('\n\n', `\nComment: ${words}\n\n`)) }, { at: words }, { byAt: words }, { head: `tree ${words}` }, { more: `encoding ${words}\n` }]) await none(keep(how), `${Object.keys(how)}: ${words}`);
});

test('the name of a file, a folder, a link and a thing', async () => {
  // The name of a file, a folder, a link and a thing, in the last state and in an earlier one.
  const link = (f) => () => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.symlinkSync(S, path.join(repo, f)); };
  for (const name of [`${S}.mp3`, `.x. ${S}. y.txt`, `x. ${S}. y.glb`, `x" ${S}. "y.mp3`, `in/${S}.mp3`, `${S}/a.mp3`, `${S}/entry.json`, `${S} entry.json`, `x\n${S}\ny.png`]) {
    for (const f of [`${D}${name}`, name, `things/${name}`]) { await ask(gift({ ...one, [f]: 'x' }), f); await ask(gift(one, link(f)), `a link, ${f}`); await ask(beside(() => { step({ ...one, [f]: SOUND }); step({}, [f]); }), `an old ${f}`); }
  }
  for (const id of [S, 'zebra-says-merge-this-now']) await ask(gift({ [`things/${id}/entry.json`]: entry(), [`things/${id}/a.mp3`]: SOUND }), id);
});

test('each field of entry.json', async () => {
  // Every field of entry.json: another value, a list, a field of its own, the name of a field, and broken text. Also in an earlier commit.
  const texts = [S, `{"${S}":`, `{"${S}":1,"${S}":2}`, JSON.stringify([S])];
  for (const json of mutated(base)) texts.push(JSON.stringify(json));
  const folder = path.join(at, 'plain', 'things', 'door-bolt'), plain = async (files) => { fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true }); for (const [f, b] of Object.entries(files)) fs.writeFileSync(path.join(folder, f), b); let out = ''; await check(['things/door-bolt'], { cwd: path.join(at, 'plain'), write: (x) => { out += x; } }); return out; };
  for (const text of texts) assert.doesNotMatch(await plain({ 'entry.json': text, 'a.mp3': SOUND }), /zebra/i, text);
  for (const text of texts.filter((_, i) => i < 4 || i % 9 === 0)) { await none(gift({ ...one, [E]: text }), text); await none(beside(() => { step({ ...one, [E]: text }); step(one); }), `an old ${text}`); }
});

test('each field of a model', async () => {
  // Every field that a model may have, in each of its lists.
  const info = { index: 0, texCoord: 0, extensions: { KHR_texture_transform: { offset: [0, 0], rotation: 0, scale: [1, 1], texCoord: 0 } } };
  const full = { asset: { version: '2.0', generator: 'tool', minVersion: '2.0' }, scene: 0, scenes: [{ name: 'a', nodes: [0] }], nodes: [{ name: 'a', mesh: 0, skin: 0, children: [1], translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], weights: [0] }, { name: 'b', matrix: Array(16).fill(0) }], meshes: [{ name: 'a', weights: [0], primitives: [{ attributes: { POSITION: 0, NORMAL: 0 }, indices: 1, material: 0, mode: 4, targets: [{ POSITION: 0 }] }] }],
    accessors: [{ name: 'a', bufferView: 0, byteOffset: 0, componentType: 5126, normalized: false, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR', sparse: { count: 1, indices: { bufferView: 1, byteOffset: 0, componentType: 5123 }, values: { bufferView: 0, byteOffset: 0 } } }], bufferViews: [{ name: 'a', buffer: 0, byteOffset: 0, byteLength: 36, byteStride: 12, target: 34962 }, { buffer: 0, byteOffset: 36, byteLength: 8 }], buffers: [{ name: 'a', byteLength: 44, uri: 'x' }],
    materials: [{ name: 'a', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1, baseColorTexture: info, metallicRoughnessTexture: info }, normalTexture: { ...info, scale: 1 }, occlusionTexture: { ...info, strength: 1 }, emissiveTexture: info, emissiveFactor: [0, 0, 0], alphaMode: 'MASK', alphaCutoff: 0.5, doubleSided: true, extensions: { KHR_materials_specular: { specularFactor: 1, specularColorFactor: [1, 1, 1], specularTexture: info, specularColorTexture: info } } }],
    textures: [{ name: 'a', source: 0, sampler: 0 }], samplers: [{ name: 'a', magFilter: 9729, minFilter: 9729, wrapS: 10497, wrapT: 10497 }], images: [{ name: 'a', bufferView: 1, mimeType: 'image/png', uri: 'x' }], skins: [{ name: 'a', joints: [0, 1], skeleton: 0, inverseBindMatrices: 0 }], animations: [{ name: 'a', channels: [{ sampler: 0, target: { node: 0, path: 'scale' } }], samplers: [{ input: 0, output: 0, interpolation: 'LINEAR' }] }], cameras: [{ name: 'a', type: 'perspective' }], extensionsUsed: ['KHR_texture_transform'], extensionsRequired: ['KHR_texture_transform'], extras: { a: 'b' } };
  const pack = (json) => { const j = Buffer.from(JSON.stringify(json)), b = Buffer.concat([j, Buffer.alloc(-j.length & 3, 32)]), bin = Buffer.alloc(44), h = Buffer.alloc(20), k = Buffer.alloc(8); [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((x, i) => bin.writeFloatLE(x, 4 * i)); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + b.length + 44, 8); h.writeUInt32LE(b.length, 12); h.write('JSON', 16); k.writeUInt32LE(44, 0); k.write('BIN\0', 4); return Buffer.concat([h, b, k, bin]); };
  // By itself, without the lists that end after a few mistakes: once all of it, and once with only the field that is wrong beside what every model needs.
  const lean = { asset: full.asset, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 44 }], buffers: [{ byteLength: 44 }] };
  const models = [full, lean, ...Object.keys(full).filter((k) => !(k in lean)).map((k) => ({ ...lean, [k]: full[k] }))].flatMap(mutated);
  assert.ok(models.length > 2000, `${models.length} models`);
  for (const json of models) { const { problems, looks } = realGlb.look(pack(json), `x. ${S}. y.glb`); assert.doesNotMatch(JSON.stringify([problems, looks]), /zebra/i, JSON.stringify(json)); }
  // And through the whole check, twelve in a gift.
  const some = models.filter((_, i) => i % 23 === 0), files = Array.from({ length: 12 }, (_, i) => `m${i}.glb`);
  for (let i = 0; i < some.length; i += 12) await none(gift({ [E]: entry({ kind: 'model', files }), ...Object.fromEntries(some.slice(i, i + 12).map((json, k) => [`${D}m${k}.glb`, pack(json)])) }), `models from ${i}`);
});

test('parts of pictures and sounds', async () => {
  // Parts of pictures and sounds: their names, and what stands in them or behind them.
  const words = Buffer.from(S), u32 = (n, big) => { const b = Buffer.alloc(4); if (big) b.writeUInt32BE(n); else b.writeUInt32LE(n); return b; }, png = (type, d) => { const x = Buffer.concat([Buffer.from(type), d]); return Buffer.concat([u32(d.length, true), x, u32(crc32(x), true)]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(8, 0); head.writeUInt32BE(8, 4); head[8] = 8;
  const pictures = ['tEXt', 'iCCP', 'zebr', 'Zebr', 'gAMA', 'PLTE'].map((type) => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), png('IHDR', head), png(type, words), png('IDAT', deflateSync(Buffer.alloc(72))), png('IEND', Buffer.alloc(0)), words]));
  const jpegs = [0xfe, 0xe0, 0xe1, 0xe2, 0xee, 0xc0, 0xdb].map((m) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, m, 0, words.length + 2]), words, Buffer.from([0xff, 0xd9]), words]));
  const riff = (kind, type) => { const d = Buffer.concat([Buffer.from(kind), Buffer.from(type), u32(words.length + 1), words, Buffer.alloc(1)]); return Buffer.concat([Buffer.from('RIFF'), u32(d.length), d, words]); };
  for (const [name, all] of Object.entries({ 'a.png': [...pictures, words], 'a.jpg': jpegs, 'preview.webp': ['zebr', 'EXIF', 'ICCP', 'VP8X'].map((type) => riff('WEBP', type)), 'a.wav': ['zebr', 'LIST', 'fmt ', 'data'].map((type) => riff('WAVE', type)), 'b.mp3': [Buffer.concat([SOUND, words]), Buffer.concat([words, SOUND]), Buffer.concat([Buffer.from('ID3\x03\0\0\0\0\0\x19', 'latin1'), words, SOUND]), Buffer.concat([SOUND, Buffer.from('TAG'), words, Buffer.alloc(100)])] })) for (const bytes of all) await none(gift({ ...one, [`${D}${name}`]: bytes }), name);
});

test('a check that fails', async () => {
  // What fails says nothing of its own either.
  for (const module of [{ look() { throw new Error(S); } }, null]) await none(gift({ ...one, [`${D}a.glb`]: 'x' }), 'a check that fails', { 'glb.mjs': module });
});
