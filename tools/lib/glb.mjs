// Reads a .glb without trusting it: only glTF 2 inside one file, and only the parts we name.
// Place, triangle walk and size in metres follow cli/lib/glb.mjs in orc-blood (MIT OR Apache-2.0).

import { existsSync } from 'node:fs';
import { twice } from './json.mjs';
import { say } from './say.mjs';

const JSON_TYPE = 0x4e4f534a;
const BIN_TYPE = 0x004e4942;
const MAX_BYTES = 4_000_000;
const MAX_TRIANGLES = 200_000;
const MAX_JSON = 1_000_000;
const MAX_DEPTH = 32;
const MAX_WORD = 64;
const MAX_CLIPS = 64;
const MAX_PROBLEMS = 50;
const CLIP = /^[A-Za-z0-9 _.|-]{1,64}$/;
// The name of a part is a few plain signs, and so is that of the program which wrote the file. Nobody has to read them, so nobody can write to us in them.
const NAME = /^[A-Za-z0-9 _.|-]*$/;
const TOOL = /^[A-Za-z0-9 _.|/-]*$/;
const AGAIN = say(300);
const MAX_NODES = 10_000;
const MAX_ITEMS = 10_000;
const MAX_IMAGES = 64;
const MAX_POINTS = 1_000_000;
const MAX_PRIMITIVES = 20_000;
const MAX_METRES = 50;
const FOOT_SLACK = 0.01;
const ALLOWED_EXTENSIONS = new Set([
  'KHR_materials_specular',
  'KHR_texture_transform',
  'KHR_mesh_quantization',
]);
const KINDS = {
  5120: [1, 'getInt8', 127],
  5121: [1, 'getUint8', 255],
  5122: [2, 'getInt16', 32767],
  5123: [2, 'getUint16', 65535],
  5125: [4, 'getUint32', 1],
  5126: [4, 'getFloat32', 1],
};
// No smaller matrices: nothing in a model uses them, and their columns have gaps when their numbers are small.
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ATTR = /^(POSITION|NORMAL|TANGENT|TEXCOORD_\d+|COLOR_\d+|JOINTS_\d+|WEIGHTS_\d+)$/;
const KEYS = {
  root: ['asset', 'scene', 'scenes', 'nodes', 'meshes', 'accessors', 'bufferViews', 'buffers', 'materials', 'textures', 'images', 'samplers', 'animations', 'skins', 'extensionsUsed', 'extensionsRequired', 'extensions'],
  asset: ['generator', 'version', 'minVersion', 'extensions'],
  scene: ['nodes', 'name', 'extensions'],
  node: ['camera', 'children', 'skin', 'matrix', 'mesh', 'rotation', 'scale', 'translation', 'weights', 'name', 'extensions'],
  mesh: ['primitives', 'weights', 'name', 'extensions'],
  primitive: ['attributes', 'indices', 'material', 'mode', 'targets', 'extensions'],
  material: ['name', 'pbrMetallicRoughness', 'normalTexture', 'occlusionTexture', 'emissiveTexture', 'emissiveFactor', 'alphaMode', 'alphaCutoff', 'doubleSided', 'extensions'],
  pbr: ['baseColorFactor', 'baseColorTexture', 'metallicFactor', 'roughnessFactor', 'metallicRoughnessTexture', 'extensions'],
  textureInfo: ['index', 'texCoord', 'extensions'],
  normalTextureInfo: ['index', 'texCoord', 'scale', 'extensions'],
  occlusionTextureInfo: ['index', 'texCoord', 'strength', 'extensions'],
  texture: ['sampler', 'source', 'name', 'extensions'],
  sampler: ['magFilter', 'minFilter', 'wrapS', 'wrapT', 'name', 'extensions'],
  image: ['uri', 'mimeType', 'bufferView', 'name', 'extensions'],
  accessor: ['bufferView', 'byteOffset', 'componentType', 'normalized', 'count', 'type', 'max', 'min', 'sparse', 'name', 'extensions'],
  sparse: ['count', 'indices', 'values', 'extensions'],
  sparseIndices: ['bufferView', 'byteOffset', 'componentType', 'extensions'],
  sparseValues: ['bufferView', 'byteOffset', 'extensions'],
  bufferView: ['buffer', 'byteOffset', 'byteLength', 'byteStride', 'target', 'name', 'extensions'],
  buffer: ['uri', 'byteLength', 'name', 'extensions'],
  animation: ['channels', 'samplers', 'name', 'extensions'],
  channel: ['sampler', 'target', 'extensions'],
  channelTarget: ['node', 'path', 'extensions'],
  animSampler: ['input', 'interpolation', 'output', 'extensions'],
  skin: ['inverseBindMatrices', 'skeleton', 'joints', 'name', 'extensions'],
  specular: ['specularFactor', 'specularColorFactor', 'specularTexture', 'specularColorTexture', 'extensions'],
  texTransform: ['offset', 'rotation', 'scale', 'texCoord', 'extensions'],
};

const pictureUrl = new URL('./picture.mjs', import.meta.url);
const pictureMod = existsSync(pictureUrl) ? await import(pictureUrl) : null;

function problem(what, fix) {
  return { what, fix };
}

/** What is wrong with a model of which every part was read: it has too many triangles, say. */
function tooMuch(what, fix) {
  return { what, fix, limit: true };
}

// A field or an extension that we don't know is a stranger's word, so nobody repeats it.
const KNOWN = new Set([...Object.values(KEYS).flat(), ...ALLOWED_EXTENSIONS, 'extras', 'copyright', 'cameras', 'camera',
  ...['draco_mesh_compression', 'lights_punctual', 'materials_clearcoat', 'materials_emissive_strength', 'materials_ior', 'materials_sheen', 'materials_transmission', 'materials_unlit', 'materials_variants', 'materials_volume', 'texture_basisu'].map((x) => `KHR_${x}`), 'EXT_meshopt_compression', 'EXT_texture_webp', 'EXT_mesh_gpu_instancing']);
const field = (k) => (KNOWN.has(k) || ATTR.test(k) ? k : 'unknown');
// Where the format has words, and which. Anywhere else they don't belong.
const WORDS = { name: NAME, generator: TOOL, version: /^2\.0$/, minVersion: /^2\.0$/, mimeType: /^image\/(?:png|jpeg)$/, type: /^(?:SCALAR|VEC[234]|MAT4)$/, alphaMode: /^(?:OPAQUE|MASK|BLEND)$/, interpolation: /^(?:LINEAR|STEP|CUBICSPLINE)$/, path: /^(?:translation|rotation|scale|weights)$/ };

function round(x) {
  return Number(x.toPrecision(4));
}

function times(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function placeOf({ matrix, translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1] }) {
  return matrix ?? [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

function identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function own(list, index) {
  return (typeof index === 'number' || typeof index === 'string') && Object.hasOwn(list ?? {}, index) ? list[index] : undefined;
}

function isPlain(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function listOfPlain(json, key) {
  return json[key] === undefined || (Array.isArray(json[key]) && json[key].every(isPlain));
}

function parseGlb(bytes) {
  const b = Buffer.from(bytes);
  const problems = [];
  if (b.length < 12) return { problems: [problem(say(301), say(302))] };
  if (b.toString('latin1', 0, 4) !== 'glTF') return { problems: [problem(say(303), say(302))] };
  const version = b.readUInt32LE(4);
  if (version !== 2) return { problems: [problem(say(304, version), say(305))] };
  const length = b.readUInt32LE(8);
  if (length > b.length) problems.push(problem(say(306, length, b.length), say(307)));
  if (b.length > length) problems.push(problem(say(308, b.length - length), AGAIN));
  const limit = Math.min(length, b.length);
  let jsonChunk = null;
  let binChunk = null;
  let bins = 0;
  let at = 12;
  let chunkCount = 0;
  while (at + 8 <= limit) {
    chunkCount += 1;
    if (chunkCount > 16) {
      problems.push(problem(say(309), say(310)));
      return { problems };
    }
    const long = b.readUInt32LE(at);
    const kind = b.readUInt32LE(at + 4);
    if (!within(at + 8, long, limit)) {
      problems.push(problem(say(311, long), say(307)));
      return { problems };
    }
    const body = b.subarray(at + 8, at + 8 + long);
    if (kind === JSON_TYPE) {
      if (jsonChunk) problems.push(problem(say(312), say(313)));
      else jsonChunk = body;
      if (chunkCount > 1) problems.push(problem(say(314), say(315)));
    } else if (kind === BIN_TYPE) {
      bins += 1;
      if (bins > 1) problems.push(problem(say(316), say(317)));
      else binChunk = body;
    } else {
      problems.push(problem(say(318), AGAIN));
    }
    at += 8 + long;
  }
  if (at < limit) problems.push(problem(say(319, limit - at), say(320)));
  if (!jsonChunk) {
    problems.push(problem(say(321), say(302)));
    return { problems };
  }
  if (jsonChunk.length > MAX_JSON) {
    problems.push(problem(say(322, (jsonChunk.length / 1e6).toFixed(1)), say(323)));
    return { problems };
  }
  let json;
  const text = jsonChunk.toString('utf8');
  if (jsonChunk.length % 4 || !text.startsWith('{') || !/\} {0,3}$/.test(text.slice(-4))) problems.push(problem(say(448), say(315)));
  try {
    json = JSON.parse(text);
  } catch {
    problems.push(problem(say(324), say(315)));
    return { problems };
  }
  if (!isPlain(json)) {
    problems.push(problem(say(325), say(315)));
    return { problems };
  }
  return { json, text, bin: binChunk ?? Buffer.alloc(0), jsonChunk, binChunk, problems };
}

function walkStrings(value, path, depth, ctx) {
  if (ctx.tooDeep || ctx.longField) return;
  if (depth > MAX_DEPTH) {
    ctx.tooDeep = true;
    return;
  }
  if (typeof value === 'string') {
    ctx.strings.push([path, value]);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) walkStrings(value[i], `${path}[${i}]`, depth + 1, ctx);
    return;
  }
  // Every message names the way to a word, so a field's name is held to the limit of a word before it becomes part of one.
  for (const k of Object.keys(value)) {
    if (k.length > MAX_WORD) {
      ctx.longField = true;
      return;
    }
    if (field(k) === 'unknown') ctx.unknown.push(path || say(326));
  }
  if (Object.hasOwn(value, 'name') && typeof value.name !== 'string') ctx.badNames.push(path || say(326));
  if (Object.hasOwn(value, 'copyright')) ctx.copyright = true;
  if (Object.hasOwn(value, 'extras')) ctx.extras.push(path || say(326));
  if (Object.hasOwn(value, 'uri')) ctx.uris.push(path ? `${path}.uri` : 'uri');
  if (Object.hasOwn(value, 'extensions') && isPlain(value.extensions)) {
    for (const name of Object.keys(value.extensions)) ctx.extensionUses.push([path ? `${path}.extensions` : 'extensions', name]);
  }
  for (const [k, v] of Object.entries(value)) walkStrings(v, path ? `${path}.${field(k)}` : field(k), depth + 1, ctx);
}

function unknownKeys(obj, allowed, where, problems) {
  if (!isPlain(obj)) return;
  for (const k of Object.keys(obj)) {
    if (k === 'extras' || k === 'copyright') continue;
    if (field(k) !== 'unknown' && !allowed.includes(k)) problems.push(problem(say(327, where, k), say(328)));
  }
}

function refuseExtension(where, name, problems) {
  if (!ALLOWED_EXTENSIONS.has(name)) problems.push(problem(say(330, where, field(name) === 'unknown' ? say(329) : name), say(331)));
}

function checkCounts(json, problems) {
  const limits = [
    ['nodes', MAX_NODES],
    ['images', MAX_IMAGES],
    ['meshes', MAX_ITEMS],
    ['accessors', MAX_ITEMS],
    ['bufferViews', MAX_ITEMS],
    ['materials', MAX_ITEMS],
    ['textures', MAX_ITEMS],
    ['samplers', MAX_ITEMS],
    ['animations', MAX_ITEMS],
    ['skins', MAX_ITEMS],
    ['scenes', MAX_ITEMS],
  ];
  let over = false;
  for (const [key, max] of limits) {
    if (Array.isArray(json[key]) && json[key].length > max) {
      problems.push(problem(say(332, json[key].length, key, max), say(333)));
      over = true;
    }
  }
  return over;
}

function checkSchema(json, problems) {
  unknownKeys(json, KEYS.root, say(326), problems);
  if (json.asset === undefined) problems.push(problem(say(334), say(305)));
  else {
    unknownKeys(json.asset, KEYS.asset, 'asset', problems);
    if (json.asset.version !== '2.0') problems.push(problem(say(335), say(305)));
  }
  if (json.cameras !== undefined) problems.push(problem(say(336), say(337)));
  for (const key of ['accessors', 'animations', 'buffers', 'bufferViews', 'images', 'materials', 'meshes', 'nodes', 'scenes', 'skins', 'textures', 'samplers']) {
    if (!listOfPlain(json, key)) problems.push(problem(say(338, key), say(339)));
  }
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    if (json[key] === undefined) continue;
    if (!Array.isArray(json[key])) problems.push(problem(say(340, key), say(339)));
    else for (const name of json[key]) refuseExtension(key, name, problems);
  }
  if ((json.buffers?.length ?? 0) > 1) problems.push(problem(say(341, json.buffers.length), say(342)));

  for (const [i, scene] of (json.scenes ?? []).entries()) unknownKeys(scene, KEYS.scene, `scenes[${i}]`, problems);
  for (const [i, node] of (json.nodes ?? []).entries()) {
    unknownKeys(node, KEYS.node, `nodes[${i}]`, problems);
    if (Object.hasOwn(node, 'camera')) problems.push(problem(say(343, i), say(337)));
  }
  for (const [i, mesh] of (json.meshes ?? []).entries()) {
    unknownKeys(mesh, KEYS.mesh, `meshes[${i}]`, problems);
    if (!Array.isArray(mesh.primitives)) {
      problems.push(problem(say(344, i), say(345)));
      continue;
    }
    for (const [j, prim] of mesh.primitives.entries()) {
      unknownKeys(prim, KEYS.primitive, `meshes[${i}].primitives[${j}]`, problems);
      if (!isPlain(prim.attributes)) {
        problems.push(problem(say(346, i, j), say(347)));
        continue;
      }
      for (const name of Object.keys(prim.attributes)) {
        if (!ATTR.test(name)) problems.push(problem(say(350, i, j, field(name) === 'unknown' ? say(348) : say(349, name)), say(351)));
      }
      if (Array.isArray(prim.targets)) {
        for (const [t, target] of prim.targets.entries()) {
          if (!isPlain(target)) continue;
          for (const name of Object.keys(target)) {
            if (!ATTR.test(name)) problems.push(problem(say(352, i, j, t, field(name) === 'unknown' ? say(348) : say(349, name)), say(353)));
          }
        }
      }
    }
  }
  for (const [i, material] of (json.materials ?? []).entries()) {
    unknownKeys(material, KEYS.material, `materials[${i}]`, problems);
    if (material.pbrMetallicRoughness) {
      unknownKeys(material.pbrMetallicRoughness, KEYS.pbr, `materials[${i}].pbrMetallicRoughness`, problems);
      for (const field of ['baseColorTexture', 'metallicRoughnessTexture']) {
        if (material.pbrMetallicRoughness[field]) unknownKeys(material.pbrMetallicRoughness[field], KEYS.textureInfo, `materials[${i}].pbrMetallicRoughness.${field}`, problems);
      }
    }
    if (material.normalTexture) unknownKeys(material.normalTexture, KEYS.normalTextureInfo, `materials[${i}].normalTexture`, problems);
    if (material.occlusionTexture) unknownKeys(material.occlusionTexture, KEYS.occlusionTextureInfo, `materials[${i}].occlusionTexture`, problems);
    if (material.emissiveTexture) unknownKeys(material.emissiveTexture, KEYS.textureInfo, `materials[${i}].emissiveTexture`, problems);
    if (isPlain(material.extensions)) {
      unknownKeys(material.extensions, ['KHR_materials_specular'], `materials[${i}].extensions`, problems);
      if (material.extensions.KHR_materials_specular) unknownKeys(material.extensions.KHR_materials_specular, KEYS.specular, `materials[${i}].extensions.KHR_materials_specular`, problems);
    }
  }
  for (const [i, texture] of (json.textures ?? []).entries()) unknownKeys(texture, KEYS.texture, `textures[${i}]`, problems);
  for (const [i, sampler] of (json.samplers ?? []).entries()) unknownKeys(sampler, KEYS.sampler, `samplers[${i}]`, problems);
  for (const [i, image] of (json.images ?? []).entries()) unknownKeys(image, KEYS.image, `images[${i}]`, problems);
  for (const [i, accessor] of (json.accessors ?? []).entries()) {
    unknownKeys(accessor, KEYS.accessor, `accessors[${i}]`, problems);
    if (accessor.sparse) {
      unknownKeys(accessor.sparse, KEYS.sparse, `accessors[${i}].sparse`, problems);
      if (accessor.sparse.indices) unknownKeys(accessor.sparse.indices, KEYS.sparseIndices, `accessors[${i}].sparse.indices`, problems);
      if (accessor.sparse.values) unknownKeys(accessor.sparse.values, KEYS.sparseValues, `accessors[${i}].sparse.values`, problems);
    }
  }
  for (const [i, view] of (json.bufferViews ?? []).entries()) unknownKeys(view, KEYS.bufferView, `bufferViews[${i}]`, problems);
  for (const [i, buffer] of (json.buffers ?? []).entries()) unknownKeys(buffer, KEYS.buffer, `buffers[${i}]`, problems);
  for (const [i, animation] of (json.animations ?? []).entries()) {
    unknownKeys(animation, KEYS.animation, `animations[${i}]`, problems);
    for (const [j, channel] of (animation.channels ?? []).entries()) {
      unknownKeys(channel, KEYS.channel, `animations[${i}].channels[${j}]`, problems);
      if (channel.target) unknownKeys(channel.target, KEYS.channelTarget, `animations[${i}].channels[${j}].target`, problems);
    }
    for (const [j, sampler] of (animation.samplers ?? []).entries()) unknownKeys(sampler, KEYS.animSampler, `animations[${i}].samplers[${j}]`, problems);
  }
  for (const [i, skin] of (json.skins ?? []).entries()) unknownKeys(skin, KEYS.skin, `skins[${i}]`, problems);

  function textureExtensions(info, where) {
    if (!isPlain(info?.extensions)) return;
    unknownKeys(info.extensions, ['KHR_texture_transform'], `${where}.extensions`, problems);
    if (info.extensions.KHR_texture_transform) unknownKeys(info.extensions.KHR_texture_transform, KEYS.texTransform, `${where}.extensions.KHR_texture_transform`, problems);
  }
  for (const [i, material] of (json.materials ?? []).entries()) {
    const pbr = material.pbrMetallicRoughness ?? {};
    textureExtensions(pbr.baseColorTexture, `materials[${i}].pbrMetallicRoughness.baseColorTexture`);
    textureExtensions(pbr.metallicRoughnessTexture, `materials[${i}].pbrMetallicRoughness.metallicRoughnessTexture`);
    textureExtensions(material.normalTexture, `materials[${i}].normalTexture`);
    textureExtensions(material.occlusionTexture, `materials[${i}].occlusionTexture`);
    textureExtensions(material.emissiveTexture, `materials[${i}].emissiveTexture`);
    const spec = material.extensions?.KHR_materials_specular;
    if (spec) {
      textureExtensions(spec.specularTexture, `materials[${i}].extensions.KHR_materials_specular.specularTexture`);
      textureExtensions(spec.specularColorTexture, `materials[${i}].extensions.KHR_materials_specular.specularColorTexture`);
    }
  }
}

// What stands at each place of a model: a number, an index (a whole number from 0 on), yes or no, a word, a list of so many numbers, `[x]` for a
// list of x, or fields with a kind each. MANY is a list as long as something else in the file, and ATTRS names points by what they are for.
const MANY = 'many', ATTRS = 'attrs', N = 'number', I = 'index', B = 'yes or no', W = 'word', NONE = {};
const MOVED = { KHR_texture_transform: { offset: 2, rotation: N, scale: 2, texCoord: I, extensions: NONE } };
const TEXTURE = { index: I, texCoord: I, extensions: MOVED };
const SHAPE = {
  asset: { generator: W, version: W, minVersion: W, extensions: NONE },
  scene: I,
  scenes: [{ nodes: [I], name: W, extensions: NONE }],
  nodes: [{ children: [I], skin: I, matrix: 16, mesh: I, rotation: 4, scale: 3, translation: 3, weights: MANY, name: W, extensions: NONE }],
  meshes: [{ primitives: [{ attributes: ATTRS, indices: I, material: I, mode: I, targets: [ATTRS], extensions: NONE }], weights: MANY, name: W, extensions: NONE }],
  accessors: [{ bufferView: I, byteOffset: I, componentType: I, normalized: B, count: I, type: W, max: MANY, min: MANY, name: W, extensions: NONE }],
  bufferViews: [{ buffer: I, byteOffset: I, byteLength: I, byteStride: I, target: I, name: W, extensions: NONE }],
  buffers: [{ uri: W, byteLength: I, name: W, extensions: NONE }],
  materials: [{
    name: W, emissiveFactor: 3, alphaMode: W, alphaCutoff: N, doubleSided: B, emissiveTexture: TEXTURE,
    normalTexture: { ...TEXTURE, scale: N }, occlusionTexture: { ...TEXTURE, strength: N },
    pbrMetallicRoughness: { baseColorFactor: 4, baseColorTexture: TEXTURE, metallicFactor: N, roughnessFactor: N, metallicRoughnessTexture: TEXTURE, extensions: NONE },
    extensions: { KHR_materials_specular: { specularFactor: N, specularColorFactor: 3, specularTexture: TEXTURE, specularColorTexture: TEXTURE, extensions: NONE } },
  }],
  textures: [{ sampler: I, source: I, name: W, extensions: NONE }],
  images: [{ uri: W, mimeType: W, bufferView: I, name: W, extensions: NONE }],
  samplers: [{ magFilter: I, minFilter: I, wrapS: I, wrapT: I, name: W, extensions: NONE }],
  animations: [{ channels: [{ sampler: I, target: { node: I, path: W, extensions: NONE }, extensions: NONE }], samplers: [{ input: I, interpolation: W, output: I, extensions: NONE }], name: W, extensions: NONE }],
  skins: [{ inverseBindMatrices: I, skeleton: I, joints: [I], name: W, extensions: NONE }],
  extensionsUsed: [W],
  extensionsRequired: [W],
  extensions: NONE,
};
const IS = { [N]: Number.isFinite, [I]: (x) => Number.isSafeInteger(x) && x >= 0, [B]: (x) => typeof x === 'boolean', [W]: (x) => typeof x === 'string', [MANY]: Array.isArray };

/** Each value is of the kind that its place asks for, and each list of numbers holds as many as it needs. */
function checkValues(json, problems) {
  const wrong = (where, count) => { if (problems.length < MAX_PROBLEMS) problems.push(problem(count ? say(445, where) : say(449, where), say(307))); };
  const exact = (list, long) => list === undefined || (Array.isArray(list) && list.length === long && list.every(Number.isFinite));
  const walk = (value, kind, where) => {
    if (typeof kind === 'number') { if (!exact(value, kind)) wrong(where, true); }
    else if (Array.isArray(kind)) { if (!Array.isArray(value)) wrong(where); else value.forEach((x, i) => walk(x, kind[0], `${where}[${i}]`)); }
    else if (kind === ATTRS) { if (!isPlain(value)) wrong(where); else for (const [k, v] of Object.entries(value)) if (!IS[I](v)) wrong(`${where}.${field(k)}`); }
    else if (typeof kind === 'string') { if (!IS[kind](value)) wrong(where, Array.isArray(value)); }
    else if (!isPlain(value)) wrong(where, Array.isArray(value));
    // `extras` and the like have a sentence of their own.
    else for (const [k, v] of Object.entries(value)) { const name = where ? `${where}.${field(k)}` : field(k); if (Object.hasOwn(kind, k)) walk(v, kind[k], name); else if (!['extras', 'copyright'].includes(k)) wrong(name); }
  };
  walk(json, SHAPE, '');
  for (const [i, a] of (json.accessors ?? []).entries()) for (const k of ['min', 'max']) if (!exact(a[k], own(WIDTH, a.type))) wrong(`accessors[${i}].${k}`, true);
  const shapes = (mesh) => mesh?.primitives?.[0]?.targets?.length ?? 0;
  for (const [i, mesh] of (json.meshes ?? []).entries()) {
    if (!exact(mesh.weights, shapes(mesh))) wrong(`meshes[${i}].weights`, true);
    if ((mesh.primitives ?? []).some((p) => (p?.targets?.length ?? 0) !== shapes(mesh))) wrong(`meshes[${i}].primitives`, true);
  }
  for (const [i, node] of (json.nodes ?? []).entries()) if (!exact(node.weights, shapes(pick(json.meshes, node.mesh)))) wrong(`nodes[${i}].weights`, true);
  for (const [i, m] of (json.materials ?? []).entries()) for (const k of ['metallicFactor', 'roughnessFactor']) { const x = m.pbrMetallicRoughness?.[k]; if (x !== undefined && !(x >= 0 && x <= 1)) problems.push(problem(say(453, i, k), say(307))); }
  // What is there has something in it: a list of the file, and the two of a clip.
  const empty = (list, where) => { if (Array.isArray(list) && !list.length) problems.push(problem(say(454, where), say(369))); };
  for (const [k, list] of Object.entries(json)) if (Object.hasOwn(SHAPE, k)) empty(list, k);
  for (const [i, clip] of (json.animations ?? []).entries()) for (const k of ['channels', 'samplers']) if (!clip[k]?.length) empty([], `animations[${i}].${k}`);
  for (const [i, skin] of (json.skins ?? []).entries()) if (new Set(skin.joints ?? []).size !== (skin.joints ?? []).length) wrong(`skins[${i}].joints`, true);
}

/** An index that leads nowhere. Anything but a number is a stranger's word, so nobody repeats it. */
const pointsAt = (index) => (typeof index === 'number' ? say(354, index) : say(355));

function outside(where, what, fix = say(307)) {
  return problem(say(356, where, what), fix);
}

// What numbers are for, and the only kinds of them that we take for it: how many at a time, which type, and `n` if they stand for 0 to 1 or -1 to 1.
// That is what real models use. The format knows more, with gaps and corners of their own, and those are refused.
const BYTE = 5120, UBYTE = 5121, SHORT = 5122, USHORT = 5123, UINT = 5125, FLOAT = 5126;
const USES = {
  POSITION: [`VEC3 ${FLOAT}`, `VEC3 ${SHORT} n`],
  NORMAL: [`VEC3 ${FLOAT}`, `VEC3 ${SHORT} n`, `VEC3 ${BYTE} n`],
  TANGENT: [`VEC4 ${FLOAT}`],
  TEXCOORD: [`VEC2 ${FLOAT}`, `VEC2 ${USHORT} n`, `VEC2 ${SHORT} n`],
  COLOR: [`VEC3 ${FLOAT}`, `VEC4 ${FLOAT}`, `VEC4 ${UBYTE} n`, `VEC4 ${USHORT} n`],
  JOINTS: [`VEC4 ${UBYTE}`, `VEC4 ${USHORT}`],
  WEIGHTS: [`VEC4 ${FLOAT}`, `VEC4 ${UBYTE} n`, `VEC4 ${USHORT} n`],
  indices: [`SCALAR ${UBYTE}`, `SCALAR ${USHORT}`, `SCALAR ${UINT}`],
  'a target': [`VEC3 ${FLOAT}`],
  bind: [`MAT4 ${FLOAT}`],
  times: [`SCALAR ${FLOAT}`],
  translation: [`VEC3 ${FLOAT}`],
  scale: [`VEC3 ${FLOAT}`],
  rotation: [`VEC4 ${FLOAT}`],
  weights: [`SCALAR ${FLOAT}`],
};

/** Each accessor is of a kind that we take for each purpose it has. Only points may have a step between them, and it is a multiple of four. */
function checkUses(json, problems) {
  const wrong = new Set();
  const use = (index, what, points = false) => {
    const a = pick(json.accessors, index);
    if (!a) return;
    const step = pick(json.bufferViews, a.bufferView)?.byteStride, size = own(KINDS, a.componentType)?.[0] * own(WIDTH, a.type);
    const fits = own(USES, what)?.includes(`${a.type} ${a.componentType}${a.normalized ? ' n' : ''}`) && (points ? (step ?? size) % 4 === 0 : step === undefined);
    if (!fits) wrong.add(index);
  };
  for (const prim of (json.meshes ?? []).flatMap((m) => m.primitives ?? [])) {
    for (const [name, index] of Object.entries(prim.attributes ?? {})) use(index, name.replace(/_\d+$/, ''), true);
    if (prim.indices !== undefined) use(prim.indices, 'indices');
    for (const target of prim.targets ?? []) for (const [name, index] of Object.entries(target)) use(index, /^(?:POSITION|NORMAL)$/.test(name) ? 'a target' : 'nothing', true);
  }
  for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) use(skin.inverseBindMatrices, 'bind');
  for (const clip of json.animations ?? []) for (const [i, sampler] of (clip.samplers ?? []).entries()) {
    use(sampler.input, 'times');
    const moves = (clip.channels ?? []).filter((c) => c.sampler === i);
    if (!moves.length) use(sampler.output, 'nothing');
    for (const c of moves) use(sampler.output, c.target?.path);
  }
  for (const index of [...wrong].slice(0, MAX_PROBLEMS)) problems.push(problem(say(451, index), say(452)));
}

/**
 * The one rule for every number in a model that points somewhere: `long` things from `from` on lie inside something of `size`. All three are
 * whole numbers and none is below 0. Nothing in this file is read at a place that hasn't passed here.
 */
function within(from, long, size) {
  return [from, long, size].every((x) => Number.isSafeInteger(x) && x >= 0) && long <= size - from;
}

const inRange = (index, list) => within(index, 1, list.length);
/** What an index points to, or nothing. */
const pick = (list, index) => (inRange(index, list ?? []) ? list[index] : undefined);

/** Where the bytes of a view begin and end, or nothing if it leaves the binary part. */
function viewSpan(view, binLen) {
  const from = view.byteOffset ?? 0;
  return within(from, view.byteLength, binLen) ? { from, to: from + view.byteLength } : null;
}

function accessorFit(accessor, views, binLen) {
  const kind = own(KINDS, accessor?.componentType);
  const wide = own(WIDTH, accessor?.type);
  if (!accessor || !kind || !wide || !Number.isSafeInteger(accessor.count) || accessor.count < 1) return { error: 'broken' };
  const [size, get, full] = kind, need = size * wide, said = { size, wide, count: accessor.count, get, full, normalized: !!accessor.normalized };
  if (accessor.bufferView === undefined) return { zeros: true, ...said };
  const view = pick(views, accessor.bufferView), span = view && viewSpan(view, binLen);
  if (!span) return { error: 'outside' };
  const stride = view.byteStride ?? need, skip = accessor.byteOffset ?? 0;
  if (!Number.isSafeInteger(stride) || stride < need || (view.byteStride !== undefined && stride < 4) || stride > 252) return { error: 'broken' };
  // Counted from the front of its own view, and up to the end of it.
  if (!within(skip, (accessor.count - 1) * stride + need, view.byteLength)) return { error: 'outside' };
  return { from: span.from + skip, stride, ...said };
}

function checkPointers(json, binLen, problems) {
  const views = json.bufferViews ?? [];
  const accessors = json.accessors ?? [];
  const buffers = json.buffers ?? [];
  const nodes = json.nodes ?? [];
  const meshes = json.meshes ?? [];
  const images = json.images ?? [];
  const textures = json.textures ?? [];
  const materials = json.materials ?? [];
  const samplers = json.samplers ?? [];
  const animations = json.animations ?? [];
  const skins = json.skins ?? [];
  const scenes = json.scenes ?? [];

  for (const [i, buffer] of buffers.entries()) {
    if (!within(0, buffer.byteLength, Number.MAX_SAFE_INTEGER)) problems.push(outside(`buffers[${i}].byteLength`, say(357)));
    else if (!within(0, buffer.byteLength, binLen)) problems.push(outside(`buffers[${i}]`, say(358, buffer.byteLength, binLen)));
  }
  for (const [i, view] of views.entries()) {
    if (!inRange(view.buffer, buffers)) problems.push(outside(`bufferViews[${i}].buffer`, pointsAt(view.buffer)));
    if (!within(0, view.byteLength, Number.MAX_SAFE_INTEGER)) problems.push(outside(`bufferViews[${i}].byteLength`, say(357)));
    else if (!viewSpan(view, binLen)) problems.push(outside(`bufferViews[${i}]`, say(359)));
  }
  for (const [i, accessor] of accessors.entries()) {
    const fit = accessorFit(accessor, views, binLen);
    if (fit.error === 'outside') problems.push(outside(`accessors[${i}]`, say(359)));
    else if (fit.error === 'broken') problems.push(outside(`accessors[${i}]`, say(360)));
    else if (accessor.count > MAX_POINTS) problems.push(outside(`accessors[${i}]`, say(361, accessor.count, MAX_POINTS), say(362)));
    if (accessor.sparse !== undefined) problems.push(outside(`accessors[${i}]`, say(363), say(364)));
  }
  for (const [i, node] of nodes.entries()) {
    if (node.mesh !== undefined && !inRange(node.mesh, meshes)) problems.push(outside(`nodes[${i}].mesh`, pointsAt(node.mesh)));
    if (node.skin !== undefined && !inRange(node.skin, skins)) problems.push(outside(`nodes[${i}].skin`, pointsAt(node.skin)));
    for (const child of node.children ?? []) {
      if (!inRange(child, nodes)) problems.push(outside(`nodes[${i}].children`, pointsAt(child)));
    }
  }
  for (const [i, scene] of scenes.entries()) {
    for (const n of scene.nodes ?? []) {
      if (!inRange(n, nodes)) problems.push(outside(`scenes[${i}].nodes`, pointsAt(n)));
    }
  }
  if (json.scene !== undefined && !inRange(json.scene, scenes)) problems.push(outside('scene', pointsAt(json.scene)));
  for (const [i, mesh] of meshes.entries()) {
    for (const [j, prim] of (mesh.primitives ?? []).entries()) {
      if (prim.indices !== undefined && !inRange(prim.indices, accessors)) problems.push(outside(`meshes[${i}].primitives[${j}].indices`, pointsAt(prim.indices)));
      if (prim.material !== undefined && !inRange(prim.material, materials)) problems.push(outside(`meshes[${i}].primitives[${j}].material`, pointsAt(prim.material)));
      if (prim.mode !== undefined && !(Number.isInteger(prim.mode) && prim.mode >= 0 && prim.mode <= 6)) problems.push(outside(`meshes[${i}].primitives[${j}].mode`, say(365), say(345)));
      if (prim.targets !== undefined && !(Array.isArray(prim.targets) && prim.targets.every(isPlain))) problems.push(outside(`meshes[${i}].primitives[${j}].targets`, say(366)));
      else for (const [t, target] of (prim.targets ?? []).entries()) {
        for (const [name, index] of Object.entries(target)) {
          if (!inRange(index, accessors)) problems.push(outside(`meshes[${i}].primitives[${j}].targets[${t}].${field(name)}`, pointsAt(index)));
        }
      }
      for (const [name, index] of Object.entries(prim.attributes ?? {})) {
        if (!inRange(index, accessors)) problems.push(outside(`meshes[${i}].primitives[${j}].attributes.${field(name)}`, pointsAt(index)));
      }
    }
  }
  for (const [i, image] of images.entries()) {
    if (image.bufferView !== undefined && !inRange(image.bufferView, views)) problems.push(outside(`images[${i}].bufferView`, pointsAt(image.bufferView)));
  }
  for (const [i, material] of materials.entries()) {
    const pbr = material.pbrMetallicRoughness, spec = material.extensions?.KHR_materials_specular;
    const infos = { baseColorTexture: pbr?.baseColorTexture, metallicRoughnessTexture: pbr?.metallicRoughnessTexture, normalTexture: material.normalTexture, occlusionTexture: material.occlusionTexture, emissiveTexture: material.emissiveTexture, specularTexture: spec?.specularTexture, specularColorTexture: spec?.specularColorTexture };
    for (const [name, info] of Object.entries(infos)) {
      if (info !== undefined && !inRange(info?.index, textures)) problems.push(outside(say(367, i, name), pointsAt(info?.index)));
    }
  }
  for (const [i, texture] of textures.entries()) {
    if (texture.source !== undefined && !inRange(texture.source, images)) problems.push(outside(`textures[${i}].source`, pointsAt(texture.source)));
    if (texture.sampler !== undefined && !inRange(texture.sampler, samplers)) problems.push(outside(`textures[${i}].sampler`, pointsAt(texture.sampler)));
  }
  for (const [i, animation] of animations.entries()) {
    const samps = animation.samplers ?? [];
    for (const [j, channel] of (animation.channels ?? []).entries()) {
      if (channel.sampler !== undefined && !inRange(channel.sampler, samps)) problems.push(outside(`animations[${i}].channels[${j}].sampler`, pointsAt(channel.sampler)));
      if (channel.target?.node !== undefined && !inRange(channel.target.node, nodes)) problems.push(outside(`animations[${i}].channels[${j}].target.node`, pointsAt(channel.target.node)));
    }
    for (const [j, sampler] of samps.entries()) {
      if (!inRange(sampler.input, accessors)) problems.push(outside(`animations[${i}].samplers[${j}].input`, pointsAt(sampler.input)));
      if (!inRange(sampler.output, accessors)) problems.push(outside(`animations[${i}].samplers[${j}].output`, pointsAt(sampler.output)));
    }
  }
  for (const [i, skin] of skins.entries()) {
    if (skin.inverseBindMatrices !== undefined && !inRange(skin.inverseBindMatrices, accessors)) problems.push(outside(`skins[${i}].inverseBindMatrices`, pointsAt(skin.inverseBindMatrices)));
    if (skin.skeleton !== undefined && !inRange(skin.skeleton, nodes)) problems.push(outside(`skins[${i}].skeleton`, pointsAt(skin.skeleton)));
    for (const joint of skin.joints ?? []) {
      if (!inRange(joint, nodes)) problems.push(outside(`skins[${i}].joints`, pointsAt(joint)));
    }
  }
}

function unusedAccessors(json, problems) {
  const shapes = (json.meshes ?? []).flatMap((m) => m.primitives ?? []), moves = (json.animations ?? []).flatMap((a) => a.samplers ?? []);
  const used = new Set([...shapes.flatMap((p) => [p.indices, ...Object.values(p.attributes ?? {}), ...(p.targets ?? []).flatMap((t) => Object.values(t))]), ...moves.flatMap((s) => [s.input, s.output]), ...(json.skins ?? []).map((s) => s.inverseBindMatrices)]);
  const free = (json.accessors ?? []).findIndex((_, i) => !used.has(i));
  if (free >= 0) problems.push(problem(say(368, free), say(369)));
}

function unusedViews(json, problems) {
  const used = new Set([...(json.accessors ?? []), ...(json.images ?? [])].map((x) => x.bufferView));
  const free = (json.bufferViews ?? []).findIndex((_, i) => !used.has(i));
  if (free >= 0) problems.push(problem(say(370, free), say(369)));
}

function unusedBin(json, bin, problems) {
  if (!bin.length) return;
  const used = Buffer.alloc(bin.length);
  const cap = Math.min(json.buffers?.[0]?.byteLength ?? bin.length, bin.length);
  for (const view of json.bufferViews ?? []) {
    const span = viewSpan(view, bin.length);
    if (span) used.fill(1, span.from, span.to);
  }
  let run = 0;
  for (let i = 0; i <= bin.length; i++) {
    const on = i < bin.length && used[i] === 0;
    if (on) run += 1;
    else {
      if (run) {
        const start = i - run;
        const slice = bin.subarray(start, i);
        const zeros = slice.every((x) => x === 0);
        const tailPad = start >= cap && zeros;
        const alignPad = run <= 3 && zeros;
        if (!tailPad && !alignPad) {
          problems.push(problem(say(371, run, start), say(372)));
          return;
        }
      }
      run = 0;
    }
  }
}

/**
 * The lists of one mesh belong together: each says something about the same points. So they are equally long, a corner names a point that is
 * there, and a joint is one of its skin. Each list is read once, whoever uses it.
 */
function checkReach(json, bin, problems) {
  const views = json.bufferViews ?? [], view = new DataView(bin.buffer, bin.byteOffset, bin.length), known = new Map();
  let left = bin.length * 4 + 1_000_000;
  const highest = (index) => {
    if (known.has(index)) return known.get(index);
    const fit = accessorFit(json.accessors[index], views, bin.length);
    let most = fit.zeros ? 0 : -1;
    if (!fit.error && !fit.zeros && (left -= fit.count * fit.wide) >= 0) for (let i = 0; i < fit.count; i++) for (let k = 0; k < fit.wide; k++) most = Math.max(most, view[fit.get](fit.from + i * fit.stride + k * fit.size, true));
    known.set(index, most); return most;
  };
  const joints = (json.meshes ?? []).map((mesh, i) => {
    let most = -1;
    for (const prim of mesh.primitives ?? []) {
      const points = pick(json.accessors, prim.attributes?.POSITION)?.count;
      if ([prim.attributes, ...(prim.targets ?? [])].some((of) => Object.values(of ?? {}).some((index) => json.accessors[index].count !== points))) problems.push(problem(say(455, i), say(307)));
      if (prim.indices !== undefined && highest(prim.indices) >= points) problems.push(problem(say(456, i), say(307)));
      for (const [name, index] of Object.entries(prim.attributes ?? {})) if (name.startsWith('JOINTS_')) most = Math.max(most, highest(index));
      if (problems.length >= MAX_PROBLEMS) break;
    }
    return most;
  });
  for (const [i, node] of (json.nodes ?? []).entries()) if (node.skin !== undefined && node.mesh !== undefined && joints[node.mesh] >= (json.skins[node.skin].joints?.length ?? 0)) problems.push(problem(say(457, i), say(307)));
  if (left < 0) problems.push(problem(say(446), say(369)));
}

/** Whether each byte of a view belongs to a number or a picture. What only fills a gap between them is 0. */
function unusedInViews(json, bin, problems) {
  const views = json.bufferViews ?? [], used = new Uint8Array(bin.length), seen = new Set();
  // Honest files read a byte once or twice. This only bounds the work.
  let left = bin.length * 16 + 1_000_000;
  const mark = (from, long) => { left -= long + 1; if (left >= 0) used.fill(1, from, from + long); };
  for (const image of json.images ?? []) { const view = pick(views, image.bufferView), span = view && viewSpan(view, bin.length); if (span) mark(span.from, view.byteLength); }
  for (const accessor of json.accessors ?? []) {
    const fit = accessorFit(accessor, views, bin.length);
    if (fit.error || fit.zeros) continue;
    // The last step ends where its view does, so two views give two different ends.
    const need = fit.size * fit.wide, end = Math.min(fit.from + fit.stride * fit.count, viewSpan(views[accessor.bufferView], bin.length).to), key = `${fit.from} ${fit.stride} ${need} ${fit.count} ${end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (fit.stride === need) mark(fit.from, need * fit.count);
    else {
      // Between numbers with a step there are gaps, up to the end of the last step.
      left -= end - fit.from;
      if (left >= 0) for (let at = fit.from; at < end; at++) used[at] ||= 2;
      for (let i = 0; i < fit.count && left >= 0; i++) mark(fit.from + i * fit.stride, need);
    }
  }
  if (left < 0) { problems.push(problem(say(446), say(369))); return; }
  for (const [i, view] of views.entries()) {
    const span = viewSpan(view, bin.length);
    if (!span) continue;
    left -= view.byteLength;
    if (left < -bin.length * 16) { problems.push(problem(say(446), say(369))); return; }
    let spare = 0;
    for (let at = span.from; at < span.to; at++) {
      if (!used[at]) spare += 1;
      // Up to three bytes fill a view up to four. More would make it longer than its numbers ask for.
      if ((used[at] !== 1 && bin[at]) || spare > 3) { problems.push(problem(say(447, i), say(372))); return; }
    }
  }
}

function triangleCount(prim, json, binLen) {
  const mode = prim.mode ?? 4;
  if (mode < 4) return 0;
  const index = prim.indices !== undefined ? prim.indices : prim.attributes?.POSITION;
  const accessor = pick(json.accessors, index);
  if (!accessor) return 0;
  const fit = accessorFit(accessor, json.bufferViews ?? [], binLen);
  if (fit.error) return 0;
  const n = accessor.count;
  if (mode === 4) return Math.floor(n / 3);
  if (mode === 5 || mode === 6) return Math.max(0, n - 2);
  return 0;
}

function visitPositions(accessor, accessorIndex, json, bin, limit, onPoint, problems) {
  const fit = accessorFit(accessor, json.bufferViews ?? [], bin.length);
  if (!fit || fit.error) return { ok: true, count: 0 };
  const { wide, count } = fit;
  if (wide !== 3) return { ok: true, count: 0 };
  if (fit.zeros) {
    if (count > MAX_POINTS) {
      problems.push(tooMuch(say(373, accessorIndex, count, MAX_POINTS), say(362)));
      return { ok: false, count: 0 };
    }
    if (count > 0) onPoint(0, 0, 0);
    return { ok: true, count: count > 0 ? 1 : 0 };
  }
  if (count > limit) {
    problems.push(tooMuch(say(374, MAX_POINTS), say(362)));
    return { ok: false, count: 0 };
  }
  const view = new DataView(bin.buffer, bin.byteOffset, bin.length);
  for (let i = 0; i < count; i++) {
    const base = fit.from + i * fit.stride;
    let x = view[fit.get](base, true);
    let y = view[fit.get](base + fit.size, true);
    let z = view[fit.get](base + fit.size * 2, true);
    if (fit.normalized) {
      x = Math.max(-1, x / fit.full);
      y = Math.max(-1, y / fit.full);
      z = Math.max(-1, z / fit.full);
    }
    onPoint(x, y, z);
  }
  return { ok: true, count };
}

function beginnings(json) {
  const nodes = json.nodes ?? [];
  const below = new Set(nodes.flatMap((n) => n.children ?? []));
  return json.scenes?.[json.scene ?? 0]?.nodes ?? (json.scenes ? [] : nodes.map((_, i) => i).filter((i) => !below.has(i)));
}

function measure(json, bin, problems) {
  const binLen = Math.min(bin.length, json.buffers?.[0]?.byteLength ?? bin.length);
  const meshes = json.meshes ?? [];
  const nodes = json.nodes ?? [];
  const usedMeshes = new Set();
  let triangles = 0;
  const box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  let points = 0;
  let aborted = false;
  // Everything that is read counts against a limit, also what gives no point and no triangle.
  let readPoints = 0;
  let readPrimitives = 0;
  const tooManyPrimitives = () => {
    readPrimitives += 1;
    if (readPrimitives <= MAX_PRIMITIVES) return false;
    problems.push(tooMuch(say(375, MAX_PRIMITIVES), say(376)));
    aborted = true;
    return true;
  };

  const parents = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!isPlain(node)) continue;
    for (const child of node.children ?? []) {
      if (!inRange(child, nodes)) continue;
      if (parents.has(child)) {
        problems.push(problem(say(377, child), say(378)));
        return { triangles: 0, metres: [0, 0, 0], lowest: 0, longest: 0, points: 0, aborted: true };
      }
      parents.set(child, i);
    }
  }

  const roots = beginnings(json);
  const seenRoots = new Set();
  for (const r of roots) {
    if (seenRoots.has(r)) {
      problems.push(problem(say(379, r), say(380)));
      return { triangles: 0, metres: [0, 0, 0], lowest: 0, longest: 0, points: 0, aborted: true };
    }
    seenRoots.add(r);
  }

  const visited = new Set();
  const binSlice = bin.subarray(0, binLen);

  const walk = (i, above, stack) => {
    if (aborted || !inRange(i, nodes)) return;
    if (stack.has(i)) {
      problems.push(problem(say(381, i), say(382)));
      return;
    }
    if (visited.has(i)) {
      problems.push(problem(say(377, i), say(378)));
      aborted = true;
      return;
    }
    const node = nodes[i];
    if (!isPlain(node)) return;
    visited.add(i);
    stack.add(i);
    const m = times(above, Array.isArray(node.matrix) || node.translation || node.rotation || node.scale ? placeOf(node) : identity());
    if (node.mesh !== undefined && inRange(node.mesh, meshes)) {
      usedMeshes.add(node.mesh);
      const mesh = meshes[node.mesh];
      for (const prim of mesh.primitives ?? []) {
        if (tooManyPrimitives()) break;
        triangles += triangleCount(prim, json, binLen);
        if (triangles > MAX_TRIANGLES) {
          aborted = true;
          break;
        }
        const posIndex = prim.attributes?.POSITION;
        const pos = pick(json.accessors, posIndex);
        if (pos) {
          let broken = false;
          const got = visitPositions(pos, posIndex, json, binSlice, MAX_POINTS - readPoints, (x, y, z) => {
            const q0 = m[0] * x + m[4] * y + m[8] * z + m[12];
            const q1 = m[1] * x + m[5] * y + m[9] * z + m[13];
            const q2 = m[2] * x + m[6] * y + m[10] * z + m[14];
            if (!Number.isFinite(q0) || !Number.isFinite(q1) || !Number.isFinite(q2)) {
              broken = true;
              return;
            }
            points += 1;
            if (q0 < box.lo[0]) box.lo[0] = q0;
            if (q0 > box.hi[0]) box.hi[0] = q0;
            if (q1 < box.lo[1]) box.lo[1] = q1;
            if (q1 > box.hi[1]) box.hi[1] = q1;
            if (q2 < box.lo[2]) box.lo[2] = q2;
            if (q2 > box.hi[2]) box.hi[2] = q2;
          }, problems);
          readPoints += got.count;
          if (broken) {
            problems.push(problem(say(383, i), say(384)));
            aborted = true;
            break;
          }
          if (!got.ok) {
            aborted = true;
            break;
          }
        }
      }
    }
    if (!aborted) {
      for (const child of node.children ?? []) {
        if (aborted) break;
        walk(child, m, stack);
      }
    }
    stack.delete(i);
  };

  for (const i of roots) {
    if (aborted) break;
    walk(i, identity(), new Set());
  }
  if (!aborted) {
    for (const [i, mesh] of meshes.entries()) {
      if (usedMeshes.has(i)) continue;
      for (const prim of mesh.primitives ?? []) {
        if (tooManyPrimitives()) break;
        triangles += triangleCount(prim, json, binLen);
        if (triangles > MAX_TRIANGLES) {
          aborted = true;
          break;
        }
      }
      if (aborted) break;
    }
  }

  const metres = points ? box.hi.map((h, k) => round(h - box.lo[k])) : [0, 0, 0];
  const lowest = points ? box.lo[1] : 0;
  const longest = points ? Math.max(...box.hi.map((h, k) => h - box.lo[k])) : 0;
  return { triangles, metres, lowest, longest, points, aborted };
}

// How far from one a normal's length may be. Rounding to whole bytes, the coarsest way a file can store it, stays below 0.014.
const NORMAL_ROUNDING = 0.02;

/** Normals say which way a surface looks, and light is worked out from them. One that isn't one long gives no direction or a wrong one. Only a hint: where there are too many to read, it stops, says so and refuses nothing. */
function lookAtNormals(json, bin, looks) {
  const used = new Set((json.meshes ?? []).flatMap((mesh) => (mesh.primitives ?? []).map((prim) => prim.attributes?.NORMAL)).filter((i) => i !== undefined));
  let read = 0;
  let bad = 0;
  let stopped = false;
  for (const i of used) {
    const accessor = pick(json.accessors, i);
    const fit = accessor && accessorFit(accessor, json.bufferViews ?? [], bin.length);
    if (!fit || fit.error) continue;
    if (fit.count > MAX_POINTS - read) { stopped = true; break; }
    read += fit.count;
    // Without a part of the file behind them, all of them are zero.
    if (fit.zeros) { bad += fit.count; continue; }
    visitPositions(accessor, i, json, bin, MAX_POINTS, (x, y, z) => {
      if (!(Math.abs(Math.hypot(x, y, z) - 1) <= NORMAL_ROUNDING)) bad += 1;
    }, []);
  }
  if (bad) looks.push({ what: say(388, bad, stopped ? say(385, read) : say(386, read), stopped ? say(387) : ''), fix: say(389) });
  else if (stopped) looks.push({ what: say(390, read), fix: say(391) });
}

function sliceView(json, bin, index) {
  const view = pick(json.bufferViews, index), span = view && viewSpan(view, bin.length);
  return span ? Buffer.from(bin.subarray(span.from, span.to)) : null;
}

function lookAtPictures(json, bin, opts, problems, looks) {
  const images = json.images ?? [];
  const pictureLook = Object.hasOwn(opts, 'pictureLook') ? opts.pictureLook : pictureMod?.look;
  for (const [i, image] of images.entries()) {
    const where = `images[${i}]`;
    if (typeof pictureLook !== 'function') {
      problems.push(problem(say(394, where), say(395)));
      continue;
    }
    const bytes = image.bufferView !== undefined ? sliceView(json, bin, image.bufferView) : null;
    if (!bytes) {
      problems.push(problem(say(396, where), say(397)));
      continue;
    }
    if (image.mimeType !== undefined && image.mimeType !== 'image/png' && image.mimeType !== 'image/jpeg') {
      problems.push(problem(say(398, where), say(399)));
      continue;
    }
    let result;
    try {
      result = pictureLook(bytes, `image ${i}`, { kind: opts.kind, role: 'inside' });
    } catch {
      problems.push(problem(say(400, where), say(401)));
      continue;
    }
    for (const item of result?.problems ?? []) problems.push((item.limit ? tooMuch : problem)(say(402, where, item.what), item.fix));
    for (const item of result?.looks ?? []) looks.push({ what: say(402, where, item.what), fix: item.fix });
  }
}

function pack(json, binChunk) {
  const jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const jsonData = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);
  const jsonHead = Buffer.alloc(8);
  jsonHead.writeUInt32LE(jsonData.length, 0);
  jsonHead.writeUInt32LE(JSON_TYPE, 4);
  const parts = [jsonHead, jsonData];
  if (binChunk && binChunk.length) {
    const binHead = Buffer.alloc(8);
    binHead.writeUInt32LE(binChunk.length, 0);
    binHead.writeUInt32LE(BIN_TYPE, 4);
    parts.push(binHead, binChunk);
  }
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

function strip(value, removed, path) {
  if (Array.isArray(value)) {
    value.forEach((item, i) => strip(item, removed, `${path}[${i}]`));
    return;
  }
  if (!isPlain(value)) return;
  if (Object.hasOwn(value, 'extras')) {
    delete value.extras;
    removed.push(say(403, path || say(326)));
  }
  if (path === 'asset' && Object.hasOwn(value, 'copyright')) {
    delete value.copyright;
    removed.push('asset.copyright');
  }
  if (path === 'asset' && Object.hasOwn(value, 'generator')) {
    delete value.generator;
    removed.push('asset.generator');
  }
  // Nothing in the file goes by these names. That of a clip is for people, so its giver writes a new one.
  if (typeof value.name === 'string' && !(NAME.test(value.name) && value.name.length <= MAX_WORD) && !/^animations\[\d+\]$/.test(path)) {
    delete value.name;
    removed.push(say(404, path || say(326)));
  }
  for (const [k, v] of Object.entries(value)) strip(v, removed, path ? `${path}.${field(k)}` : field(k));
}

export function look(bytes, name, opts = {}) {
  const problems = [];
  const looks = [];
  const facts = {};
  try {
    const raw = Buffer.from(bytes);
    if (raw.length > MAX_BYTES) {
      problems.push(problem(say(405, (raw.length / 1e6).toFixed(1)), say(406)));
      return { facts, looks, problems };
    }
    const parsed = parseGlb(raw);
    problems.push(...parsed.problems);
    if (!parsed.json) return { facts, looks, problems };

    const { json, bin } = parsed;
    const ctx = { strings: [], unknown: [], copyright: false, extras: [], uris: [], badNames: [], extensionUses: [], tooDeep: false, longField: false };
    walkStrings(json, '', 1, ctx);
    if (ctx.tooDeep) {
      problems.push(problem(say(407, MAX_DEPTH), say(408)));
      return { facts, looks, problems };
    }
    if (ctx.longField) {
      problems.push(problem(say(409, MAX_WORD), say(328)));
      return { facts, looks, problems };
    }
    const again = twice(parsed.text);
    if (again !== null) problems.push(problem(say(411, field(again) === 'unknown' ? say(410) : say(349, again)), say(307)));
    if (checkCounts(json, problems)) return { facts, looks, problems };
    for (const where of ctx.badNames) problems.push(problem(say(412, where), say(413)));
    if (ctx.copyright) problems.push(problem(say(414), say(415, AGAIN)));
    for (const where of ctx.extras) problems.push(problem(say(416, where), AGAIN));
    // At any depth, also inside a number or a name, where no list of fields looks.
    for (const where of new Set(ctx.unknown.slice(0, MAX_PROBLEMS))) problems.push(problem(say(417, where), AGAIN));
    for (const where of ctx.uris) problems.push(problem(say(418, where), say(419)));
    for (const [where, ext] of ctx.extensionUses) refuseExtension(where, ext, problems);
    for (const [where, text] of ctx.strings) {
      if (problems.length >= MAX_PROBLEMS) break;
      if (text.length > MAX_WORD) problems.push(tooMuch(say(420, where, text.length, MAX_WORD), say(421)));
      // A uri and an extension are judged by themselves.
      if (/(?:^|\.)uri$|^extensions(?:Used|Required)\[\d+\]$/.test(where)) continue;
      const last = /(?:^|\.)([A-Za-z]+)$/.exec(where)?.[1], fits = Object.hasOwn(WORDS, last ?? '') && (last !== 'generator' || where === 'asset.generator') ? WORDS[last] : null;
      if (!fits || (fits !== NAME && fits !== TOOL && !fits.test(text))) problems.push(problem(say(422, where), AGAIN));
      else if (!fits.test(text)) problems.push(problem(say(423, where), say(424)));
    }
    if (problems.length >= MAX_PROBLEMS) return { facts, looks, problems };
    checkSchema(json, problems);
    const cap = Math.min(json.buffers?.[0]?.byteLength ?? bin.length, bin.length);
    const before = problems.length;
    checkPointers(json, cap, problems);
    checkValues(json, problems);
    checkUses(json, problems);
    const astray = problems.length > before;
    // The binary part is its one buffer, filled up to four bytes.
    if ((json.buffers ?? []).length > 1 || bin.length !== Math.ceil((json.buffers?.[0]?.byteLength ?? 0) / 4) * 4) problems.push(problem(say(450), say(310)));
    if (!astray) checkReach(json, bin.subarray(0, cap), problems);
    unusedBin(json, bin, problems);
    unusedInViews(json, bin, problems);
    unusedViews(json, problems);
    unusedAccessors(json, problems);

    // What points nowhere, or is no number at all, is not followed any further.
    const measured = astray ? { triangles: 0, metres: [0, 0, 0], lowest: 0, longest: 0, points: 0, aborted: true } : measure(json, bin, problems);
    facts.triangles = measured.triangles;
    facts.metres = measured.metres;
    facts.pictures = json.images?.length ?? 0;
    // The list that agents read shows these names word for word.
    const clips = (json.animations ?? []).map((a, i) => a.name ?? `clip ${i}`);
    if (clips.length > MAX_CLIPS) problems.push(tooMuch(say(425, clips.length, MAX_CLIPS), say(426)));
    const odd = clips.findIndex((c) => typeof c !== 'string' || !CLIP.test(c));
    if (odd >= 0) problems.push(problem(say(427, odd), say(428)));
    if (odd < 0 && clips.some((c, i) => c !== `clip ${i}`)) looks.push({ what: say(431, clips.length, clips.length === 1 ? say(429) : say(430)), fix: say(432) });
    const named = ctx.strings.filter(([where]) => /(?:^|\.)name$|^asset\.generator$/.test(where) && !where.startsWith('animations')).length;
    if (named) looks.push({ what: say(443, named), fix: say(444) });
    facts.clips = odd >= 0 || clips.length > MAX_CLIPS ? [] : clips;
    if (measured.triangles > MAX_TRIANGLES) {
      problems.push(tooMuch(say(433, measured.triangles, MAX_TRIANGLES), say(434)));
    }
    if (measured.points) {
      if (Math.abs(measured.lowest) > FOOT_SLACK) {
        looks.push({
          what: say(435, round(measured.lowest)),
          fix: say(436),
        });
      }
      if (measured.longest > MAX_METRES) {
        looks.push({
          what: say(437, round(measured.longest)),
          fix: say(438),
        });
      }
    }
    if (!measured.aborted) lookAtNormals(json, bin.subarray(0, cap), looks);
    if (!astray) lookAtPictures(json, bin, opts, problems, looks);
    return { facts, looks, problems };
  } catch {
    problems.push(problem(say(439), say(440)));
    return { facts, looks, problems };
  }
}

export function clean(bytes) {
  const parsed = parseGlb(bytes);
  if (!parsed.json) {
    return { bytes, removed: [], left: [{ what: say(441), why: parsed.problems[0]?.what ?? say(442) }] };
  }
  const json = JSON.parse(JSON.stringify(parsed.json));
  const removed = [];
  strip(json, removed, '');
  if (!removed.length) return { bytes, removed: [], left: [] };
  return { bytes: pack(json, parsed.binChunk), removed, left: [] };
}

/** The pictures inside a model that passed the check, each view once, whoever names it. */
export function picturesIn(bytes) {
  const { json, bin } = parseGlb(bytes), seen = new Set(), all = [];
  for (const [index, image] of (json.images ?? []).entries()) {
    const { from, to } = viewSpan(json.bufferViews[image.bufferView], bin.length), key = `${from} ${to}`;
    if (!seen.has(key)) all.push({ index, bytes: bin.subarray(from, to) });
    seen.add(key);
  }
  return all;
}
