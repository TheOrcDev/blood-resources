#!/usr/bin/env node
// Draws the preview of a model with ORC BLOOD, as the cards on our page have it: same angle, same light, same ground.
//   node docs/preview.mjs ../orc-blood things/ID/NAME.glb [night]
// The first word is your clone of ORC BLOOD. With `night` there is no ground and it is dark around it: for things that glow or fly in space.
// It builds a game with nothing but the model in it in a new folder of its own, lets `orc see` draw it, and takes the folder away again. It reads the
// one model and writes one picture beside it, preview.png. It writes over no file.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LENS = 30, FILL = 0.8, MOST = 300 * 1024, SIZES = ['960x720', '640x480'];
const stop = (why) => { console.error(why); process.exit(1); };
const [engine, model, how, ...more] = process.argv.slice(2), night = how === 'night';
if (!model || more.length || (how !== undefined && !night)) stop('Write: node docs/preview.mjs ../orc-blood things/ID/NAME.glb [night]');
const orc = path.resolve(engine, 'cli/orc.mjs'), out = path.join(path.dirname(path.resolve(model)), 'preview.png');
if (!fs.existsSync(orc)) stop('The first word has to be the folder of your clone of ORC BLOOD: https://github.com/TheOrcDev/orc-blood');
for (const name of ['preview.png', 'preview.jpg']) if (fs.existsSync(path.join(path.dirname(out), name))) stop(`There is a ${name} already. Put it away first if you want a new one`);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => a.map((x) => x / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Every point of the model where its scene puts it. By day only what one sees: those over the ground, and those where an edge goes into it. */
function pointsOf(file) {
  const b = fs.readFileSync(file);
  if (b.length < 28 || b.toString('latin1', 0, 4) !== 'glTF') stop('That is no .glb');
  const long = b.readUInt32LE(12), json = JSON.parse(b.toString('utf8', 20, 20 + long)), bin = b.subarray(28 + long), points = [];
  if (json.skins?.length) stop('This model has bones. Show it in a game of yours instead, docs/preview.md says how');
  const turned = ([x, y, z, w], p) => { const t = cross([x, y, z], p).map((v) => 2 * v), u = cross([x, y, z], t); return p.map((v, i) => v + w * t[i] + u[i]); };
  const number = { 5121: (at) => bin.readUInt8(at), 5123: (at) => bin.readUInt16LE(at), 5125: (at) => bin.readUInt32LE(at) }, wide = { 5121: 1, 5123: 2, 5125: 4 };
  /** The corners in their order: three for each triangle. */
  const cornersOf = (prim, count) => {
    if (prim.indices === undefined) return Array.from({ length: count }, (_, i) => i);
    const a = json.accessors[prim.indices], from = (json.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count }, (_, i) => number[a.componentType](from + i * wide[a.componentType]));
  };
  const walk = (index, above) => {
    const node = json.nodes[index], m = node.matrix, s = node.scale ?? [1, 1, 1], t = node.translation ?? [0, 0, 0];
    const place = (p) => above(m ? [0, 1, 2].map((i) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]) : turned(node.rotation ?? [0, 0, 0, 1], p.map((v, i) => v * s[i])).map((v, i) => v + t[i]));
    for (const prim of json.meshes?.[node.mesh]?.primitives ?? []) {
      const a = json.accessors[prim.attributes.POSITION], view = json.bufferViews[a.bufferView];
      if (a.componentType !== 5126) stop('Its points are packed. Export it without compression');
      const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), step = view.byteStride ?? 12;
      const own = Array.from({ length: a.count }, (_, i) => place([0, 4, 8].map((k) => bin.readFloatLE(from + i * step + k))));
      if (!own.flat().every(Number.isFinite)) stop('Some of its points are no numbers. Export it again');
      for (const p of own) if (night || p[1] >= 0) points.push(p);
      const corners = night || (prim.mode ?? 4) < 4 ? [] : cornersOf(prim, a.count), strip = (prim.mode ?? 4) > 4;
      for (let i = 2; i < corners.length; i += strip ? 1 : 3) {
        const three = [corners[prim.mode === 6 ? 0 : i - 2], corners[i - 1], corners[i]].map((k) => own[k]);
        three.forEach((p, k) => { const q = three[(k + 1) % 3]; if (p[1] < 0 !== q[1] < 0) { const t = p[1] / (p[1] - q[1]); points.push([p[0] + (q[0] - p[0]) * t, 0, p[2] + (q[2] - p[2]) * t]); } });
      }
    }
    for (const child of node.children ?? []) walk(child, place);
  };
  for (const index of json.scenes[json.scene ?? 0].nodes) walk(index, (p) => p);
  if (!points.length) stop(night ? 'There is no model in this file' : 'Nothing of it stands over the ground. Its foot belongs at 0');
  return points;
}

/** How large the model is drawn, how high it stands, and where the camera is, so that it takes four fifths of the picture. */
function standing(points) {
  const ends = (of) => points.reduce(([low, high], p) => [Math.min(low, of(p)), Math.max(high, of(p))], [Infinity, -Infinity]);
  const box = [0, 1, 2].map((i) => ends((p) => p[i])), size = 3 / Math.hypot(...box.map(([low, high]) => high - low)), up = night ? 0.25 - box[1][0] * size : 0;
  const all = points.map((p) => [p[0] * size, p[1] * size + up, p[2] * size]);
  // The front looks to -z. 32 degrees to the side and 16 up.
  const side = 32 * Math.PI / 180, high = 16 * Math.PI / 180, back = [-Math.sin(side) * Math.cos(high), Math.sin(high), -Math.cos(side) * Math.cos(high)];
  const ahead = back.map((x) => -x), right = unit(cross(ahead, [0, 1, 0])), over = cross(right, ahead), ty = Math.tan(LENS * Math.PI / 360), tx = ty * 4 / 3;
  let aim = [0, 1, 2].map((i) => all.reduce((sum, p) => sum + p[i], 0) / all.length), far = 8;
  for (let round = 0; round < 60; round++) {
    const x = [Infinity, -Infinity], y = [Infinity, -Infinity];
    for (const p of all) {
      const q = p.map((v, i) => v - aim[i] - back[i] * far), z = Math.max(dot(q, ahead), 0.01), a = dot(q, right) / z / tx, b = dot(q, over) / z / ty;
      x[0] = Math.min(x[0], a); x[1] = Math.max(x[1], a); y[0] = Math.min(y[0], b); y[1] = Math.max(y[1], b);
    }
    aim = aim.map((v, i) => v + right[i] * (x[0] + x[1]) / 2 * tx * far + over[i] * (y[0] + y[1]) / 2 * ty * far);
    far *= Math.max(x[1] - x[0], y[1] - y[0]) / 2 / FILL;
  }
  return { size, up, aim, eye: aim.map((v, i) => v + back[i] * far) };
}

const { size, up, aim, eye } = standing(pointsOf(model)), at = (p) => `kit.vec3(${p.map((x) => x.toFixed(4)).join(', ')})`;
const light = night
  ? ['p.sky = kit.rgb(0x0C0E16)', 'p.horizon = kit.rgb(0x161925)', 'p.haze = 100000.0', 'p.sun = kit.vec3(-0.66, 0.36, -0.66)', 'p.shade = 0.12', 'p.exposure = 0.48']
  : ['p.sky = kit.rgb(0x8FA3B5)', 'p.horizon = kit.rgb(0xAEBBC6)', 'p.haze = 40.0', 'p.sun = kit.vec3(-0.78, 0.62, 0.0)', 'p.shade = 0.42', 'p.exposure = 1.45',
    'p.add(kit.Thing { shape: .Box, at: kit.vec3(0.0, -0.5, 0.0), size: kit.vec3(400.0, 1.0, 400.0), color: kit.rgb(0x8E8A82), rough: 0.95 })'];
const game = `/// One model on plain ground, for its preview.
namespace game

pub struct Play { ticks: u64 = 0 }

impl kit.Game for Play {
    fn about() -> kit.About {
        let a = kit.about("Preview").action("nothing", ["KeyN"])
        a.model("thing.glb")
    }
    fn meshes(_level: u32) -> Vec<kit.Mesh> { [] }
    fn start(_seed: u64, _level: u32) -> Self { Play {} }
    fn step(mut g: Self, _i: kit.Input, mut _s: kit.Sound) { g.ticks += 1 }
    fn draw(_g: Self, mut p: kit.Picture) {
        p.camera = kit.camera(${at(eye)}, ${at(aim)}, ${LENS.toFixed(1)})
        p.clouds = 0.0
        ${light.join('\n        ')}
        p.add(kit.Thing { shape: .Model(0), at: kit.vec3(0.0, ${up.toFixed(4)}, 0.0), size: kit.vec3(${Array(3).fill(size.toFixed(5)).join(', ')}) })
    }
    fn state(_g: Self) -> kit.State { .Playing }
    fn numbers(_g: Self, mut _n: kit.Numbers) {}
    fn auto(_g: Self) -> Option<kit.Moves> { .None }
}
`;

const place = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-')), folder = path.join(place, 'preview');
const run = (cwd, ...words) => { const r = spawnSync(process.execPath, [orc, ...words], { cwd, encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${r.stdout}${r.stderr}`.trim() || 'orc did not start'); };
try {
  run(place, 'new', folder, '--from', 'space');
  for (const name of fs.readdirSync(path.join(folder, 'game'))) if (name.endsWith('.blood') && !['web.blood', 'package.blood'].includes(name)) fs.rmSync(path.join(folder, 'game', name));
  for (const name of ['assets', 'plays']) { fs.rmSync(path.join(folder, name), { recursive: true }); fs.mkdirSync(path.join(folder, name)); }
  fs.writeFileSync(path.join(folder, 'game/game.blood'), game);
  fs.copyFileSync(model, path.join(folder, 'assets/thing.glb'));
  let picture;
  for (const size of SIZES) {
    run(folder, 'see', '--at', '0.5s', '--size', size, '--no-words', '--level', 'high', '--out', 'preview.png');
    picture = fs.readFileSync(path.join(folder, 'preview.png'));
    if (picture.length <= MOST) break;
  }
  fs.writeFileSync(out, picture, { flag: 'wx' });
  console.log(`preview.png is there, ${Math.ceil(picture.length / 1024)} KB. Look at it, and then run the check.`);
} catch (e) {
  console.error(e.message); process.exitCode = 1;
} finally {
  fs.rmSync(place, { recursive: true, force: true });
}
