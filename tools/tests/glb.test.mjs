import { test } from 'node:test';
import assert from 'node:assert/strict';
import { look, clean, picturesIn } from '../lib/glb.mjs';

const JSON_TYPE = 0x4e4f534a;
const BIN_TYPE = 0x004e4942;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function buildGlb(json, bin = Buffer.alloc(0), extra = {}) {
  const jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const jsonData = extra.jsonData ?? Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const chunks = [{ type: extra.jsonType ?? JSON_TYPE, data: jsonData }];
  if (bin.length || extra.forceBin) {
    const binPad = (4 - (bin.length % 4)) % 4;
    const binData = extra.binData ?? Buffer.concat([bin, Buffer.alloc(binPad)]);
    chunks.push({ type: extra.binType ?? BIN_TYPE, data: binData });
  }
  if (extra.chunks) chunks.push(...extra.chunks);
  const body = Buffer.concat(chunks.map((c) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(c.data.length, 0);
    head.writeUInt32LE(c.type, 4);
    return Buffer.concat([head, c.data]);
  }));
  const header = Buffer.alloc(12);
  header.write(extra.magic ?? 'glTF', 0);
  header.writeUInt32LE(extra.version ?? 2, 4);
  header.writeUInt32LE(extra.length ?? 12 + body.length, 8);
  return Buffer.concat([header, body, extra.after ?? Buffer.alloc(0)]);
}

function positions(verts) {
  const buf = Buffer.alloc(verts.length * 12);
  verts.forEach((p, i) => p.forEach((x, k) => buf.writeFloatLE(x, i * 12 + k * 4)));
  return buf;
}

function modelJson(over = {}) {
  return {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }], name: 'mesh' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
    ...over,
  };
}

function triangle(verts = [[0, 0, 0], [1, 0, 0], [0, 1, 0]], over = {}, extra = {}) {
  const bin = positions(verts);
  const json = modelJson({
    accessors: [{
      bufferView: 0,
      componentType: 5126,
      count: verts.length,
      type: 'VEC3',
      min: [0, 1, 2].map((k) => Math.min(...verts.map((p) => p[k]))),
      max: [0, 1, 2].map((k) => Math.max(...verts.map((p) => p[k]))),
    }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
    buffers: [{ byteLength: bin.length }],
    ...over,
  });
  return buildGlb(json, bin, extra);
}

function whats(result) {
  return result.problems.map((p) => p.what);
}

function looksWhat(result) {
  // How many names it has is said for each of them.
  return result.looks.map((p) => p.what).filter((what) => !/^it has \d+ names of parts/.test(what));
}

test('a good file is taken', () => {
  const bytes = triangle();
  const result = look(bytes, 'box.glb', { kind: 'model', role: 'thing' });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.looks.map((p) => p.what), ['it has 2 names of parts or of the program that made it']);
  assert.equal(result.facts.triangles, 1);
  assert.deepEqual(result.facts.metres, [1, 1, 0]);
  assert.equal(result.facts.pictures, 0);
  assert.deepEqual(result.facts.clips, []);
});

test('it names normals that have no length or a wrong one, and takes the file all the same', () => {
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0]], up = [0, 0, 1];
  const model = (normals, more = {}, parts = 1) => {
    const points = positions(normals.map((_, i) => corners[i % 3])), bin = Buffer.concat([points, positions(normals)]);
    return look(buildGlb(modelJson({
      meshes: [{ primitives: Array(parts).fill({ attributes: { POSITION: 0, NORMAL: 1 }, mode: 4 }), name: 'mesh' }],
      accessors: [{ ...modelJson().accessors[0], count: normals.length }, { bufferView: 1, componentType: 5126, count: normals.length, type: 'VEC3', ...more }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: points.length }, { buffer: 0, byteOffset: points.length, byteLength: normals.length * 12 }], buffers: [{ byteLength: bin.length }],
    }), bin), 'box.glb');
  };
  for (const fine of [[up, up, up], [[0.6, 0, 0.8], [0, -1, 0], [0.5774, 0.5774, 0.5774]]]) assert.deepEqual(looksWhat(model(fine)), []);
  for (const odd of [[0, 0, 0], [0, 0, 2], [0, 0.5, 0], [0, 0, 0.95], [0, 0, 1.05], [NaN, 0, 1], [Infinity, 0, 0]]) {
    const r = model([up, odd, up]); assert.deepEqual(looksWhat(r), ['1 of its 3 normals have no length or a wrong one'], String(odd)); assert.deepEqual(whats(r), []);
  }
  // Lengths as whole bytes and shorts round them: always fine. Five in a hundred too short: never.
  const stored = (size, full, length) => {
    const many = 500, step = size * 4, from = many * 12, bin = Buffer.alloc(from + many * step); positions(Array.from({ length: many }, (_, i) => corners[i % 3])).copy(bin);
    for (let i = 0; i < many; i++) {
      const z = 1 - 2 * (i + 0.5) / many, r = Math.sqrt(1 - z * z), way = [r * Math.cos(i * 2.4), r * Math.sin(i * 2.4), z];
      way.forEach((v, k) => bin[size === 1 ? 'writeInt8' : 'writeInt16LE'](Math.trunc(v * length * full), from + i * step + k * size));
    }
    return look(buildGlb(modelJson({
      extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, mode: 4 }], name: 'mesh' }],
      accessors: [{ ...modelJson().accessors[0], count: many }, { bufferView: 1, componentType: size === 1 ? 5120 : 5122, normalized: true, count: many, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: from }, { buffer: 0, byteOffset: from, byteLength: many * step, byteStride: step }], buffers: [{ byteLength: bin.length }],
    }), bin), 'box.glb');
  };
  for (const [size, full] of [[1, 127], [2, 32767]]) {
    const fine = stored(size, full, 1); assert.deepEqual(whats(fine), []); assert.deepEqual(looksWhat(fine), []);
    assert.deepEqual(looksWhat(stored(size, full, 0.95)), ['500 of its 500 normals have no length or a wrong one']);
  }
  // Parts that share their normals count once.
  assert.deepEqual(looksWhat(model([up, [0, 0, 0], [0, 0, 0]], {}, 5)), ['2 of its 3 normals have no length or a wrong one']);
});

test('the look at normals is a hint: more of them than it reads, in parts that nothing draws, stop no file', () => {
  const many = 300_000, bin = Buffer.alloc(36 + many * 12);
  positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]).copy(bin);
  for (let i = 0; i < many; i++) bin.writeFloatLE(1, 36 + i * 12);
  bin.writeFloatLE(0, 36);
  const far = { bufferView: 1, componentType: 5126, count: many, type: 'VEC3', min: [0, 0, 0], max: [1, 0, 0] }, zeros = (count) => ({ componentType: 5126, count, type: 'VEC3' });
  const says = (...normals) => {
    const r = look(buildGlb(modelJson({
      meshes: [...modelJson().meshes, { primitives: [{ attributes: { POSITION: 1 }, mode: 0 }] }, ...normals.map((_, i) => ({ primitives: [{ attributes: { POSITION: i + 2 + normals.length, NORMAL: i + 2 }, mode: 0 }] }))],
      accessors: [modelJson().accessors[0], far, ...normals, ...normals.map((a) => ({ componentType: 5126, count: a.count, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] }))],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: many * 12 }], buffers: [{ byteLength: bin.length }],
    }), bin), 'box.glb');
    assert.deepEqual(whats(r), []); return looksWhat(r);
  };
  const f = () => ({ ...far }), more = 'have no length or a wrong one. It has more, which were not looked at';
  // No part of the file behind them: all are zero, and each counts.
  assert.deepEqual(says(zeros(3)), ['3 of its 3 normals have no length or a wrong one']);
  // Good ones all, and still it says that it has not seen them all.
  const fine = Buffer.alloc(4); fine.writeFloatLE(1); fine.copy(bin, 36);
  assert.deepEqual(says(f(), f(), f()), []); assert.deepEqual(says(f(), f(), f(), zeros(100_001)), ['only 900000 of its normals were looked at, and it has more']);
  bin.writeFloatLE(0, 36);
  assert.deepEqual(says(f(), f(), f()), ['3 of its 900000 normals have no length or a wrong one']);
  assert.deepEqual(says(f(), f(), f(), f()), [`3 of the 900000 normals looked at ${more}`]);
  assert.deepEqual(says(f(), f(), f(), zeros(100_000)), ['100003 of its 1000000 normals have no length or a wrong one']);
  assert.deepEqual(says(f(), f(), f(), zeros(100_001)), [`3 of the 900000 normals looked at ${more}`]);
});

test('it refuses anything that is not glTF 2, a length that does not fit, bytes after the end, and more than one binary part', () => {
  const good = triangle();
  const notGlb = look(Buffer.from('not a glb file!!'), 'x.glb');
  assert.match(whats(notGlb).join('\n'), /no \.glb|too short/);

  const v1 = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {}, { version: 1 });
  assert.match(whats(look(v1, 'v1.glb')).join('\n'), /glTF 1/);

  const oldAsset = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], { asset: { version: '1.0' } });
  assert.match(whats(look(oldAsset, 'old.glb')).join('\n'), /not glTF 2\.0 inside/);

  const cut = Buffer.from(good);
  cut.writeUInt32LE(cut.length + 80, 8);
  assert.match(whats(look(cut, 'cut.glb')).join('\n'), /length says|does not fit|only .* are there/);

  const tail = Buffer.concat([good, Buffer.from('JUNK')]);
  assert.match(whats(look(tail, 'tail.glb')).join('\n'), /bytes after the end/);

  const two = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {}, {
    chunks: [{ type: BIN_TYPE, data: Buffer.alloc(4) }],
  });
  assert.match(whats(look(two, 'two.glb')).join('\n'), /more than one binary part/);

  const odd = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {}, {
    chunks: [{ type: 0x4b4e554a, data: Buffer.alloc(4) }],
  });
  assert.match(whats(look(odd, 'odd.glb')).join('\n'), /not JSON or BIN/);
});

test('it refuses every uri, also data:, and names where it stands', () => {
  const dataUri = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    buffers: [{ byteLength: 36, uri: 'data:application/octet-stream;base64,AAAA' }],
  });
  const data = look(dataUri, 'data.glb');
  assert.match(whats(data).join('\n'), /buffers\[0\]\.uri/);
  assert.match(whats(data).join('\n'), /data:/);

  const fileUri = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    images: [{ uri: 'http://example.com/x.png', name: 'skin' }],
  });
  const file = look(fileUri, 'file.glb');
  assert.match(whats(file).join('\n'), /images\[0\]\.uri/);
});

test('it refuses every extension that docs/entry.md does not name', () => {
  const bytes = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    extensionsUsed: ['KHR_draco_mesh_compression'],
    extensionsRequired: ['KHR_draco_mesh_compression'],
  });
  const text = whats(look(bytes, 'draco.glb')).join('\n');
  assert.match(text, /KHR_draco_mesh_compression/);
  assert.match(text, /not taken/);

  const allowed = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    extensionsUsed: ['KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_specular'],
  });
  assert.deepEqual(look(allowed, 'ok.glb').problems, []);
});

test('it refuses extras, and looks at every word: 64 signs at most, and only plain ones', () => {
  const extras = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    nodes: [{ mesh: 0, name: 'box', extras: { note: 'hidden' } }],
  });
  assert.match(whats(look(extras, 'extras.glb')).join('\n'), /nodes\[0\] has extras/);

  const oddKey = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }], name: 'mesh', foo: 1 }],
  });
  assert.match(whats(look(oddKey, 'foo.glb')).join('\n'), /meshes\[0\] has a field that nobody here knows/);

  const long = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    asset: { version: '2.0', generator: 'g'.repeat(80), copyright: 'c'.repeat(70) },
  });
  const words = whats(look(long, 'long.glb')).join('\n');
  assert.match(words, /asset\.generator has 80 signs/);
  assert.match(words, /it has a copyright line/);

  const hidden = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    nodes: [{ mesh: 0, name: `box\u200b` }],
  });
  assert.match(whats(look(hidden, 'zw.glb')).join('\n'), /signs we don't take/);

  const turned = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }], name: `mesh\u202e` }],
  });
  assert.match(whats(look(turned, 'rtl.glb')).join('\n'), /signs we don't take/);

  // No message repeats a word of the file, and clean takes out the names that we don't take.
  for (const name of ['a@b', 'a/b', 'a: b', 'caf\u00e9', 'a\nb']) {
    const r = look(triangle(undefined, { nodes: [{ mesh: 0, name }] }), 'n.glb'); assert.deepEqual(whats(r), ["nodes[0].name has signs we don't take"]);
    const out = clean(triangle(undefined, { nodes: [{ mesh: 0, name }] })); assert.deepEqual(out.removed, ['the name of nodes[0]']); assert.deepEqual(whats(look(out.bytes, 'n.glb')), []);
  }
  for (const generator of ['ORC BLOOD starters/art', 'bloodshot', 'glTF-Transform v4.1.0']) assert.deepEqual(whats(look(triangle(undefined, { asset: { version: '2.0', generator } }), 'g.glb')), []);
  for (const generator of ['https://example.com', 'a@b']) assert.deepEqual(whats(look(triangle(undefined, { asset: { version: '2.0', generator } }), 'g.glb')), ["asset.generator has signs we don't take"]);
  const odd = look(triangle(undefined, { SECRET: 1, extensionsUsed: ['SECRET'], asset: { version: 'SECRET' } }), 'o.glb'); assert.ok(odd.problems.length >= 3); assert.doesNotMatch(JSON.stringify(odd), /SECRET/);
  // Numbers that no mesh, clip or skin uses are bytes that nobody sees.
  const free = modelJson(); assert.match(whats(look(buildGlb({ ...free, accessors: [free.accessors[0], free.accessors[0]] }, positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]])), 'f.glb')).join('\n'), /nothing uses accessors\[1\]/);
});

test('it refuses unused bytes, a description over 1 MB, and one nested deeper than 32', () => {
  const gapBin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), Buffer.from('HIDDEN!!')]);
  const gap = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    buffers: [{ byteLength: gapBin.length }],
  }, { binData: gapBin });
  assert.match(whats(look(gap, 'gap.glb')).join('\n'), /unused/);

  let deep = { leaf: true };
  for (let i = 0; i < 40; i++) deep = { n: deep };
  const nested = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], { extras: deep });
  assert.match(whats(look(nested, 'deep.glb')).join('\n'), /deeper than 32/);

  const fat = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], { extras: { pad: 'x'.repeat(1_000_100) } });
  assert.match(whats(look(fat, 'fat.glb')).join('\n'), /1 MB is the limit/);
});

test('it refuses more than 200,000 triangles, and gives each picture inside to picture.mjs with the role inside', () => {
  const n = 200_001 * 3;
  const indexBytes = Buffer.alloc(n);
  for (let i = 0; i < 200_001; i++) {
    indexBytes[i * 3] = 0;
    indexBytes[i * 3 + 1] = 1;
    indexBytes[i * 3 + 2] = 2;
  }
  const bin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), indexBytes]);
  const many = buildGlb({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }], name: 'mesh' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5121, count: n, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: n },
    ],
    buffers: [{ byteLength: bin.length }],
  }, bin);
  const counted = look(many, 'many.glb');
  assert.equal(counted.facts.triangles, 200_001);
  assert.match(whats(counted).join('\n'), /200001 triangles/);

  const withPicBin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), PNG]);
  const withPic = buildGlb({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }], name: 'mesh' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: PNG.length },
    ],
    buffers: [{ byteLength: withPicBin.length }],
    images: [{ bufferView: 1, mimeType: 'image/png', name: 'skin' }],
  }, withPicBin);

  const calls = [];
  const stubbed = look(withPic, 'pic.glb', {
    kind: 'model',
    role: 'thing',
    pictureLook(img, imgName, opts) {
      calls.push({ bytes: img.length, name: imgName, role: opts.role, kind: opts.kind });
      return { facts: { wide: 1, high: 1, clear: false }, looks: [], problems: [] };
    },
  });
  assert.equal(stubbed.facts.pictures, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].role, 'inside');
  assert.equal(calls[0].kind, 'model');
  assert.equal(calls[0].name, 'image 0');
  assert.equal(calls[0].bytes, PNG.length);
  assert.deepEqual(stubbed.problems.filter((p) => p.what.includes('NOT CHECKED')), []);

  const waiting = look(withPic, 'pic.glb', { kind: 'model', pictureLook: null });
  assert.match(whats(waiting).join('\n'), /NOT CHECKED/);
  assert.match(whats(waiting).join('\n'), /images\[0\]/);
});

test('clean takes out extras, copyright and generator and changes nothing else', () => {
  const verts = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
  const bytes = triangle(verts, {
    asset: { version: '2.0', generator: 'bloodshot', copyright: 'me' },
    nodes: [{ mesh: 0, name: 'box', extras: { tool: 'blender' } }],
  });
  const before = look(bytes, 'dirty.glb');
  assert.ok(whats(before).some((w) => w.includes('extras')));

  const result = clean(bytes);
  assert.ok(result.removed.some((w) => w.includes('extras')));
  assert.ok(result.removed.some((w) => w.includes('generator')));
  assert.ok(result.removed.some((w) => w.includes('copyright')));
  assert.deepEqual(result.left, []);

  const after = look(result.bytes, 'clean.glb');
  assert.equal(after.facts.triangles, 1);
  assert.deepEqual(after.facts.metres, [1, 1, 0]);
  assert.ok(!whats(after).some((w) => /extras|generator|copyright/.test(w)));

  const again = clean(result.bytes);
  assert.deepEqual(again.removed, []);
  assert.equal(again.bytes, result.bytes);

  const parsed = look(result.bytes, 'clean.glb');
  assert.ok(parsed.facts.triangles === 1);
});

test('it gives a line in looks, and refuses nothing, when the foot is not at 0 or the thing is over 50 metres', () => {
  const lifted = triangle([[0, 1, 0], [1, 1, 0], [0, 2, 0]]);
  const up = look(lifted, 'up.glb');
  assert.deepEqual(up.problems, []);
  assert.match(looksWhat(up).join('\n'), /foot is at/);
  assert.match(looksWhat(up).join('\n'), /not 0/);

  const huge = triangle([[0, 0, 0], [60, 0, 0], [0, 1, 0]]);
  const big = look(huge, 'big.glb');
  assert.deepEqual(big.problems, []);
  assert.match(looksWhat(big).join('\n'), /60 m/);
});

test('it refuses numbers that point outside the file, without reading there', () => {
  const tiny = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    accessors: [{ bufferView: 0, componentType: 5126, count: 1_000_000, type: 'VEC3' }],
  });
  const mem = process.memoryUsage().heapUsed;
  const result = look(tiny, 'claim.glb');
  const used = process.memoryUsage().heapUsed - mem;
  assert.match(whats(result).join('\n'), /accessors\[0\].*past the end|reads past the end/);
  assert.ok(used < 20_000_000, `allocated too much: ${used}`);

  const badNode = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    nodes: [{ mesh: 9, name: 'box' }],
  });
  assert.match(whats(look(badNode, 'mesh.glb')).join('\n'), /nodes\[0\]\.mesh.*not in the file/);

  const ring = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    nodes: [{ mesh: 0, name: 'a', children: [1] }, { mesh: 0, name: 'b', children: [0] }],
    scenes: [{ nodes: [0] }],
  });
  assert.match(whats(look(ring, 'ring.glb')).join('\n'), /ring/);
});

test('a part used twice counts twice', () => {
  const bytes = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    nodes: [{ mesh: 0, name: 'a' }, { mesh: 0, name: 'b' }],
    scenes: [{ nodes: [0, 1] }],
  });
  const result = look(bytes, 'twice.glb');
  assert.equal(result.facts.triangles, 2);
  assert.deepEqual(result.problems, []);
});

test('a node with more than one parent is refused at once', () => {
  const nodes = [];
  for (let i = 0; i < 20; i++) {
    nodes.push({ name: `n${i}`, children: [i + 1, i + 1] });
  }
  nodes.push({ name: 'leaf', mesh: 0 });
  const bytes = triangle([[0, 0, 0], [1, 0, 0], [0, 1, 0]], {
    nodes,
    scenes: [{ nodes: [0] }],
  });
  const t0 = Date.now();
  const result = look(bytes, 'shared-child.glb');
  assert.ok(Date.now() - t0 < 500, 'took too long');
  assert.match(whats(result).join('\n'), /more than one parent/);
});

test('a zero-filled accessor with a huge count stops without allocating memory', () => {
  const idx = Buffer.from([0, 1, 2]);
  const bytes = buildGlb({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }], name: 'mesh' }],
    accessors: [
      { componentType: 5126, count: 2_000_000, type: 'VEC3' },
      { bufferView: 0, componentType: 5121, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 3 }],
    buffers: [{ byteLength: 3 }],
  }, idx);
  const t0 = Date.now();
  const mem = process.memoryUsage().heapUsed;
  const result = look(bytes, 'zero-many.glb');
  assert.ok(Date.now() - t0 < 500, 'took too long');
  assert.ok(process.memoryUsage().heapUsed - mem < 20_000_000, 'allocated too much');
  assert.match(whats(result).join('\n'), /limit/);
});

test('an oversized file or description stops at the first limit', () => {
  const overFile = Buffer.alloc(4_000_001);
  const rFile = look(overFile, 'huge.glb');
  assert.equal(rFile.problems.length, 1);
  assert.match(rFile.problems[0].what, /4 MB is the limit/);

  const overJson = buildGlb(
    { asset: { version: '2.0' } },
    Buffer.alloc(0),
    { jsonData: Buffer.alloc(1_000_004, 0x20) },
  );
  const rJson = look(overJson, 'big-json.glb');
  assert.equal(rJson.problems.length, 1);
  assert.match(rJson.problems[0].what, /1 MB is the limit/);

  const tooManyNodes = buildGlb({
    asset: { version: '2.0' },
    nodes: Array.from({ length: 10_001 }, () => ({})),
  });
  const rNodes = look(tooManyNodes, 'many-nodes.glb');
  assert.equal(rNodes.problems.length, 1);
  assert.match(rNodes.problems[0].what, /10001 nodes/);
});

test('a picture inside a model is judged by its bytes even without a name', () => {
  const withPicBin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), PNG]);
  const withPic = buildGlb({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }], name: 'mesh' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: PNG.length },
    ],
    buffers: [{ byteLength: withPicBin.length }],
    images: [{ bufferView: 1, mimeType: 'image/png' }],
  }, withPicBin);
  const result = look(withPic, 'unnamed-pic.glb', { kind: 'model', role: 'thing' });
  assert.deepEqual(result.problems, []);
  assert.equal(result.facts.pictures, 1);
});

test('points that are no real numbers count against the limit and stop the reading', () => {
  const count = 100_000;
  const bin = Buffer.alloc(count * 12);
  for (let i = 0; i < bin.length; i += 4) bin.writeFloatLE(NaN, i);
  const many = 1000;
  const bytes = buildGlb(modelJson({
    nodes: Array.from({ length: many }, () => ({ mesh: 0 })),
    scenes: [{ nodes: Array.from({ length: many }, (_, i) => i) }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
    buffers: [{ byteLength: bin.length }],
  }), bin);
  const t0 = Date.now();
  const result = look(bytes, 'no-numbers.glb');
  assert.ok(Date.now() - t0 < 500, 'took too long');
  assert.equal(whats(result).filter((w) => /no real numbers/.test(w)).length, 1);
});

test('one mesh drawn by many nodes counts each time against the limit on points', () => {
  const count = 100_000;
  const bin = Buffer.alloc(count * 12);
  const many = 200;
  const bytes = buildGlb(modelJson({
    nodes: Array.from({ length: many }, () => ({ mesh: 0 })),
    scenes: [{ nodes: Array.from({ length: many }, (_, i) => i) }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 0 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
    buffers: [{ byteLength: bin.length }],
  }), bin);
  assert.match(whats(look(bytes, 'again.glb')).join('\n'), /more than 1000000 points/);
});

test('parts of meshes that give no point and no triangle have a limit too', () => {
  const nodes = Array.from({ length: 2000 }, () => ({ mesh: 0 }));
  const bytes = triangle(undefined, {
    nodes,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    meshes: [{ primitives: Array.from({ length: 2000 }, () => ({ attributes: {}, mode: 0 })) }],
  });
  const found = whats(look(bytes, 'many-parts.glb')).filter((w) => /more than 20000 parts/.test(w));
  assert.equal(found.length, 1);
  const fine = triangle(undefined, { nodes: nodes.slice(0, 100), scenes: [{ nodes: nodes.slice(0, 100).map((_, i) => i) }] });
  assert.deepEqual(look(fine, 'fine.glb').problems, []);
});

test('each list in a model has as many numbers as its place asks for', () => {
  const COUNT = /has another count of numbers than it needs/, see = (over, extra) => whats(look(triangle(undefined, over, extra), 'a.glb', {})), n = (long) => Array(long).fill(1), node = (more) => ({ nodes: [{ mesh: 0, ...more }] }), mat = (m) => ({ materials: [m] });
  const places = { 'nodes[0].translation': [3, (v) => node({ translation: v })], 'nodes[0].scale': [3, (v) => node({ scale: v })], 'nodes[0].rotation': [4, (v) => node({ rotation: v })], 'nodes[0].matrix': [16, (v) => node({ matrix: v })], 'materials[0].emissiveFactor': [3, (v) => mat({ emissiveFactor: v })], 'materials[0].pbrMetallicRoughness.baseColorFactor': [4, (v) => mat({ pbrMetallicRoughness: { baseColorFactor: v } })], 'materials[0].extensions.KHR_materials_specular.specularColorFactor': [3, (v) => mat({ extensions: { KHR_materials_specular: { specularColorFactor: v } } })], ...Object.fromEntries(['min', 'max'].map((k) => [`accessors[0].${k}`, [3, (v) => ({ accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', [k]: v }] })]])) };
  for (const [where, [long, over]] of Object.entries(places)) {
    assert.ok(!see(over(n(long))).some((w) => COUNT.test(w)), where);
    for (const wrong of [n(long - 1), n(long + 1), n(24), [], [...n(long - 1), [1]], [...n(long - 1), null]]) assert.ok(see(over(wrong)).some((w) => COUNT.test(w) && w.startsWith(where)), `${where}: ${JSON.stringify(wrong)}`);
  }
  // As many weights as there are shapes to go to, and the same number of shapes in each part.
  const target = { POSITION: 0 }, mesh = (weights, ...targets) => ({ meshes: [{ weights, primitives: targets.map((t) => ({ attributes: { POSITION: 0 }, targets: Array(t).fill(target) })) }] });
  assert.deepEqual(see(mesh([0, 1], 2)), []); assert.deepEqual(see({ ...mesh([0, 1], 2), ...node({ weights: [1, 0] }) }), []);
  for (const over of [mesh(n(24), 2), mesh([1], 2), mesh([0, 1], 2, 1), { ...mesh(undefined, 2), ...node({ weights: n(24) }) }, node({ weights: n(24) })]) assert.ok(see(over).some((w) => COUNT.test(w)));
  // The same name asks for something else at another place: of a texture, `scale` and `rotation` are one number.
  const textured = (more) => whats(look(triangle(undefined, mat({ normalTexture: { index: 0, ...more } })), 'a.glb', {})).filter((w) => /normalTexture/.test(w)), moved = (m) => ({ extensions: { KHR_texture_transform: m } });
  for (const good of [{}, { scale: 1 }, moved({ offset: [0, 1], rotation: 1, scale: [2, 2] })]) assert.ok(!textured(good).some((w) => COUNT.test(w) || /another kind/.test(w)), JSON.stringify(textured(good)));
  for (const wrong of [{ scale: [1, 1, 1] }, moved({ rotation: [0, 0, 0, 1] }), moved({ scale: [1, 1, 1] }), moved({ offset: [1] })]) assert.ok(textured(wrong).some((w) => COUNT.test(w)), JSON.stringify(wrong));
  // One number stays one, and a joint is named once.
  for (const over of [mat({ alphaCutoff: n(24) }), mat({ doubleSided: n(24) }), mat({ pbrMetallicRoughness: { metallicFactor: [1] } }), { skins: [{ joints: n(24).map(() => 0) }] }]) assert.ok(see(over).some((w) => COUNT.test(w)), JSON.stringify(over));
});

test('the description of a model is filled up with at most three spaces', () => {
  const json = modelJson(), bin = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]); let text = JSON.stringify(json); while (text.length % 4) text = text.replace('{', '{ ');
  const see = (behind) => whats(look(buildGlb(json, bin, { jsonData: Buffer.from(text + behind) }), 'a.glb', {}));
  assert.deepEqual(see(''), []); for (const behind of ['    ', ' '.repeat(400), '\t\n\t\n', '   ']) assert.ok(see(behind).includes('its JSON part is filled up with more than it needs'), JSON.stringify(behind));
  // Of one to three signs each is a space, and nothing stands in front either.
  const raw = (whole) => whats(look(buildGlb(json, bin, { jsonData: Buffer.from(whole) }), 'a.glb', {})), short = text.replace(/ /g, '');
  let base = short; while (base.length % 4 !== 1) base = base.replace('{', '{ ');
  assert.deepEqual(raw(`${base}   `), []); for (const end of ['\t  ', '  \n', ' \r ']) assert.ok(raw(base + end).includes('its JSON part is filled up with more than it needs'), JSON.stringify(end)); assert.ok(raw(`   ${base}`).includes('its JSON part is filled up with more than it needs'));
});

test('each byte of a view belongs to a number, and each number to its own view', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' };
  const see = (bin, views, accessors, more = {}) => whats(look(buildGlb(modelJson({ buffers: [{ byteLength: bin.length }], bufferViews: views.map((v) => ({ buffer: 0, ...v })), accessors, ...more }), bin), 'a.glb', {})), LEFT = /bufferViews\[0\] holds bytes that nothing uses/;
  const words = Buffer.from('mail me, someone');
  assert.deepEqual(see(at, [{ byteLength: 36 }], [A]), []);
  assert.ok(see(Buffer.concat([at, words]), [{ byteLength: 52 }], [A]).some((w) => LEFT.test(w)));
  // Between the numbers of a view with gaps stands 0, or another accessor.
  const wide = (fill) => { const b = Buffer.alloc(48); for (let i = 0; i < 3; i++) { at.copy(b, i * 16, i * 12, i * 12 + 12); b.write(fill, i * 16 + 12, 'latin1'); } return b; }, V = [{ byteLength: 48, byteStride: 16 }];
  assert.deepEqual(see(wide('\0'), V, [A]), []); assert.ok(see(wide('word'), V, [A]).some((w) => LEFT.test(w)));
  const C = { bufferView: 0, byteOffset: 12, componentType: 5121, normalized: true, count: 3, type: 'VEC4' }; assert.deepEqual(see(wide('word'), V, [A, C], { meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 } }] }] }), []);
  // An accessor that reads on into the next view.
  assert.ok(see(Buffer.concat([at, at]), [{ byteLength: 24 }, { byteOffset: 24, byteLength: 48 }], [A, { ...A, bufferView: 1, count: 4 }], { meshes: [{ primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 1 } }] }] }).some((w) => /accessors\[0\]/.test(w)));
  // Very many that read the same bytes are stopped, not read.
  const big = Buffer.alloc(3_000_000), t0 = performance.now(), many = Array.from({ length: 5000 }, (_, i) => ({ bufferView: 0, componentType: 5121, count: 2_990_000 - i, type: 'SCALAR' }));
  assert.ok(see(big, [{ byteLength: big.length }], many).length); assert.ok(performance.now() - t0 < 5000, `${performance.now() - t0} ms`);
  const views = Array.from({ length: 5000 }, () => ({ byteLength: big.length })), t1 = performance.now(); assert.ok(see(big, views, [A]).length); assert.ok(performance.now() - t1 < 8000, `${performance.now() - t1} ms`);
});

test('each value in a model is of the kind that its place asks for', () => {
  const KIND = /is of another kind than its place asks for/, see = (over) => whats(look(triangle(undefined, over), 'a.glb', {})), mat = (m) => ({ materials: [m] });
  assert.deepEqual(see({}), []);
  const A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, V = { buffer: 0, byteLength: 36 }, P = { attributes: { POSITION: 0 } };
  for (const over of [mat({ doubleSided: 7 }), mat({ alphaCutoff: true }), mat({ alphaCutoff: {} }), mat({ alphaCutoff: null }), mat({ pbrMetallicRoughness: 5 }), mat({ pbrMetallicRoughness: { metallicFactor: { a: 1 } } }), mat({ normalTexture: { index: 0.5 } }), mat({ extensions: { KHR_materials_specular: { specularTexture: { index: 0, mail: 1 } } } }), mat({ name: 5 }), { scene: -1 }, { accessors: [{ ...A, normalized: 1 }] }, { accessors: [{ ...A, byteOffset: -4 }] }, { accessors: [{ ...A, byteOffset: null }] }, { bufferViews: [{ ...V, byteOffset: -4 }] }, { bufferViews: [{ ...V, byteStride: 12.5 }] }, { meshes: [{ primitives: [{ ...P, mode: 'x' }] }] }, { meshes: [{ primitives: [{ attributes: [0] }] }] }, { extensionsUsed: [7] }]) assert.ok(see(over).some((w) => KIND.test(w)), `${JSON.stringify(over)}: ${see(over)}`);
});

test('each number that points somewhere stays inside what it points into, one too small and one too big', () => {
  // A model with every kind of them: points, an index list, a shape to go to, weights and joints, two bones, a clip, and a picture on each place.
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), floats = (...all) => { const b = Buffer.alloc(all.length * 4); all.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; }, one = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const pieces = [at, Buffer.concat([at]), Buffer.from([0, 1, 2, 0]), Buffer.alloc(12), floats(...Array(3).fill([1, 0, 0, 0]).flat()), floats(...one, ...one), floats(0, 1), floats(0, 0, 0, 1, 0, 0), Buffer.concat([PNG, Buffer.alloc((4 - PNG.length % 4) % 4)])], lengths = pieces.map((p, i) => (i === 2 ? 3 : i === 8 ? PNG.length : p.length));
  let from = 0; const bufferViews = pieces.map((p, i) => { const v = { buffer: 0, byteOffset: from, byteLength: lengths[i] }; from += p.length; return v; }), bin = Buffer.concat(pieces);
  const A = (bufferView, componentType, count, type) => ({ bufferView, byteOffset: 0, componentType, count, type }), tex = { index: 0, texCoord: 0 };
  const full = () => structuredClone({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }], nodes: [{ mesh: 0, skin: 0 }, { children: [2] }, {}],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 3, WEIGHTS_0: 4 }, indices: 2, material: 0, targets: [{ POSITION: 1 }] }] }],
    accessors: [A(0, 5126, 3, 'VEC3'), A(1, 5126, 3, 'VEC3'), A(2, 5121, 3, 'SCALAR'), A(3, 5121, 3, 'VEC4'), A(4, 5126, 3, 'VEC4'), A(5, 5126, 2, 'MAT4'), A(6, 5126, 2, 'SCALAR'), A(7, 5126, 2, 'VEC3')],
    bufferViews, buffers: [{ byteLength: bin.length }], skins: [{ joints: [1, 2], skeleton: 1, inverseBindMatrices: 5 }], animations: [{ channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }], samplers: [{ input: 6, output: 7 }] }],
    images: [{ bufferView: 8, mimeType: 'image/png' }], samplers: [{}], textures: [{ source: 0, sampler: 0 }], extensionsUsed: ['KHR_materials_specular'],
    materials: [{ normalTexture: tex, occlusionTexture: tex, emissiveTexture: tex, pbrMetallicRoughness: { baseColorTexture: tex, metallicRoughnessTexture: tex }, extensions: { KHR_materials_specular: { specularTexture: tex, specularColorTexture: tex } } }],
  });
  const see = (json) => look(buildGlb(json, bin), 'a.glb', {}).problems; assert.deepEqual(see(full()).map((p) => p.what), []);
  // Each of them, found by going through the whole model, so a new place can't be forgotten: these are the only whole numbers that don't point.
  const no = /^(?:componentType|texCoord)$/, size = /^(?:count|byteLength)$/, places = [], go = (v, way) => { for (const [k, x] of Object.entries(v)) { if (Number.isInteger(x) && !no.test(k)) places.push([...way, k]); else if (x && typeof x === 'object') go(x, [...way, k]); } }; go(full(), []);
  assert.ok(places.length > 60, places.length);
  for (const way of places) for (const wrong of [-1, -36, (x) => x + 1, 1000, 2 ** 31, 2 ** 53, 0.5]) {
    const json = full(), last = way.at(-1); let o = json; for (const k of way.slice(0, -1)) o = o[k]; const was = o[last], list = { bufferView: 'bufferViews', buffer: 'buffers' }[last];
    // One more than the last is too big for an index, and one byte or number more for a length. A view may reach up to the end of the binary part.
    const next = typeof wrong !== 'function' ? wrong : way[0] === 'bufferViews' && last !== 'buffer' ? bin.length - o[last === 'byteLength' ? 'byteOffset' : 'byteLength'] + 1 : size.test(last) || last === 'byteOffset' ? was + 1 : list ? json[list].length : 1000; if (next === was) continue;
    // The rule for places has to say it by itself, without the one for kinds of values.
    o[last] = next; assert.ok(see(json).some((p) => !/is of another kind than/.test(p.what)), `${way.join('.')}: ${was} to ${next}`);
  }
});

test('an accessor reads nothing before or behind its own view', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, two = (second, bin = Buffer.concat([at, at])) => whats(look(buildGlb(modelJson({ buffers: [{ byteLength: 72 }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 36 }], accessors: [A, { ...A, bufferView: 1, ...second }], meshes: [{ primitives: [0, 1].map((POSITION) => ({ attributes: { POSITION } })) }] }), bin), 'a.glb', {}));
  assert.deepEqual(two({}), []); const empty = Buffer.concat([at, Buffer.alloc(36)]);
  // A view lies in a buffer that is there.
  for (const over of [{ buffers: [] }, { bufferViews: [{ byteLength: 36 }] }, { bufferViews: [{ buffer: 1, byteLength: 36 }] }]) assert.ok(whats(look(triangle(undefined, over), 'a.glb', {})).some((w) => /bufferViews\[0\]\.buffer/.test(w)), JSON.stringify(over));
  for (const byteOffset of [-36, -12, -1, 1, 12, 36]) { const r = two({ byteOffset }, empty); assert.ok(r.some((w) => /accessors\[1\]/.test(w)), `${byteOffset}: ${r}`); }
});

test('what is only too much of a model is told apart from what nobody reads', () => {
  const see = (over) => look(triangle(undefined, over), 'a.glb', {}).problems.map((p) => Boolean(p.limit));
  assert.deepEqual(see({ nodes: [{ mesh: 0, name: 'a'.repeat(65) }] }), [true]);
  assert.deepEqual(see({ nodes: [{ mesh: 0, name: 'a b, c' }] }), [false]);
});

test('the binary part is exactly its one buffer, filled up to four bytes', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, WHOLE = 'its binary part is not exactly its one buffer', see = (binData, over = {}) => whats(look(buildGlb(modelJson({ accessors: [A], ...over }), at, { binData }), 'a.glb', {}));
  assert.deepEqual(see(at), []); for (const more of [1, 4, 8, 400]) assert.ok(see(Buffer.concat([at, Buffer.alloc(more)])).includes(WHOLE), `${more}`);
  // 37 bytes: three more fill it up, and they are 0.
  const list = (fill, long = 37) => see(Buffer.concat([at, Buffer.from([0]), Buffer.from(fill)]), { accessors: [A, { bufferView: 1, componentType: 5121, count: 1, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 1 }], buffers: [{ byteLength: long }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }] });
  assert.deepEqual(list([0, 0, 0]), []); for (const fill of [[], [0], [0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0], [0, 97, 0]]) assert.ok(list(fill).length, `${fill}`);
  assert.ok(see(at, { buffers: [{ byteLength: 36 }, { byteLength: 36 }] }).includes(WHOLE)); assert.ok(see(at, { buffers: [{ byteLength: 32 }] }).length);
});

test('a matrix of two or three columns is not taken', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]);
  for (const [type, componentType, long] of [['MAT2', 5121, 12], ['MAT2', 5121, 24], ['MAT3', 5121, 27], ['MAT3', 5123, 54], ['MAT2', 5126, 48]]) { const bin = Buffer.concat([at, Buffer.alloc(Math.ceil(long / 4) * 4)]); const r = whats(look(buildGlb(modelJson({ accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType, count: 3, type }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: long }], buffers: [{ byteLength: 36 + long }], meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 } }] }] }), bin), 'a.glb', {})); assert.ok(r.some((w) => /accessors\[1\]/.test(w)), `${type} ${long}: ${r}`); }
});

test('a view is no longer than its numbers need', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, LEFT = /bufferViews\[0\] holds bytes that nothing uses/;
  const see = (bin, view, more = {}) => whats(look(buildGlb(modelJson({ accessors: [{ ...A, ...more }], bufferViews: [{ buffer: 0, byteLength: bin.length, ...view }], buffers: [{ byteLength: bin.length }] }), bin), 'a.glb', {}));
  // Zeros too: three may fill it up, a fourth is too many, and in front of the first number as well.
  for (const [more, good] of [[0, true], [3, true], [4, false], [40, false], [4000, false]]) { const r = see(Buffer.concat([at, Buffer.alloc(more)]), {}); assert.equal(!r.some((w) => LEFT.test(w)), good, `${more}: ${r}`); }
  assert.ok(see(Buffer.concat([Buffer.alloc(12), at]), {}, { byteOffset: 12 }).some((w) => LEFT.test(w)));
  // With a step there are gaps of any size up to the end of the last one, and not one step more.
  const wide = (steps) => { const b = Buffer.alloc(steps * 40); for (let i = 0; i < 3; i++) at.copy(b, i * 40, i * 12, i * 12 + 12); return b; };
  assert.deepEqual(see(wide(3), { byteStride: 40 }), []); assert.ok(see(wide(4), { byteStride: 40 }).some((w) => LEFT.test(w)));
  const far = Buffer.alloc(3 * 256); assert.ok(see(far, { byteStride: 256 }).some((w) => /accessors\[0\]/.test(w)));
});

test('numbers are taken only in the usual kinds for their purpose', () => {
  const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, KIND = /^accessors\[1\] has a kind of numbers that we do not take for its purpose$/;
  // Two points of zeros for each purpose in turn, packed or with a step, next to a good triangle.
  const see = (use, type, componentType, normalized, byteStride) => {
    const size = SIZE[componentType] * WIDE[type], long = (byteStride ?? size) * 2, at = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), Buffer.alloc(Math.ceil(long / 4) * 4)]), prim = { attributes: { POSITION: 0 } }, clip = (path) => ({ animations: [{ channels: path ? [{ sampler: 0, target: { node: 0, path } }] : [], samplers: [{ input: path === 'times' ? 1 : 2, output: 1 }] }] });
    const over = { indices: () => { prim.indices = 1; }, 'a target': () => { prim.targets = [{ POSITION: 1 }]; }, 'a tangent of a target': () => { prim.targets = [{ TANGENT: 1 }]; }, bind: () => ({ skins: [{ joints: [0], inverseBindMatrices: 1 }] }), times: () => ({ animations: [{ channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }], samplers: [{ input: 1, output: 2 }] }] }), 'no channel': () => clip() }[use]?.() ?? (/^(?:translation|rotation|scale|weights)$/.test(use) ? clip(use) : (() => { if (!/target|indices/.test(use)) prim.attributes[use] = 1; return {}; })());
    const accessors = [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType, count: 2, type, ...(normalized && { normalized }) }]; if (over.animations) accessors.push({ componentType: 5126, count: 2, type: 'SCALAR' });
    return whats(look(buildGlb(modelJson({ meshes: [{ primitives: [prim] }], accessors, bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: long, ...(byteStride && { byteStride }) }], buffers: [{ byteLength: 36 + long }], ...over }), at), 'a.glb', {})).some((w) => KIND.test(w));
  };
  const good = { NORMAL: ['VEC3 5126', 'VEC3 5122 n 8', 'VEC3 5120 n 4'], TANGENT: ['VEC4 5126'], TEXCOORD_0: ['VEC2 5126', 'VEC2 5123 n', 'VEC2 5122 n'], COLOR_0: ['VEC3 5126', 'VEC4 5126', 'VEC4 5121 n', 'VEC4 5123 n'], JOINTS_0: ['VEC4 5121', 'VEC4 5123'], WEIGHTS_0: ['VEC4 5126', 'VEC4 5121 n', 'VEC4 5123 n'], indices: ['SCALAR 5121', 'SCALAR 5123', 'SCALAR 5125'], 'a target': ['VEC3 5126'], 'a tangent of a target': [], bind: ['MAT4 5126'], times: ['SCALAR 5126'], translation: ['VEC3 5126'], scale: ['VEC3 5126'], rotation: ['VEC4 5126'], weights: ['SCALAR 5126'], 'no channel': [] };
  let refused = 0;
  for (const [use, kinds] of Object.entries(good)) for (const type of Object.keys(WIDE)) for (const number of Object.keys(SIZE)) for (const n of [false, true]) {
    const found = kinds.find((k) => k.startsWith(`${type} ${number}`) && k.includes(' n') === n), step = Number(found?.match(/ n (\d)$/)?.[1]) || undefined; assert.equal(see(use, type, number * 1, n, step), !found, `${use}: ${type} ${number} ${n}`); refused += !found;
  }
  assert.ok(refused > 800, refused);
  // Points that would begin between two steps of four bytes, and a step where none belongs.
  for (const [use, type, number, n, step] of [['NORMAL', 'VEC3', 5120, true], ['NORMAL', 'VEC3', 5122, true], ['NORMAL', 'VEC3', 5122, true, 6], ['TANGENT', 'VEC4', 5126, false, 18], ['indices', 'SCALAR', 5123, false, 4], ['rotation', 'VEC4', 5126, false, 20], ['bind', 'MAT4', 5126, false, 68]]) assert.ok(see(use, type, number, n, step), `${use} ${step}`);
});

test('the lists of one mesh belong together', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, zeros = (type, count, componentType = 5126) => ({ componentType, count, type });
  const see = (prim, accessors, over = {}, bytes = []) => { const bin = Buffer.concat([at, Buffer.from(bytes)]); return whats(look(buildGlb(modelJson({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, ...prim }] }], accessors: [A, ...accessors], bufferViews: [{ buffer: 0, byteLength: 36 }, ...(bytes.length ? [{ buffer: 0, byteOffset: 36, byteLength: bytes.length }] : [])], buffers: [{ byteLength: bin.length }], ...over }), bin), 'a.glb', {})); };
  const list = (...corners) => see({ indices: 1 }, [{ bufferView: 1, componentType: 5121, count: corners.length, type: 'SCALAR' }], {}, corners);
  assert.deepEqual(list(0, 1, 2, 0), []); for (const far of [3, 64, 255]) assert.deepEqual(list(0, 1, far, 0), ['meshes[0] has a corner at a point that is not there']);
  const colour = (count) => see({ attributes: { POSITION: 0, COLOR_0: 1 } }, [zeros('VEC4', count)]); assert.deepEqual(colour(3), []); for (const other of [1, 2, 4, 3000]) assert.deepEqual(colour(other), ['meshes[0] has lists that are not equally long']);
  const target = (count) => see({ targets: [{ POSITION: 1 }] }, [zeros('VEC3', count)]); assert.deepEqual(target(3).filter((w) => /equally/.test(w)), []); assert.ok(target(4).includes('meshes[0] has lists that are not equally long'));
  // Three points of four joints each, in a skin of two.
  const bones = (most, skin = {}) => see({ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }, [{ bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' }, zeros('VEC4', 3)], { nodes: [{ mesh: 0, skin: 0 }, {}, {}], scenes: [{ nodes: [0, 1, 2] }], skins: [{ joints: [1, 2], ...skin }] }, [0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, most]);
  assert.deepEqual(bones(1), []); for (const far of [2, 255]) assert.deepEqual(bones(far), ['nodes[0] has a joint that its skin does not have']); assert.deepEqual(bones(1, { joints: [1] }), ['nodes[0] has a joint that its skin does not have']);
});

test('a stated step is a step, spare bytes count over the whole view, and the order of lists changes nothing', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), A = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, LEFT = /bufferViews\[1\] holds bytes that nothing uses/;
  const see = (prim, accessors, views, more) => { const bin = Buffer.concat([at, more]); return whats(look(buildGlb(modelJson({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, ...prim }] }], accessors: [A, ...accessors], bufferViews: [{ buffer: 0, byteLength: 36 }, ...views], buffers: [{ byteLength: bin.length }] }), bin), 'a.glb', {})); };
  // Normals of three bytes each, one behind the other: refused without a step, and with a step of 0 or 3 too.
  for (const byteStride of [undefined, 0, 3]) assert.ok(see({ attributes: { POSITION: 0, NORMAL: 1 } }, [{ bufferView: 1, componentType: 5120, normalized: true, count: 3, type: 'VEC3' }], [{ buffer: 0, byteOffset: 36, byteLength: 9, ...(byteStride !== undefined && { byteStride }) }], Buffer.alloc(12)).some((w) => /accessors\[1\]/.test(w)), `${byteStride}`);
  // Two zeros in front of three corners and two behind them are four.
  const corners = (front, behind) => see({ indices: 1 }, [{ bufferView: 1, byteOffset: front, componentType: 5123, count: 3, type: 'SCALAR' }], [{ buffer: 0, byteOffset: 36, byteLength: front + 6 + behind }], Buffer.alloc(Math.ceil((front + 6 + behind) / 4) * 4));
  assert.ok(!corners(2, 0).some((w) => LEFT.test(w))); assert.ok(corners(2, 2).some((w) => LEFT.test(w)));
  // Two views over the same numbers with a step, one of them to the end of the last step and one not.
  const rows = Buffer.alloc(48); for (let i = 0; i < 3; i++) at.copy(rows, i * 16, i * 12, i * 12 + 12);
  const two = (...ends) => whats(look(buildGlb(modelJson({ meshes: [{ primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 1 } }] }], accessors: [A, { ...A, bufferView: 1 }], bufferViews: ends.map((byteLength) => ({ buffer: 0, byteLength, byteStride: 16 })), buffers: [{ byteLength: 48 }] }), rows), 'a.glb', {}));
  assert.deepEqual(two(44, 48), []); assert.deepEqual(two(48, 44), []);
});

test('nothing in a model is empty, and a surface is between 0 and 1', () => {
  const see = (over) => whats(look(triangle(undefined, over), 'a.glb', {}));
  for (const k of ['animations', 'skins', 'images', 'textures', 'samplers', 'materials', 'extensionsUsed']) assert.ok(see({ [k]: [] }).includes(`${k} is empty`), k);
  for (const clip of [{}, { channels: [] }, { channels: [], samplers: [] }]) assert.ok(see({ animations: [clip] }).includes('animations[0].channels is empty'));
  for (const k of ['metallicFactor', 'roughnessFactor']) for (const [x, good] of [[0, true], [0.5, true], [1, true], [-1, false], [1.01, false], [1e300, false]]) assert.equal(!see({ materials: [{ pbrMetallicRoughness: { [k]: x } }] }).includes(`materials[0].${k} is not between 0 and 1`), good, `${k} ${x}`);
});

test('a model whose lists share their bytes does not keep the check busy', () => {
  const long = 1_000_000, many = 4000, bin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), Buffer.alloc(long)]), t0 = performance.now();
  const r = look(buildGlb(modelJson({ meshes: [{ primitives: Array.from({ length: many }, (_, i) => ({ attributes: { POSITION: 0 }, indices: i + 1 })) }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, ...Array.from({ length: many }, (_, i) => ({ bufferView: 1, byteOffset: i, componentType: 5121, count: long - many, type: 'SCALAR' }))], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: long }], buffers: [{ byteLength: bin.length }] }), bin), 'a.glb', {});
  assert.ok(whats(r).includes('its parts read the same bytes far too often')); assert.ok(performance.now() - t0 < 3000, `${performance.now() - t0} ms`);
});

test('a picture that many images name is given out once', () => {
  const at = positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), file = (...images) => buildGlb(modelJson({ accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: PNG.length }, { buffer: 0, byteOffset: 36, byteLength: PNG.length }], buffers: [{ byteLength: 36 + PNG.length }], images: images.map((bufferView) => ({ bufferView, mimeType: 'image/png' })) }), Buffer.concat([at, PNG]));
  const all = picturesIn(file(1, 1, 2, 1)); assert.deepEqual(all.map((p) => p.index), [0]); assert.ok(all[0].bytes.equals(PNG)); assert.deepEqual(picturesIn(file()), []);
});

test('a skin without joints is refused in words of ours', () => {
  const bin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), Buffer.from([0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0])]), file = buildGlb(modelJson({ meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }] }], nodes: [{ mesh: 0, skin: 0 }], scenes: [{ nodes: [0] }], skins: [{}], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' }, { componentType: 5126, count: 3, type: 'VEC4' }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 12 }], buffers: [{ byteLength: 48 }] }), bin);
  assert.ok(whats(look(file, 'a.glb', {})).includes('nodes[0] has a joint that its skin does not have'));
});

test('the description is the first part of a model', () => {
  const good = triangle(), head = good.subarray(0, 12), end = 20 + good.readUInt32LE(12), first = good.subarray(12, end), rest = good.subarray(end);
  assert.deepEqual(whats(look(good, 'a.glb', {})), []); assert.ok(whats(look(Buffer.concat([head, rest, first]), 'a.glb', {})).includes('its description is not its first part'));
});

test('a stated step of 0 is refused', () => {
  assert.ok(whats(look(triangle(undefined, { bufferViews: [{ buffer: 0, byteLength: 36, byteStride: 0 }] }), 'a.glb', {})).includes('accessors[0] has impossible sizes'));
});

test('the smallest step counts for small numbers too', () => {
  // A list of corners with two bytes each and a step of two: wrong for another reason as well, so the sentence itself is looked for.
  const bin = Buffer.concat([positions([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), Buffer.from([0, 0, 1, 0, 2, 0, 0, 0])]), see = (more) => whats(look(buildGlb(modelJson({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6, ...more }], buffers: [{ byteLength: 44 }] }), bin), 'a.glb', {}));
  assert.ok(see({ byteStride: 2 }).includes('accessors[1] has impossible sizes')); assert.ok(!see({}).includes('accessors[1] has impossible sizes'));
});

test('lists that read the same bytes again and again are stopped at the first limit', () => {
  const size = 100_000, bin = Buffer.alloc(size), often = (many) => whats(look(buildGlb(modelJson({ accessors: Array.from({ length: many }, (_, i) => ({ bufferView: 0, componentType: 5126, count: size / 4 - i, type: 'SCALAR' })), bufferViews: [{ buffer: 0, byteLength: size }], buffers: [{ byteLength: size }] }), bin), 'a.glb', {})).includes('its parts read the same bytes far too often');
  assert.equal(often(27), true); assert.equal(often(26), false);
});

test('a word in the wrong place is not repeated, even one that the check knows', () => {
  const see = (over) => whats(look(triangle(undefined, over), 'a.glb', {})).join('\n');
  const word = see({ nodes: [{ mesh: 'name' }] }); assert.match(word, /nodes\[0\]\.mesh is no whole number/); assert.doesNotMatch(word, /points at/);
  for (const [primitive, place] of [[{ attributes: { POSITION: 0, 'name.name': 99 } }, 'attributes'], [{ attributes: { POSITION: 0 }, targets: [{ 'name.name': 99 }] }, 'targets[0]']]) { const all = see({ meshes: [{ primitives: [primitive] }] }); assert.ok(all.includes(`${place}.unknown points at 99`), all); assert.ok(!all.includes('name.name'), all); }
});

test('what points nowhere is named, and not followed', () => {
  for (const over of [{ meshes: [{ primitives: [{ attributes: { POSITION: 99 } }] }] }, { nodes: [{ mesh: 0, skin: 5 }] }, { meshes: [{ primitives: [{ attributes: { POSITION: 0 }, targets: [{ POSITION: 50 }] }] }] }]) {
    const all = whats(look(triangle(undefined, over), 'a.glb', {})); assert.ok(all.some((w) => /points at \d+, which is not in the file/.test(w)), String(all)); assert.ok(!all.includes('it could not be read'), String(all));
  }
});
