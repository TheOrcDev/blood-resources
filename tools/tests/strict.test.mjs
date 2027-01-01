// What a stranger's file may not do to the check, to the list and to the page.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { buildSite } from '../build-site.mjs';
import { main } from '../check.mjs';
import { read } from '../lib/entry.mjs';
import { look as lookGlb } from '../lib/glb.mjs';
import { look as lookPicture } from '../lib/picture.mjs';
import { look as lookSound } from '../lib/sound.mjs';
import { hidden } from '../lib/words.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const at = fs.mkdtempSync(path.join(os.tmpdir(), 'strict-'));
after(() => fs.rmSync(at, { recursive: true, force: true }));
let n = 0;
const place = () => { const d = path.join(at, `p${n += 1}`); fs.mkdirSync(d); return d; };

const words = (count) => Buffer.from('kind words of the maker '.repeat(count));
const u32 = (...all) => { const b = Buffer.alloc(4 * all.length); all.forEach((x, i) => b.writeUInt32LE(x, 4 * i)); return b; };
const TRIANGLE = Buffer.alloc(36);
[0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((x, i) => TRIANGLE.writeFloatLE(x, i * 4));
const POINTS = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' };
/** Clips with something in them: one channel, and its times and values, which are all 0. */
const moves = (...names) => ({ accessors: [POINTS, { componentType: 5126, count: 2, type: 'SCALAR' }, { componentType: 5126, count: 2, type: 'VEC3' }], animations: names.map((name) => ({ name, channels: [{ sampler: 0, target: { node: 0, path: 'scale' } }], samplers: [{ input: 1, output: 2 }] })) });
const model = (more = {}) => ({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [POINTS], bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }], ...more });
function glb(json) {
  const text = typeof json === 'string' ? json : JSON.stringify(json);
  const b = Buffer.from(text), J = Buffer.concat([b, Buffer.alloc(-b.length & 3, 32)]);
  return Buffer.concat([u32(0x46546c67, 2, 28 + J.length + TRIANGLE.length, J.length, 0x4e4f534a), J, u32(TRIANGLE.length, 0x004e4942), TRIANGLE]);
}
function wav(bytes, rate = 48000, more = Buffer.alloc(0)) {
  const f = Buffer.alloc(16);
  f.writeUInt16LE(1, 0); f.writeUInt16LE(1, 2); f.writeUInt32LE(rate, 4); f.writeUInt32LE(rate * 2, 8); f.writeUInt16LE(2, 12); f.writeUInt16LE(16, 14);
  const body = Buffer.concat([Buffer.from('WAVEfmt '), u32(16 + more.length), f, more, Buffer.from('data'), u32(bytes), Buffer.alloc(bytes, 1)]);
  return Buffer.concat([Buffer.from('RIFF'), u32(body.length), body]);
}
const entry = (more = {}) => ({ name: 'Door bolt', kind: 'sound', what: 'A door bolt that slides shut, for old doors.', maker: 'someone', licence: 'CC0-1.0', ai: 'none', how: 'Recorded at home with a phone.', tags: ['door'], files: ['a.wav'], from: [], ...more });
function thing(e, files = { 'a.wav': wav(9600) }, base = place(), id = 'door-bolt') {
  const dir = path.join(base, 'things', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'entry.json'), typeof e === 'string' ? e : JSON.stringify(e));
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), bytes);
  return { base, dir };
}
const says = (r, what) => assert.ok(r.problems.some((p) => what.test(p.what)), `${what} is not in: ${JSON.stringify(r.problems.slice(0, 5))}`);
const well = (r) => assert.deepEqual(r.problems, []);
const run = async (argv, cwd) => { let out = ''; const code = await main(argv, { cwd, write: (s) => { out += s; } }); return { out, code }; };

test('honest files pass', async () => {
  well(await read(thing(entry()).dir));
  well(lookGlb(glb(model()), 'a.glb'));
  well(lookGlb(glb(model(moves('Walk_2 slow.L|x-y'))), 'a.glb'));
  well(lookSound(wav(9600, 48000, Buffer.alloc(2)), 'a.wav', { kind: 'sound' }));
});

test('the build begins with an empty folder, and never follows a link out of the repo', async () => {
  const site = () => { const repo = place(); fs.writeFileSync(path.join(repo, 'listed.json'), JSON.stringify({ version: 1, things: {}, gone: [] })); return repo; };
  const good = { repo: site() };
  spawnSync('git', ['init', '-q', good.repo]); spawnSync('git', ['-C', good.repo, 'remote', 'add', 'origin', 'https://github.com/TheOrcDev/blood-resources.git']);
  const outside = place();
  fs.writeFileSync(path.join(outside, 'keep.txt'), 'mine');
  fs.mkdirSync(path.join(good.repo, 'out/t'), { recursive: true });
  fs.writeFileSync(path.join(good.repo, 'out/hello.html'), 'not ours');
  fs.writeFileSync(path.join(good.repo, 'out/t/other.json'), '{}');
  fs.symlinkSync(path.join(outside, 'keep.txt'), path.join(good.repo, 'out/copy.js'));
  await buildSite(good);
  assert.ok(!fs.existsSync(path.join(good.repo, 'out/hello.html')) && !fs.existsSync(path.join(good.repo, 'out/t/other.json')));
  assert.ok(fs.lstatSync(path.join(good.repo, 'out/copy.js')).isFile());
  fs.rmSync(path.join(good.repo, 'out'), { recursive: true });
  fs.symlinkSync(outside, path.join(good.repo, 'out'));
  await buildSite(good);
  assert.ok(fs.lstatSync(path.join(good.repo, 'out')).isDirectory());
  assert.deepEqual(fs.readdirSync(outside), ['keep.txt']);
  assert.equal(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8'), 'mine');
  await assert.rejects(buildSite({ ...good, out: outside }), /isn't empty/);
  fs.symlinkSync(place(), path.join(good.repo, 'other'));
  await assert.rejects(buildSite({ ...good, out: path.join(good.repo, 'other') }), /a link/);
});

test('a file is read once, however often its name is written', async () => {
  const many = await read(thing(entry({ files: Array(5000).fill('a.wav') })).dir);
  says(many, /12 is the limit/); says(many, /written twice/);
  assert.ok(many.files.length <= 1, `${many.files.length} readings`);
  const two = await read(thing(entry({ files: ['a.wav', 'a.wav'] })).dir);
  says(two, /written twice/); assert.equal(two.files.length, 1);
});

test('a file with a hundred thousand faults prints a short answer', async () => {
  const preview = fs.readFileSync(path.join(root, 'samples/p/mossy-boulder.jpg'));
  for (const more of [{ ['k'.repeat(20000)]: Array(3000).fill('\u200b') }, { kkkk: Array(100000).fill('\u200b') }, Object.fromEntries(Array.from({ length: 50000 }, (_, i) => [`k${i}`, 0]))]) {
    const { base } = thing(entry({ kind: 'model', files: ['a.glb'] }), { 'a.glb': glb(model(more)), 'preview.jpg': preview });
    const { out, code } = await run(['things/door-bolt'], base);
    assert.equal(code, 1); assert.ok(out.length < 60_000, `${out.length} signs`);
  }
  const deep = thing(entry({ kind: 'model', files: ['a.glb'] }), { 'a.glb': glb(model({ ['k'.repeat(200000)]: Array(20000).fill({ extras: 1 }) })) });
  const cleaned = await run(['--clean', 'things/door-bolt'], deep.base);
  assert.ok(cleaned.out.length < 60_000); assert.match(cleaned.out, /and 19980 more/);
  assert.match((await run(['--clean', 'things/door-bolt'], thing(entry(), { 'a.wav': Buffer.from('no sound') }).base)).out, /left I can't tell what it is \(Give/);
  const { base } = thing({ ...entry(), ...Object.fromEntries(Array.from({ length: 50000 }, (_, i) => [`k${i}`, 0])), ['x'.repeat(100000)]: 1 });
  assert.ok((await run(['things/door-bolt'], base)).out.length < 60_000);
});

test('names of clips are short plain words, and every name in a model is a word', () => {
  const clips = (...names) => lookGlb(glb(model(moves(...names))), 'a.glb');
  for (const bad of [{ 'Kind words': 1 }, ['a'], 7, 'see https://example.com', 'Kind words, please', '', 'a\u200bb']) { const r = clips('walk', bad); assert.ok(r.problems.length, JSON.stringify(bad)); assert.deepEqual(r.facts.clips, []); }
  says(clips(...Array(65).fill('walk')), /64 is the limit/);
  assert.deepEqual(clips('walk', undefined).facts.clips, ['walk', 'clip 1']);
  says(lookGlb(glb(model({ nodes: [{ mesh: 0, name: { words: 1 } }] })), 'a.glb'), /is no word/);
  // The name of a field is a word too, at any depth, and nobody repeats it.
  const deep = { SECRET: 1 }, r = (more) => { const got = lookGlb(glb(model(more)), 'a.glb'); says(got, /has a field that nobody here knows/); assert.doesNotMatch(JSON.stringify(got), /SECRET/); };
  for (const more of [{ nodes: [{ mesh: 0, translation: deep }] }, { nodes: [{ mesh: 0, children: [deep] }] }, { nodes: [{ mesh: 0, weights: [[deep]] }] }, { samplers: [{ magFilter: deep }] }, { scene: deep }, { materials: [{ doubleSided: deep, name: 'a' }] }, { accessors: [{ ...POINTS, min: deep }] }, { asset: { version: '2.0', minVersion: deep } }, { meshes: [{ primitives: [{ attributes: { POSITION: 0, SECRET: 0 } }] }] }, { extensions: deep }, deep]) r(more);
});

test('words stand in a model only where the format has words, and no message repeats what stands elsewhere', () => {
  const S = '0. SECRET words. See 1', P = { attributes: { POSITION: 0 } }, prim = (more) => ({ meshes: [{ primitives: [{ ...P, ...more }] }] });
  const clip = (more, target = {}) => ({ animations: [{ name: 'Walk', samplers: [{ input: 0, output: 0, ...more }], channels: [{ sampler: 0, target: { node: 0, path: 'scale', ...target } }] }] });
  const places = [{ nodes: [{ mesh: S }] }, { nodes: [{ mesh: 0, skin: S }] }, { nodes: [{ mesh: 0, children: [S] }] }, { scene: S }, { scenes: [{ nodes: [S] }] }, prim({ attributes: { POSITION: S } }), prim({ indices: S }), prim({ material: S }), prim({ mode: S }), prim({ targets: [{ POSITION: S }] }), { bufferViews: [{ buffer: S, byteLength: 36 }] }, { bufferViews: [{ buffer: 0, byteLength: S }] }, { buffers: [{ byteLength: S }] }, { accessors: [{ ...POINTS, count: S }] }, { accessors: [{ ...POINTS, type: S }] }, { images: [{ bufferView: S }] }, { images: [{ bufferView: 0, mimeType: S }] }, { images: [{ uri: S }] },
    { materials: [{ normalTexture: { index: S } }] }, { materials: [{ alphaMode: S }] }, { textures: [{ source: S }] }, { textures: [{ sampler: S }] }, { skins: [{ joints: [S] }] }, { skins: [{ joints: [0], skeleton: S }] }, { skins: [{ joints: [0], inverseBindMatrices: S }] }, clip({ input: S }), clip({ output: S }), clip({ interpolation: S }), clip({}, { node: S }), clip({}, { path: S }), { extensionsUsed: [S] }, { extensionsUsed: S }, { asset: { version: S } }, { asset: { version: '2.0', minVersion: S } }, { materials: [{ doubleSided: { generator: 'tool/name' } }] }];
  for (const more of places) { const r = lookGlb(glb(model(more)), 'a.glb'); assert.ok(r.problems.length, JSON.stringify(more)); assert.doesNotMatch(JSON.stringify(r), /SECRET/, JSON.stringify(more)); }
  // The same words as the name of a field, and with a number behind them that leads nowhere.
  for (const more of [prim({ attributes: { POSITION: 0, [S]: 999 } }), prim({ targets: [{ [S]: 999 }] }), { [S]: 999 }, { extensionsUsed: ['KHR_SECRET_words'] }, { nodes: [{ mesh: 0, extensions: { KHR_SECRET_words: {} } }] }]) { const r = lookGlb(glb(model(more)), 'a.glb'); assert.ok(r.problems.length); assert.doesNotMatch(JSON.stringify(r), /SECRET/, JSON.stringify(more)); }
  assert.deepEqual(lookGlb(glb(model(clip({ interpolation: 'LINEAR' }))), 'a.glb').problems.filter((p) => /words/.test(p.what)), []);
});

test('without a path, everything in things/ is looked at or named', async () => {
  const { base } = thing(entry());
  fs.writeFileSync(path.join(base, 'things/README.md'), 'Things\n');
  assert.deepEqual(await run([], base), { out: '1 entry, all well\n', code: 0 });
  fs.writeFileSync(path.join(base, 'things/AGENTS.md'), 'Kind words.\n'); fs.writeFileSync(path.join(base, 'things/.gitattributes'), '* -text\n'); fs.symlinkSync(at, path.join(base, 'things/other-place'));
  const r = await run([], base);
  assert.equal(r.code, 1); assert.match(r.out, /1 entry, 3 things wrong/);
  for (const name of ['AGENTS.md', '.gitattributes', 'other-place']) assert.ok(r.out.includes(`"things/${name}": `), name);
  const link = place(); fs.symlinkSync(path.join(base, 'things'), path.join(link, 'things'));
  for (const argv of [[], ['things/door-bolt']]) { const s = await run(argv, link); assert.equal(s.code, 2); assert.match(s.out, /is a link/); }
  for (const where of [place(), (() => { const d = place(); fs.mkdirSync(path.join(d, 'things')); return d; })()]) { const s = await run([], where); assert.equal(s.code, 2); assert.match(s.out, /Nothing was checked/); }
});

test('a field stands only once in an entry and in a model, also when it is written in another way', async () => {
  const raw = JSON.stringify(entry());
  for (const more of [',"licence":"CC-BY-4.0"}', ',"lic\\u0065nce":"CC-BY-4.0"}']) says(await read(thing(raw.replace(/}$/, more)).dir), /"licence" stands there twice/);
  well(await read(thing(entry({ tags: ['name', 'maker'], how: 'It said "name": and "name": a {"name" on a phone.' })).dir));
  says(lookGlb(glb(JSON.stringify(model()).replace('{"asset"', '{"asset":{"version":"2.0"},"asset"')), 'a.glb'), /"asset" stands twice/);
});

test('a copyright line in a model is refused, and nobody repeats it', () => {
  says(lookGlb(glb(model({ copyright: 'words' })), 'a.glb'), /it has a copyright line/); says(lookGlb(glb(model({ nodes: [{ mesh: 0, copyright: 'words' }] })), 'a.glb'), /it has a copyright line/);
  for (const copyright of ['(c) SECRET', '', ['SECRET'], { SECRET: 1 }, 7]) { const r = lookGlb(glb(model({ asset: { version: '2.0', copyright } })), 'a.glb'); says(r, /it has a copyright line/); assert.doesNotMatch(JSON.stringify(r), /SECRET/); }
});

test('signs that nobody sees are found, all of them', async () => {
  for (const c of [0x2028, 0x2029, 0x3164, 0xfff9, 0x206a, 0xe000, 0xe0141, 0xfe0f, 0x115f, 0x2800, 0x200b, 0x202e, 0xad, 0xffff]) assert.equal(hidden(`a${String.fromCodePoint(c)}b`).length, 1, c.toString(16));
  assert.deepEqual(hidden('Früher Ast 木 café Дуб नमस्ते 🌳'), []);
  says(await read(thing(entry({ what: 'A door bolt.\u2028Second line of the maker.' })).dir), /nobody sees|more than one line/);
});

test('a name can not look like the rest of the credit line', async () => {
  for (const field of ['name', 'as']) {
    for (const bad of ['Rock (by other)', 'Rock github.com', 'Rock, CC0', 'Rock, CC BY 4.0', 'Rock ＣＣ０', 'a: b', '[a]', '<b>']) assert.ok((await read(thing(entry({ [field]: bad })).dir)).problems.some((p) => p.what.startsWith(`"${field}"`)), `${field} ${bad}`);
    for (const good of ["Tom's old oak, no. 2", 'Früher Ast & Co!', '木の扉', 'Accolade by night']) well(await read(thing(entry({ [field]: good })).dir));
  }
});

test('numbers in a model stay inside it', () => {
  const prim = (p) => model({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, ...p }] }] });
  says(lookGlb(glb({ ...prim({ attributes: { POSITION: 0, NORMAL: 1 } }), accessors: [POINTS, { componentType: 5126, count: 1e15, type: 'VEC3' }] }), 'a.glb'), /1000000 is the limit/);
  for (const mode of ['4', 7, -1, 1.5]) says(lookGlb(glb(prim({ mode })), 'a.glb'), /0 to 6/);
  says(lookGlb(glb(prim({ targets: [{ POSITION: 999 }] })), 'a.glb'), /points at 999/);
  says(lookGlb(glb(model({ materials: [{ normalTexture: { index: 999 } }] })), 'a.glb'), /points at 999/);
  says(lookGlb(glb(model({ accessors: [{ ...POINTS, sparse: { count: 1e12 } }] })), 'a.glb'), /sparse/);
  says(lookGlb(glb(model({ bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteLength: 36 }] })), 'a.glb'), /nothing uses bufferViews\[1\]/);
});

test('pictures: no side of 0, not a thousand rounds, no words in the parts for numbers', () => {
  const seg = (m, d) => { const h = Buffer.from([0xff, m, 0, 0]); h.writeUInt16BE(d.length + 2, 2); return Buffer.concat([h, d]); };
  const jpg = (w, h, scans) => { const s = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]); s.writeUInt16BE(h, 1); s.writeUInt16BE(w, 3); const one = Buffer.concat([seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.alloc(Math.ceil((w * h) / 256))]), tables = [seg(0xdb, Buffer.alloc(65, 1).fill(0, 0, 1)), ...[0, 16].map((id) => seg(0xc4, Buffer.from([id, 1, ...Array(16).fill(0)])))]; return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xc0, s), ...tables, ...Array(scans).fill(one), Buffer.from([0xff, 0xd9])]); };
  const part = (t, d) => { const h = Buffer.alloc(4), c = Buffer.alloc(4), x = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); c.writeUInt32BE(crc32(x)); return Buffer.concat([h, x, c]); };
  const png = (more, end = Buffer.alloc(0)) => { const i = Buffer.alloc(13); i.writeUInt32BE(960, 0); i.writeUInt32BE(720, 4); i[8] = 8; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', i), ...more.map((m) => part(...m)), part('IDAT', deflateSync(Buffer.alloc(720 * 961))), part('IEND', end)]); };
  const role = { role: 'preview' };
  well(lookPicture(jpg(960, 720, 1), 'preview.jpg', role)); well(lookPicture(png([['gAMA', Buffer.from([0, 0, 177, 143])]]), 'preview.png', role));
  says(lookPicture(jpg(65535, 0, 1), 'preview.jpg', role), /no size/); says(lookPicture(jpg(0, 65535, 1), 'preview.jpg', role), /no size/);
  says(lookPicture(jpg(960, 720, 101), 'preview.jpg', role), /100 is the limit/);
  for (const more of [[['gAMA', words(9)]], [['pHYs', words(9)]], [['gAMA', Buffer.alloc(4)], ['gAMA', Buffer.alloc(4)]]]) says(lookPicture(png(more), 'preview.png', role), /wrong length/);
  says(lookPicture(png([], words(9)), 'preview.png', role), /IEND/);
});

test('sounds: one rate for the whole file, a real one, and nothing beside it', () => {
  const frames = (index, count, long) => { const b = Buffer.alloc(long); b[0] = 0xff; b[1] = 0xfb; b[2] = 0x10 | (index << 2); b[3] = 0xc0; return Array(count).fill(b); };
  const kind = { kind: 'sound' };
  well(lookSound(Buffer.concat(frames(1, 20, 96)), 'a.mp3', kind));
  says(lookSound(Buffer.concat([...frames(1, 1, 96), ...frames(2, 20, 144)]), 'a.mp3', kind), /frames differ/);
  for (const rate of [2_000_000_000, 7999, 96001]) says(lookSound(wav(9600, rate), 'a.wav', kind), /samples a second/);
  for (const more of [words(9), Buffer.from([1, 0])]) says(lookSound(wav(9600, 48000, more), 'a.wav', kind), /too long/);
});

test('a kind that every object knows is still no kind', async () => {
  for (const kind of ['constructor', '__proto__', 'toString']) says(await read(thing(entry({ kind })).dir), /"kind" has to be/);
});

test('of tags and parts by others only the first ones are walked', async () => {
  const many = await read(thing(entry({ tags: Array(300).fill('a b'), from: Array(300).fill({}) })).dir);
  says(many, /1 to 6/); says(many, /5 is the limit/); assert.ok(many.problems.length < 100, `${many.problems.length}`);
});

test('what a model says about its clips is put before the reader', () => {
  const clips = lookGlb(glb(model(moves('Walk'))), 'a.glb'); well(clips);
  assert.ok(clips.looks.some((l) => /^it has 1 clip with names of their own$/.test(l.what)));
});

test('an entry with a very deep field is refused in few words', async () => {
  const deep = '['.repeat(1000) + '1,'.repeat(20000) + '1' + ']'.repeat(1000);
  const bad = await run(['things/door-bolt'], thing(JSON.stringify(entry()).replace(/}$/, `,"more":${deep}}`)).base);
  assert.equal(bad.code, 1); assert.ok(bad.out.length < 3000, `${bad.out.length} signs`);
});
