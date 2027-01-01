// Reads a .glb without trusting it: only glTF 2 inside one file, and only the parts we name.
// Place, triangle walk and size in metres follow cli/lib/glb.mjs in orc-blood (MIT OR Apache-2.0).

import { existsSync } from 'node:fs';
import { twice } from './json.mjs';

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
const AGAIN = 'This file carries text besides the model. Export it again without metadata, or run the check with --clean.';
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
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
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
const WORDS = { name: NAME, generator: TOOL, version: /^2\.0$/, minVersion: /^2\.0$/, mimeType: /^image\/(?:png|jpeg)$/, type: /^(?:SCALAR|VEC[234]|MAT[234])$/, alphaMode: /^(?:OPAQUE|MASK|BLEND)$/, interpolation: /^(?:LINEAR|STEP|CUBICSPLINE)$/, path: /^(?:translation|rotation|scale|weights)$/ };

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
  if (b.length < 12) return { problems: [problem('it is too short to be a .glb', 'Export the model as glTF binary (.glb).')] };
  if (b.toString('latin1', 0, 4) !== 'glTF') return { problems: [problem('it is no .glb file', 'Export the model as glTF binary (.glb).')] };
  const version = b.readUInt32LE(4);
  if (version !== 2) return { problems: [problem(`it is glTF ${version} inside, and only 2 is taken`, 'Export it as glTF 2.0.')] };
  const length = b.readUInt32LE(8);
  if (length > b.length) problems.push(problem(`its length says ${length} bytes, and only ${b.length} are there`, 'Export the file again. If it stays so, the program that writes it is at fault.'));
  if (b.length > length) problems.push(problem(`there are ${b.length - length} bytes after the end`, AGAIN));
  const limit = Math.min(length, b.length);
  let jsonChunk = null;
  let binChunk = null;
  let bins = 0;
  let at = 12;
  let chunkCount = 0;
  while (at + 8 <= limit) {
    chunkCount += 1;
    if (chunkCount > 16) {
      problems.push(problem('it has too many parts', 'Export a plain .glb: only the description and one binary part.'));
      return { problems };
    }
    const long = b.readUInt32LE(at);
    const kind = b.readUInt32LE(at + 4);
    if (long > limit - (at + 8)) {
      problems.push(problem(`a part is ${long} bytes, which does not fit`, 'Export the file again. If it stays so, the program that writes it is at fault.'));
      return { problems };
    }
    const body = b.subarray(at + 8, at + 8 + long);
    if (kind === JSON_TYPE) {
      if (jsonChunk) problems.push(problem('there is more than one description in it', 'Export one .glb with a single JSON part.'));
      else jsonChunk = body;
      if (chunkCount > 1) problems.push(problem('its description is not its first part', 'Export the model as glTF binary (.glb) 2.0.'));
    } else if (kind === BIN_TYPE) {
      bins += 1;
      if (bins > 1) problems.push(problem('there is more than one binary part', 'Export one .glb with a single BIN part.'));
      else binChunk = body;
    } else {
      problems.push(problem('it has a part that is not JSON or BIN', AGAIN));
    }
    at += 8 + long;
  }
  if (at < limit) problems.push(problem(`there are ${limit - at} bytes that nothing in the file uses`, 'Export again so that every byte belongs to the description or the binary part.'));
  if (!jsonChunk) {
    problems.push(problem('it has no description in it', 'Export the model as glTF binary (.glb).'));
    return { problems };
  }
  if (jsonChunk.length > MAX_JSON) {
    problems.push(problem(`its description is ${(jsonChunk.length / 1e6).toFixed(1)} MB, and 1 MB is the limit`, 'Take unused names, extras and comments out of the export.'));
    return { problems };
  }
  let json;
  const text = jsonChunk.toString('utf8');
  try {
    json = JSON.parse(text);
  } catch {
    problems.push(problem("its description can't be read", 'Export the model as glTF binary (.glb) 2.0.'));
    return { problems };
  }
  if (!isPlain(json)) {
    problems.push(problem('its description is not an object', 'Export the model as glTF binary (.glb) 2.0.'));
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
    if (field(k) === 'unknown') ctx.unknown.push(path || 'the file');
  }
  if (Object.hasOwn(value, 'name') && typeof value.name !== 'string') ctx.badNames.push(path || 'the file');
  if (Object.hasOwn(value, 'copyright')) ctx.copyright = true;
  if (Object.hasOwn(value, 'extras')) ctx.extras.push(path || 'the file');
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
    if (field(k) !== 'unknown' && !allowed.includes(k)) problems.push(problem(`${where} has "${k}", which does not belong`, 'Export only the usual glTF 2.0 parts.'));
  }
}

function refuseExtension(where, name, problems) {
  if (!ALLOWED_EXTENSIONS.has(name)) problems.push(problem(`${where} uses ${field(name) === 'unknown' ? 'an extension that nobody here knows' : name}, which is not taken`, 'Export with only KHR_materials_specular, KHR_texture_transform or KHR_mesh_quantization.'));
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
      problems.push(problem(`it has ${json[key].length} ${key}, and ${max} is the limit`, 'Make the file simpler.'));
      over = true;
    }
  }
  return over;
}

function checkSchema(json, problems) {
  unknownKeys(json, KEYS.root, 'the file', problems);
  if (json.asset === undefined) problems.push(problem('it has no asset field', 'Export it as glTF 2.0.'));
  else {
    unknownKeys(json.asset, KEYS.asset, 'asset', problems);
    if (json.asset.version !== '2.0') problems.push(problem('it is not glTF 2.0 inside, and only that is taken', 'Export it as glTF 2.0.'));
  }
  if (json.cameras !== undefined) problems.push(problem('there is a camera in it', 'Leave cameras out of the export. The game has its own.'));
  for (const key of ['accessors', 'animations', 'buffers', 'bufferViews', 'images', 'materials', 'meshes', 'nodes', 'scenes', 'skins', 'textures', 'samplers']) {
    if (!listOfPlain(json, key)) problems.push(problem(`its ${key} are no list of things`, 'Export the file again from a glTF 2.0 tool.'));
  }
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    if (json[key] === undefined) continue;
    if (!Array.isArray(json[key])) problems.push(problem(`its ${key} are no list`, 'Export the file again from a glTF 2.0 tool.'));
    else for (const name of json[key]) refuseExtension(key, name, problems);
  }
  if ((json.buffers?.length ?? 0) > 1) problems.push(problem(`there are ${json.buffers.length} binary parts in the description`, 'Export one .glb with everything inside one buffer.'));

  for (const [i, scene] of (json.scenes ?? []).entries()) unknownKeys(scene, KEYS.scene, `scenes[${i}]`, problems);
  for (const [i, node] of (json.nodes ?? []).entries()) {
    unknownKeys(node, KEYS.node, `nodes[${i}]`, problems);
    if (Object.hasOwn(node, 'camera')) problems.push(problem(`nodes[${i}] has a camera`, 'Leave cameras out of the export. The game has its own.'));
  }
  for (const [i, mesh] of (json.meshes ?? []).entries()) {
    unknownKeys(mesh, KEYS.mesh, `meshes[${i}]`, problems);
    if (!Array.isArray(mesh.primitives)) {
      problems.push(problem(`meshes[${i}] has no primitives`, 'Export the mesh itself as triangles.'));
      continue;
    }
    for (const [j, prim] of mesh.primitives.entries()) {
      unknownKeys(prim, KEYS.primitive, `meshes[${i}].primitives[${j}]`, problems);
      if (!isPlain(prim.attributes)) {
        problems.push(problem(`meshes[${i}].primitives[${j}] has no attributes`, 'Export the mesh with POSITION data.'));
        continue;
      }
      for (const name of Object.keys(prim.attributes)) {
        if (!ATTR.test(name)) problems.push(problem(`meshes[${i}].primitives[${j}].attributes has ${field(name) === 'unknown' ? 'a field that nobody here knows' : `"${name}"`}, which does not belong`, 'Export only the usual vertex attributes.'));
      }
      if (Array.isArray(prim.targets)) {
        for (const [t, target] of prim.targets.entries()) {
          if (!isPlain(target)) continue;
          for (const name of Object.keys(target)) {
            if (!ATTR.test(name)) problems.push(problem(`meshes[${i}].primitives[${j}].targets[${t}] has ${field(name) === 'unknown' ? 'a field that nobody here knows' : `"${name}"`}, which does not belong`, 'Export only the usual morph attributes.'));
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

/** An index that leads nowhere. Anything but a number is a stranger's word, so nobody repeats it. */
const pointsAt = (index) => (typeof index === 'number' ? `points at ${index}, which is not in the file` : 'is no whole number');

function outside(where, what, fix = 'Export the file again. If it stays so, the program that writes it is at fault.') {
  return problem(`${where} ${what}`, fix);
}

function inRange(index, list) {
  return Number.isInteger(index) && index >= 0 && index < list.length;
}

function accessorFit(accessor, views, binLen) {
  const kind = own(KINDS, accessor?.componentType);
  const wide = own(WIDTH, accessor?.type);
  if (!accessor || !kind || !wide || !Number.isInteger(accessor.count) || accessor.count < 1) return { error: 'broken' };
  const [size] = kind;
  if (accessor.bufferView === undefined) return { zeros: true, count: accessor.count, wide, size, get: kind[1], full: kind[2], normalized: !!accessor.normalized };
  if (!Number.isInteger(accessor.bufferView) || accessor.bufferView < 0 || accessor.bufferView >= views.length) return { error: 'outside' };
  const view = views[accessor.bufferView];
  const from = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const stride = view.byteStride || size * wide;
  if (![from, stride].every((x) => Number.isInteger(x) && x >= 0) || stride < size * wide) return { error: 'broken' };
  const need = size * wide;
  if (from > binLen || from + need > binLen) return { error: 'outside' };
  if (accessor.count > 1) {
    if (stride === 0) return { error: 'broken' };
    const room = binLen - from - need;
    if (accessor.count - 1 > room / stride) return { error: 'outside' };
  }
  return { from, stride, size, wide, count: accessor.count, get: kind[1], full: kind[2], normalized: !!accessor.normalized };
}

function viewFit(view, binLen) {
  const from = view.byteOffset ?? 0;
  const long = view.byteLength;
  if (![from, long].every((x) => Number.isInteger(x) && x >= 0)) return false;
  if (from > binLen || long > binLen - from) return false;
  return true;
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
    if (!Number.isInteger(buffer.byteLength) || buffer.byteLength < 0) problems.push(outside(`buffers[${i}].byteLength`, 'is not a length'));
    else if (buffer.byteLength > binLen) problems.push(outside(`buffers[${i}]`, `asks for ${buffer.byteLength} bytes, and only ${binLen} are in the file`));
  }
  for (const [i, view] of views.entries()) {
    if (view.buffer !== undefined && !inRange(view.buffer, buffers) && buffers.length) problems.push(outside(`bufferViews[${i}].buffer`, pointsAt(view.buffer)));
    if (!Number.isInteger(view.byteLength) || view.byteLength < 0) problems.push(outside(`bufferViews[${i}].byteLength`, 'is not a length'));
    else if (!viewFit(view, binLen)) problems.push(outside(`bufferViews[${i}]`, 'reads past the end of the file'));
  }
  for (const [i, accessor] of accessors.entries()) {
    const fit = accessorFit(accessor, views, binLen);
    if (fit.error === 'outside') problems.push(outside(`accessors[${i}]`, 'reads past the end of the file'));
    else if (fit.error === 'broken') problems.push(outside(`accessors[${i}]`, 'has impossible sizes'));
    else if (accessor.count > MAX_POINTS) problems.push(outside(`accessors[${i}]`, `has ${accessor.count} values, and ${MAX_POINTS} is the limit`, 'Make the mesh simpler.'));
    if (accessor.sparse !== undefined) problems.push(outside(`accessors[${i}]`, 'is sparse, which is not taken', 'Export it without sparse accessors.'));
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
      if (prim.mode !== undefined && !(Number.isInteger(prim.mode) && prim.mode >= 0 && prim.mode <= 6)) problems.push(outside(`meshes[${i}].primitives[${j}].mode`, 'is no whole number from 0 to 6', 'Export the mesh itself as triangles.'));
      if (prim.targets !== undefined && !(Array.isArray(prim.targets) && prim.targets.every(isPlain))) problems.push(outside(`meshes[${i}].primitives[${j}].targets`, 'is no list of shapes'));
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
      if (info !== undefined && !inRange(info?.index, textures)) problems.push(outside(`materials[${i}] ${name}`, pointsAt(info?.index)));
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
  if (free >= 0) problems.push(problem(`nothing uses accessors[${free}]`, 'Export again, so that every part belongs to a mesh, a clip or a picture.'));
}

function unusedViews(json, problems) {
  const used = new Set([...(json.accessors ?? []), ...(json.images ?? [])].map((x) => x.bufferView));
  const free = (json.bufferViews ?? []).findIndex((_, i) => !used.has(i));
  if (free >= 0) problems.push(problem(`nothing uses bufferViews[${free}]`, 'Export again, so that every part belongs to a mesh, a clip or a picture.'));
}

function unusedBin(json, bin, problems) {
  if (!bin.length) return;
  const used = Buffer.alloc(bin.length);
  const cap = Math.min(json.buffers?.[0]?.byteLength ?? bin.length, bin.length);
  for (const view of json.bufferViews ?? []) {
    if (!viewFit(view, bin.length)) continue;
    const from = view.byteOffset ?? 0;
    used.fill(1, from, from + view.byteLength);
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
          problems.push(problem(`bufferViews leave ${run} bytes unused from ${start}`, 'Pack the binary part so that every byte belongs to a buffer view, or fill unused padding with zeros of at most 3 bytes.'));
          return;
        }
      }
      run = 0;
    }
  }
}

function triangleCount(prim, json, binLen) {
  const mode = prim.mode ?? 4;
  if (mode < 4) return 0;
  const index = prim.indices !== undefined ? prim.indices : prim.attributes?.POSITION;
  const accessor = own(json.accessors, index);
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
      problems.push(tooMuch(`accessors[${accessorIndex}] has ${count} points, and ${MAX_POINTS} is the limit`, 'Make the mesh simpler.'));
      return { ok: false, count: 0 };
    }
    if (count > 0) onPoint(0, 0, 0);
    return { ok: true, count: count > 0 ? 1 : 0 };
  }
  if (count > limit) {
    problems.push(tooMuch(`it has more than ${MAX_POINTS} points`, 'Make the mesh simpler.'));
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
    problems.push(tooMuch(`its nodes draw more than ${MAX_PRIMITIVES} parts of meshes`, 'Join parts that share a material, and use fewer nodes.'));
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
        problems.push(problem(`nodes[${child}] has more than one parent`, 'Give each node at most one parent.'));
        return { triangles: 0, metres: [0, 0, 0], lowest: 0, longest: 0, points: 0, aborted: true };
      }
      parents.set(child, i);
    }
  }

  const roots = beginnings(json);
  const seenRoots = new Set();
  for (const r of roots) {
    if (seenRoots.has(r)) {
      problems.push(problem(`nodes[${r}] is listed twice in the scene`, 'List each root node once.'));
      return { triangles: 0, metres: [0, 0, 0], lowest: 0, longest: 0, points: 0, aborted: true };
    }
    seenRoots.add(r);
  }

  const visited = new Set();
  const binSlice = bin.subarray(0, binLen);

  const walk = (i, above, stack) => {
    if (aborted || !inRange(i, nodes)) return;
    if (stack.has(i)) {
      problems.push(problem(`nodes[${i}] is in a ring`, 'Break the cycle in the node tree.'));
      return;
    }
    if (visited.has(i)) {
      problems.push(problem(`nodes[${i}] has more than one parent`, 'Give each node at most one parent.'));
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
        const pos = own(json.accessors, posIndex);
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
            problems.push(problem(`nodes[${i}] has points that are no real numbers`, 'Export the mesh again: each position has to be a number.'));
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
  let odd = false;
  for (const i of used) {
    const accessor = own(json.accessors, i);
    const fit = accessor && accessorFit(accessor, json.bufferViews ?? [], bin.length);
    if (!fit || fit.error) continue;
    if (fit.wide !== 3) { odd = true; continue; }
    // After the stop only the way they are written is looked at.
    if (stopped || fit.count > MAX_POINTS - read) { stopped = true; continue; }
    read += fit.count;
    // Without a part of the file behind them, all of them are zero.
    if (fit.zeros) { bad += fit.count; continue; }
    visitPositions(accessor, i, json, bin, MAX_POINTS, (x, y, z) => {
      if (!(Math.abs(Math.hypot(x, y, z) - 1) <= NORMAL_ROUNDING)) bad += 1;
    }, []);
  }
  if (bad) looks.push({ what: `${bad} of ${stopped ? `the ${read} normals looked at` : `its ${read} normals`} have no length or a wrong one${stopped ? '. It has more, which were not looked at' : ''}`, fix: 'Light can fall wrongly there. Let your program work the normals out again and export the model anew.' });
  else if (stopped) looks.push({ what: `only ${read} of its normals were looked at, and it has more`, fix: 'Look at the model in a program, or make its mesh simpler.' });
  if (odd) looks.push({ what: 'some of its normals are not written as three numbers each', fix: 'A program may not read them, or read them wrongly. Let yours work the normals out again and export the model anew.' });
}

function sliceView(json, bin, index) {
  const view = own(json.bufferViews, index);
  if (!view || !viewFit(view, bin.length)) return null;
  const from = view.byteOffset ?? 0;
  return Buffer.from(bin.subarray(from, from + view.byteLength));
}

function lookAtPictures(json, bin, opts, problems, looks) {
  const images = json.images ?? [];
  const pictureLook = Object.hasOwn(opts, 'pictureLook') ? opts.pictureLook : pictureMod?.look;
  for (const [i, image] of images.entries()) {
    const where = `images[${i}]`;
    if (typeof pictureLook !== 'function') {
      problems.push(problem(`NOT CHECKED ${where}: no check for pictures yet`, 'Wait until the picture check is there.'));
      continue;
    }
    const bytes = image.bufferView !== undefined ? sliceView(json, bin, image.bufferView) : null;
    if (!bytes) {
      problems.push(problem(`${where} has no bytes inside the file`, 'Put the picture in the .glb buffer, with no uri.'));
      continue;
    }
    if (image.mimeType !== undefined && image.mimeType !== 'image/png' && image.mimeType !== 'image/jpeg') {
      problems.push(problem(`${where} is neither, and only PNG or JPEG is taken inside a model`, 'Save the picture inside the .glb as PNG or JPEG.'));
      continue;
    }
    let result;
    try {
      result = pictureLook(bytes, `image ${i}`, { kind: opts.kind, role: 'inside' });
    } catch {
      problems.push(problem(`${where} could not be read`, 'Export the picture as PNG or JPEG inside the .glb.'));
      continue;
    }
    for (const item of result?.problems ?? []) problems.push((item.limit ? tooMuch : problem)(`${where}: ${item.what}`, item.fix));
    for (const item of result?.looks ?? []) looks.push({ what: `${where}: ${item.what}`, fix: item.fix });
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
    removed.push(`extras on ${path || 'the file'}`);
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
    removed.push(`the name of ${path || 'the file'}`);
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
      problems.push(problem(`it is ${(raw.length / 1e6).toFixed(1)} MB, and 4 MB is the limit`, 'Make its pictures smaller.'));
      return { facts, looks, problems };
    }
    const parsed = parseGlb(raw);
    problems.push(...parsed.problems);
    if (!parsed.json) return { facts, looks, problems };

    const { json, bin } = parsed;
    const ctx = { strings: [], unknown: [], copyright: false, extras: [], uris: [], badNames: [], extensionUses: [], tooDeep: false, longField: false };
    walkStrings(json, '', 1, ctx);
    if (ctx.tooDeep) {
      problems.push(problem(`its description is nested deeper than ${MAX_DEPTH}`, 'Flatten extras and unused objects, or export again from a simpler tool.'));
      return { facts, looks, problems };
    }
    if (ctx.longField) {
      problems.push(problem(`the name of a field in its description is over ${MAX_WORD} signs`, 'Export only the usual glTF 2.0 parts.'));
      return { facts, looks, problems };
    }
    const again = twice(parsed.text);
    if (again !== null) problems.push(problem(`${field(again) === 'unknown' ? 'a field' : `"${again}"`} stands twice in one place of its description`, 'Export the file again. If it stays so, the program that writes it is at fault.'));
    if (checkCounts(json, problems)) return { facts, looks, problems };
    for (const where of ctx.badNames) problems.push(problem(`the name of ${where} is no word`, 'Give it a name of letters, or none.'));
    if (ctx.copyright) problems.push(problem('it has a copyright line', `${AGAIN} Who made it stands in entry.json.`));
    for (const where of ctx.extras) problems.push(problem(`${where} has extras`, AGAIN));
    // At any depth, also inside a number or a name, where no list of fields looks.
    for (const where of new Set(ctx.unknown.slice(0, MAX_PROBLEMS))) problems.push(problem(`${where} has a field that nobody here knows`, AGAIN));
    for (const where of ctx.uris) problems.push(problem(`${where} is a uri, and none are taken (also not data:)`, 'Export one .glb with everything inside, and no uri fields.'));
    for (const [where, ext] of ctx.extensionUses) refuseExtension(where, ext, problems);
    for (const [where, text] of ctx.strings) {
      if (problems.length >= MAX_PROBLEMS) break;
      if (text.length > MAX_WORD) problems.push(problem(`${where} has ${text.length} signs, and ${MAX_WORD} is the limit`, 'Make the name shorter.'));
      // A uri and an extension are judged by themselves.
      if (/(?:^|\.)uri$|^extensions(?:Used|Required)\[\d+\]$/.test(where)) continue;
      const last = /(?:^|\.)([A-Za-z]+)$/.exec(where)?.[1], fits = Object.hasOwn(WORDS, last ?? '') && (last !== 'generator' || where === 'asset.generator') ? WORDS[last] : null;
      if (!fits || (fits !== NAME && fits !== TOOL && !fits.test(text))) problems.push(problem(`${where} has words that don't belong there`, AGAIN));
      else if (!fits.test(text)) problems.push(problem(`${where} has signs we don't take`, 'Names are a to z, A to Z, digits, spaces and _ . | -. Rename it, or run the check with --clean.'));
    }
    if (problems.length >= MAX_PROBLEMS) return { facts, looks, problems };
    checkSchema(json, problems);
    const cap = Math.min(json.buffers?.[0]?.byteLength ?? bin.length, bin.length);
    const before = problems.length;
    checkPointers(json, cap, problems);
    const astray = problems.length > before;
    unusedBin(json, bin, problems);
    unusedViews(json, problems);
    unusedAccessors(json, problems);

    // What points nowhere, or is no number at all, is not followed any further.
    const measured = astray ? { triangles: 0, metres: [0, 0, 0], lowest: 0, longest: 0, points: 0, aborted: true } : measure(json, bin, problems);
    facts.triangles = measured.triangles;
    facts.metres = measured.metres;
    facts.pictures = json.images?.length ?? 0;
    // The list that agents read shows these names word for word.
    const clips = (json.animations ?? []).map((a, i) => a.name ?? `clip ${i}`);
    if (clips.length > MAX_CLIPS) problems.push(problem(`it has ${clips.length} clips, and ${MAX_CLIPS} is the limit`, 'Take some out.'));
    const odd = clips.findIndex((c) => typeof c !== 'string' || !CLIP.test(c));
    if (odd >= 0) problems.push(problem(`the name of animations[${odd}] has signs we don't take`, 'Name a clip with a to z, A to Z, digits, spaces and _ . | -'));
    if (odd < 0 && clips.some((c, i) => c !== `clip ${i}`)) looks.push({ what: `it has ${clips.length} ${clips.length === 1 ? 'clip' : 'clips'} with names of their own`, fix: 'People and agents read these names on the page. Read them in the file: are they names of movements?' });
    facts.clips = odd >= 0 || clips.length > MAX_CLIPS ? [] : clips;
    if (measured.triangles > MAX_TRIANGLES) {
      problems.push(tooMuch(`it has ${measured.triangles} triangles, and ${MAX_TRIANGLES} is the limit`, 'Make it simpler: a thing in a game has thousands of triangles, not hundreds of thousands.'));
    }
    if (measured.points) {
      if (Math.abs(measured.lowest) > FOOT_SLACK) {
        looks.push({
          what: `its foot is at ${round(measured.lowest)} m, not 0`,
          fix: 'Move it so that it stands on y = 0. +y is up.',
        });
      }
      if (measured.longest > MAX_METRES) {
        looks.push({
          what: `it is ${round(measured.longest)} m on its longest side`,
          fix: 'One unit is one metre. Make it as big as the thing really is.',
        });
      }
    }
    if (!measured.aborted) lookAtNormals(json, bin.subarray(0, cap), looks);
    if (!astray) lookAtPictures(json, bin, opts, problems, looks);
    return { facts, looks, problems };
  } catch {
    problems.push(problem('it could not be read', 'Export the model as glTF binary (.glb) 2.0 with everything inside.'));
    return { facts, looks, problems };
  }
}

export function clean(bytes) {
  const parsed = parseGlb(bytes);
  if (!parsed.json) {
    return { bytes, removed: [], left: [{ what: 'the whole file', why: parsed.problems[0]?.what ?? "it can't be read" }] };
  }
  const json = JSON.parse(JSON.stringify(parsed.json));
  const removed = [];
  strip(json, removed, '');
  if (!removed.length) return { bytes, removed: [], left: [] };
  return { bytes: pack(json, parsed.binChunk), removed, left: [] };
}
