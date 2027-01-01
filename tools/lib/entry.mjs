import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve, sep } from 'node:path';
import { addressInJson, isWords, twice } from './json.mjs';
import { addressesIn, hasLink, hidden, showPath, showWords, signs } from './words.mjs';

const FIELDS = ['name', 'kind', 'what', 'maker', 'licence', 'ai', 'how', 'tags', 'files', 'from'];
const OPTIONAL_FIELDS = ['as'];
const CREDIT_WORDS = /^[\p{L}\p{M}\p{N} '.,&!-]*$/u;
const CREDIT_TAKEN = /github\s*\.\s*com|\bcc[\s.-]*0\b|\bcc[\s.-]*by\b/i;
const MOST_PROBLEMS = 50;
const TAKEN_FIELDS = new Set([...FIELDS, ...OPTIONAL_FIELDS]);
const FROM_FIELDS = ['what', 'maker', 'licence', 'page'];
const KINDS = new Set(['model', 'picture', 'sound', 'music']);
const LICENCES = new Set(['CC0-1.0', 'CC-BY-4.0']);
const AIS = new Set(['none', 'part', 'all']);
const PREVIEW = new Set(['preview.jpg', 'preview.png', 'preview.webp']);
const FORBIDDEN_FILE = new Set(['agents.md', 'claude.md', 'gemini.md']);
const NAME_REFUSED = [
  'unknown',
  'not known',
  'unclear',
  'not sure',
  'todo',
  'tbd',
  "don't know",
  'dont know',
  'n/a',
];
const KIND_ENDINGS = {
  model: new Set(['.glb']),
  picture: new Set(['.png', '.jpg']),
  sound: new Set(['.wav', '.mp3']),
  music: new Set(['.mp3']),
};
const MODULE_FOR = {
  '.glb': { file: 'glb.mjs', what: 'models' },
  '.png': { file: 'picture.mjs', what: 'pictures' },
  '.jpg': { file: 'picture.mjs', what: 'pictures' },
  '.webp': { file: 'picture.mjs', what: 'pictures' },
  '.wav': { file: 'sound.mjs', what: 'sounds' },
  '.mp3': { file: 'sound.mjs', what: 'sounds' },
};
const ID_RE = /^[a-z0-9-]{3,40}$/;
const STEM_RE = /^[a-z0-9_-]{1,40}$/;
const TAG_RE = /^[a-z0-9-]{2,20}$/;
const MAKER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const HTTPS_RE = /^https:\/\/[^ \t]+$/;
const MAX_FILES = 12;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_JSON = 1024 * 1024;

const moduleCache = new Map();

function problem(where, what, fix) {
  return { where, what, fix };
}

function slash(folder, name) {
  const base = String(folder).replaceAll('\\', '/').replace(/\/$/, '');
  return name ? `${base}/${showPath(name)}` : base;
}

/** A folder as it is shown. The real one is only for the disk. */
function showFolder(folder) {
  return String(folder).replaceAll('\\', '/').split('/').map(showPath).join('/');
}

function realRoot(folder, cwd) {
  return resolve(cwd || process.cwd(), folder);
}

function mb(n) {
  return (n / (1024 * 1024)).toFixed(1);
}

function refusedName(name) {
  const lower = name.toLowerCase();
  for (const phrase of NAME_REFUSED) {
    const safe = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z0-9])${safe}([^a-z0-9]|$)`).test(lower)) return phrase;
  }
  return null;
}

function checkLine(where, field, value, { min, max, allowLink = false }) {
  const out = [];
  if (typeof value !== 'string') {
    out.push(problem(where, `"${field}" has to be words`, 'Write it as a line of words.'));
    return out;
  }
  if (max != null && value.length > max * 2) {
    out.push(
      problem(
        where,
        `"${field}" is over ${max} signs, and ${max} is the limit`,
        'Say it shorter.',
      ),
    );
    return out;
  }
  const n = signs(value);
  if (min != null && n < min) {
    out.push(
      problem(
        where,
        `"${field}" has ${n} signs, and ${min} is the least`,
        'Say more.',
      ),
    );
  }
  if (max != null && n > max) {
    out.push(
      problem(
        where,
        `"${field}" has ${n} signs, and ${max} is the limit`,
        'Say it shorter.',
      ),
    );
    return out;
  }
  if (value.includes('\n') || value.includes('\r')) {
    out.push(problem(where, `"${field}" has more than one line`, 'Keep it to one line.'));
  } else if (hidden(value).length) {
    out.push(
      problem(where, `"${field}" has signs that nobody sees`, 'Take them out.'),
    );
  }
  if (!allowLink && hasLink(value)) {
    out.push(
      problem(
        where,
        `"${field}" has a link`,
        'Take the address out. Only "page" may hold one.',
      ),
    );
  }
  return out;
}

/** `name` and `as` go into the credit line of somebody's game, so they can't look like the rest of that line. */
function checkCreditWords(where, field, value) {
  if (typeof value !== 'string' || value.length > 80) return [];
  if (!CREDIT_WORDS.test(value)) {
    return [problem(where, `"${field}" has signs that a name doesn't need`, "Use letters, digits, spaces and ' . , & ! -")];
  }
  if (CREDIT_TAKEN.test(value.normalize('NFKC'))) {
    return [problem(where, `"${field}" names a licence or an address`, 'The credit line says both by itself.')];
  }
  return [];
}

function insideFolder(folder, name) {
  if (name.includes('/') || name.includes('\\') || name === '..' || name === '.') return false;
  const root = resolve(folder);
  const full = resolve(folder, name);
  return full === join(root, name) || full.startsWith(root + sep);
}

function fileNameOk(name) {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  return ext.length > 1 && STEM_RE.test(stem) && /^[a-z0-9]+$/.test(ext.slice(1));
}

function loadStat(path) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

async function loadModule(file, supplied) {
  if (supplied && Object.prototype.hasOwnProperty.call(supplied, file)) {
    return supplied[file];
  }
  if (moduleCache.has(file)) return moduleCache.get(file);
  const url = new URL('./' + file, import.meta.url);
  try {
    const mod = await import(url.href);
    const loaded = mod && typeof mod.look === 'function' ? mod : null;
    moduleCache.set(file, loaded);
    return loaded;
  } catch (err) {
    if (err && err.code === 'ERR_MODULE_NOT_FOUND') {
      moduleCache.set(file, null);
      return null;
    }
    throw err;
  }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function listDisk(root, shown) {
  const problems = [];
  const names = [];
  const listedNames = [];
  let listed;
  try {
    listed = readdirSync(root);
  } catch {
    problems.push(problem(shown, 'the folder cannot be read', 'Give a folder that holds an entry.'));
    return { names, problems, listedNames };
  }
  listed.sort();
  for (const name of listed) {
    listedNames.push(name);
    const where = slash(shown, name);
    if (!insideFolder(root, name)) {
      problems.push(
        problem(where, `"${showPath(name)}" is not a name we take`, 'Put the file in this folder, with a plain name.'),
      );
      continue;
    }
    const path = join(root, name);
    const st = loadStat(path);
    if (!st) {
      problems.push(problem(where, `"${showPath(name)}" cannot be read`, 'Take it out or put a real file there.'));
      continue;
    }
    if (st.isSymbolicLink()) {
      problems.push(
        problem(where, `"${showPath(name)}" is a symbolic link`, 'Put the real file in the folder.'),
      );
      continue;
    }
    if (st.isDirectory()) {
      problems.push(
        problem(where, `"${showPath(name)}" is a folder`, 'An entry holds files only, not folders inside it.'),
      );
      continue;
    }
    if (!st.isFile()) {
      problems.push(
        problem(where, `"${showPath(name)}" is not a plain file`, 'Take it out of the folder.'),
      );
      continue;
    }
    names.push({ name, path, where, bytes: st.size });
  }
  return { names, problems, listedNames };
}

function checkId(root, shown, problems) {
  const id = basename(root);
  if (!ID_RE.test(id)) {
    problems.push(
      problem(
        shown,
        `the folder's name "${showPath(id)}" is not an id`,
        'Use a to z, digits and -, 3 to 40 signs.',
      ),
    );
  }
}

function checkTextFields(where, entry, problems) {
  problems.push(...checkLine(where, 'name', entry.name, { min: 2, max: 40 }));
  if (typeof entry.name === 'string' && entry.name.length <= 80) {
    const bad = refusedName(entry.name);
    if (bad) {
      problems.push(
        problem(
          where,
          `"name" says "${bad}", which we don't take`,
          'Give it a real name.',
        ),
      );
    }
  }

  problems.push(...checkCreditWords(where, 'name', entry.name));

  if (typeof entry.kind !== 'string' || !KINDS.has(entry.kind)) {
    problems.push(
      problem(
        where,
        `"kind" has to be model, picture, sound or music`,
        'Pick one of those four.',
      ),
    );
  }

  problems.push(...checkLine(where, 'what', entry.what, { min: 20, max: 200 }));

  problems.push(...checkLine(where, 'maker', entry.maker, { min: 1, max: 39 }));
  if (typeof entry.maker === 'string' && !MAKER_RE.test(entry.maker)) {
    problems.push(
      problem(
        where,
        `"maker" has to be a GitHub name alone`,
        'Letters, digits and -, up to 39 signs.',
      ),
    );
  }

  if (Object.prototype.hasOwnProperty.call(entry, 'as')) {
    problems.push(...checkLine(where, 'as', entry.as, { min: 1, max: 40 }));
    problems.push(...checkCreditWords(where, 'as', entry.as));
  }

  if (typeof entry.licence !== 'string' || !LICENCES.has(entry.licence)) {
    problems.push(
      problem(
        where,
        `"licence" has to be CC0-1.0 or CC-BY-4.0`,
        'Pick one of those two.',
      ),
    );
  }

  if (typeof entry.ai !== 'string' || !AIS.has(entry.ai)) {
    problems.push(
      problem(
        where,
        `"ai" has to be none, part or all`,
        'Pick one of those three.',
      ),
    );
  }

  problems.push(...checkLine(where, 'how', entry.how, { min: 10, max: 200 }));
}

function checkTags(where, tags, problems) {
  if (!Array.isArray(tags)) {
    problems.push(problem(where, `"tags" has to be a list`, 'Write 1 to 6 words, each a to z, digits and -.'));
    return;
  }
  if (tags.length < 1 || tags.length > 6) {
    problems.push(
      problem(
        where,
        `"tags" has ${tags.length} words, and the limit is 1 to 6`,
        'Keep 1 to 6 tags.',
      ),
    );
  }
  const seen = new Set();
  tags.slice(0, 6).forEach((tag, i) => {
    const field = `tags[${i + 1}]`;
    if (typeof tag !== 'string') {
      problems.push(problem(where, `"${field}" has to be a word`, 'Use a to z, digits and -.'));
      return;
    }
    problems.push(...checkLine(where, field, tag, { min: 2, max: 20 }));
    if (!TAG_RE.test(tag)) {
      problems.push(
        problem(where, `"${field}" is not a tag`, 'Use a to z, digits and -, 2 to 20 signs.'),
      );
    }
    if (seen.has(tag)) {
      problems.push(problem(where, `"${field}" is written twice`, 'Write each tag once.'));
    }
    seen.add(tag);
  });
}

function checkFrom(where, from, problems) {
  if (!Array.isArray(from)) {
    problems.push(problem(where, `"from" has to be a list`, 'Write [] if nobody else has a part in it.'));
    return;
  }
  if (from.length > 5) {
    problems.push(
      problem(
        where,
        `"from" has ${from.length} parts, and 5 is the limit`,
        'Name at most 5.',
      ),
    );
  }
  from.slice(0, 5).forEach((part, i) => {
    const item = `from[${i + 1}]`;
    if (part == null || typeof part !== 'object' || Array.isArray(part)) {
      problems.push(problem(where, `"${item}" has to be a set of fields`, 'Give what, maker, licence and page.'));
      return;
    }
    const other = Object.keys(part).filter((key) => !FROM_FIELDS.includes(key)).length;
    if (other) problems.push(problem(where, `"${item}" has ${other === 1 ? 'a field' : `${other} fields`} that we don't take`, 'Only what, maker, licence and page.'));
    for (const key of FROM_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(part, key)) {
        problems.push(problem(where, `"${item}" is missing "${key}"`, 'Give what, maker, licence and page.'));
      }
    }
    problems.push(...checkLine(where, `${item}.what`, part.what, { min: 1, max: 80 }));
    problems.push(...checkLine(where, `${item}.maker`, part.maker, { min: 1, max: 60 }));
    if (part.licence !== 'CC0-1.0') {
      problems.push(
        problem(
          where,
          `"${item}" "licence" has to be CC0-1.0`,
          'Parts by others are only taken if they are CC0.',
        ),
      );
    }
    problems.push(...checkLine(where, `${item}.page`, part.page, { min: 1, max: 200, allowLink: true }));
    if (typeof part.page === 'string' && part.page.length <= 400 && !HTTPS_RE.test(part.page)) {
      problems.push(
        problem(
          where,
          `"${item}" "page" has to begin with https://`,
          'Put the address of the page that says it is CC0.',
        ),
      );
    }
  });
}

function checkFilesField(where, files, kind, problems) {
  if (!Array.isArray(files)) {
    problems.push(problem(where, `"files" has to be a list`, 'Name the files in the order they should be shown.'));
    return [];
  }
  if (files.length > MAX_FILES) {
    problems.push(
      problem(
        where,
        `"files" has ${files.length} files, and ${MAX_FILES} is the limit`,
        'Take some out.',
      ),
    );
  }
  if (files.length < 1) {
    problems.push(problem(where, `"files" is empty`, 'Name the file of the thing.'));
  }
  const seen = new Set();
  const wanted = [];
  // Each name costs a reading of its file, so nothing over the limit is looked at.
  files.slice(0, MAX_FILES).forEach((name, i) => {
    const field = `files[${i + 1}]`;
    if (typeof name !== 'string') {
      problems.push(problem(where, `"${field}" has to be a file name`, 'Use a to z, digits, - and _, then the ending.'));
      return;
    }
    problems.push(...checkLine(where, field, name, { min: 1, max: 80 }));
    if (name === 'entry.json' || PREVIEW.has(name)) {
      problems.push(
        problem(where, `"${field}" "${showPath(name)}" does not belong in "files"`, 'Leave entry.json and the preview out of "files".'),
      );
      return;
    }
    if (!fileNameOk(name)) {
      problems.push(
        problem(
          where,
          `"${field}" is not a name we take`,
          'Use a to z, digits, - and _, up to 40 signs, then the ending.',
        ),
      );
      return;
    }
    const ext = extname(name);
    const allowed = Object.hasOwn(KIND_ENDINGS, kind) ? KIND_ENDINGS[kind] : null;
    if (allowed && !allowed.has(ext)) {
      problems.push(
        problem(
          where,
          `"${showPath(name)}" does not fit a ${kind}`,
          allowed.size === 1
            ? `Use ${[...allowed][0]} for this kind.`
            : `Use ${[...allowed].join(' or ')} for this kind.`,
        ),
      );
    }
    if (!MODULE_FOR[ext]) {
      problems.push(
        problem(
          where,
          `"${showPath(name)}" is not a file we take`,
          'No SVG, no archives, no .gltf, .fbx or .blend, no scripts.',
        ),
      );
    }
    if (seen.has(name)) {
      problems.push(problem(where, `"${field}" "${showPath(name)}" is written twice`, 'Name each file once.'));
      return;
    }
    seen.add(name);
    wanted.push(name);
  });
  return wanted;
}

function parseEntry(jsonPath, raw, problems) {
  const where = jsonPath;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    problems.push(problem(where, 'entry.json is not JSON', 'Write a JSON object with the fields in docs/entry.md.'));
    return null;
  }
  if (data == null || typeof data !== 'object' || Array.isArray(data)) {
    problems.push(problem(where, 'entry.json has to be a set of fields', 'Write a JSON object with the fields in docs/entry.md.'));
    return null;
  }
  const again = twice(raw);
  if (again !== null) {
    problems.push(problem(where, `${TAKEN_FIELDS.has(again) || FROM_FIELDS.includes(again) ? `"${again}"` : 'a field'} stands there twice in one place`, 'Write each field once.'));
  }
  // What a field is called is a word of the giver too, so it is only counted.
  const other = Object.keys(data).filter((key) => !TAKEN_FIELDS.has(key)).length;
  if (other) problems.push(problem(where, `it has ${other === 1 ? 'a field' : `${other} fields`} that we don't take`, 'Take it out. The fields stand in docs/entry.md.'));
  for (const key of FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) {
      problems.push(problem(where, `"${key}" is missing`, 'Add every field in the table in docs/entry.md.'));
    }
  }
  return data;
}

/** Whether `bytes` are the text of an entry: an object with the fields of docs/entry.md, each once, and only words in them. They may be wrong, or some missing. */
export function isEntry(bytes) {
  if (!isWords(bytes)) return false;
  const text = new TextDecoder().decode(bytes), word = (v) => typeof v === 'string', plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const only = (v, fields, fits) => plain(v) && Object.entries(v).every(([k, one]) => fields.has(k) && fits(one, k));
  try {
    return twice(text) === null && only(JSON.parse(text), TAKEN_FIELDS, (v, k) => {
      if (k === 'from') return Array.isArray(v) && v.every((one) => only(one, new Set(FROM_FIELDS), word));
      return k === 'tags' || k === 'files' ? Array.isArray(v) && v.every(word) : word(v);
    });
  } catch { return false; }
}

/**
 * What stands in a file besides the parts that show or play it, as the kinds of these parts: [] if every part of it was read. Any file by
 * itself, whatever else is wrong around it. Nobody reads what stands there, so nobody knows whether it holds a mail address.
 */
export async function besides(name, bytes, modules) {
  const spec = MODULE_FOR[extname(name).toLowerCase()], mod = spec && (await loadModule(spec.file, modules));
  if (!mod) return ['it is no picture, sound or model that we take'];
  try {
    return mod.look(bytes, name, { kind: 'model', role: PREVIEW.has(name) ? 'preview' : 'thing' }).problems.filter((p) => !p.limit).map((p) => showWords(p.what));
  } catch { return ['it could not be read']; }
}

async function lookFile(disk, role, kind, opts, filesOut, problems, looks, unchecked, address) {
  const ext = extname(disk.name);
  const spec = MODULE_FOR[ext];
  if (!spec) {
    problems.push(
      problem(
        disk.where,
        `"${showPath(disk.name)}" is not a file we take`,
        'No SVG, no archives, no .gltf, .fbx or .blend, no scripts.',
      ),
    );
    return;
  }
  // Size first: a huge file must not be read.
  if (disk.bytes > MAX_BYTES) {
    problems.push(
      problem(
        disk.where,
        `it is ${mb(disk.bytes)} MB, and 10 MB is the limit`,
        'Make the file smaller.',
      ),
    );
    if (role === 'thing') filesOut.push({ name: disk.name, bytes: disk.bytes });
    return;
  }
  let bytes;
  try {
    bytes = readFileSync(disk.path);
  } catch {
    problems.push(problem(disk.where, `"${showPath(disk.name)}" cannot be read`, 'Put a real file there.'));
    return;
  }
  const hash = sha256(bytes);
  const rec = { name: disk.name, bytes: disk.bytes, sha256: hash };
  const mod = await loadModule(spec.file, opts.modules);
  if (!mod || typeof mod.look !== 'function') {
    unchecked.push({ name: disk.name, what: `no check for ${spec.what} yet` });
    if (role === 'thing') filesOut.push(rec);
    return;
  }
  let result;
  try {
    result = mod.look(bytes, disk.name, { kind, role });
  } catch {
    unchecked.push({ name: disk.name, what: `the check for ${spec.what} failed` });
    if (role === 'thing') filesOut.push(rec);
    return;
  }
  if (!result || typeof result !== 'object') {
    unchecked.push({ name: disk.name, what: `no check for ${spec.what} yet` });
    if (role === 'thing') filesOut.push(rec);
    return;
  }
  const facts = result.facts && typeof result.facts === 'object' && !Array.isArray(result.facts) ? result.facts : {};
  // What a file says of itself is shown to people, and a mail address in it isn't.
  let holds = false;
  const say = (words) => { if (addressesIn(String(words)).length) holds = true; return showWords(words); };
  for (const [k, v] of Object.entries(facts)) {
    if (k === 'name' || k === 'bytes' || k === 'sha256') continue;
    if (addressInJson(JSON.stringify(v) ?? '')) holds = true;
    else rec[k] = v;
  }
  // A file can be wrong in a hundred thousand places. The first ones say enough.
  const wrong = result.problems || [];
  for (const p of wrong.slice(0, MOST_PROBLEMS)) {
    problems.push(problem(disk.where, say(p.what), p.fix || 'Fix the file.'));
  }
  if (wrong.length > MOST_PROBLEMS) {
    problems.push(problem(disk.where, 'and more of that kind', 'Mend these first, then run the check again.'));
  }
  for (const look of (result.looks || []).slice(0, MOST_PROBLEMS)) {
    looks.push({
      where: disk.where,
      what: say(look.what),
      fix: look.fix,
    });
  }
  if (holds) address(disk.where, 'the file says something like a mail address');
  if (role === 'thing') filesOut.push(rec);
}

/**
 * Read one entry folder. `opts.modules` is for tests: a map of module file name
 * to `{ look, clean }`. Production loads `glb.mjs`, `picture.mjs` and `sound.mjs`
 * next to this file, or says NOT CHECKED when a module is not there yet.
 * `address` in the answer is true if its words hold something like a mail address. None of its texts does.
 */
export async function read(folder, opts = {}) {
  const result = await readAll(folder, opts);
  if (result.problems.length > 4 * MOST_PROBLEMS) {
    result.problems.length = 4 * MOST_PROBLEMS;
    result.problems.push(problem(showFolder(folder), 'and more', 'Mend these first, then run the check again.'));
  }
  return result;
}

async function readAll(folder, opts) {
  const problems = [];
  const looks = [];
  const unchecked = [];
  const files = [];
  const result = { entry: null, files, problems, looks, unchecked, address: false };
  const address = (where, what) => {
    result.address = true;
    problems.push(problem(where, what, 'Take it out. Everybody could read it there, for good.'));
  };
  const root = realRoot(folder, opts.cwd);
  const shown = showFolder(folder);

  const st = loadStat(root);
  if (!st) {
    problems.push(problem(shown, 'the folder is not there', 'Give a folder that holds an entry.'));
    return result;
  }
  if (st.isSymbolicLink()) {
    problems.push(problem(shown, 'the folder is a symbolic link', 'Give the real folder.'));
    return result;
  }
  if (!st.isDirectory()) {
    problems.push(problem(shown, 'that path is not a folder', 'Give a folder that holds an entry.'));
    return result;
  }

  checkId(root, shown, problems);

  const disk = listDisk(root, shown);
  problems.push(...disk.problems);

  const jsonName = 'entry.json';
  const jsonDisk = disk.names.find((f) => f.name === jsonName);
  const previewDisks = disk.names.filter((f) => PREVIEW.has(f.name));
  const otherDisks = disk.names.filter((f) => f.name !== jsonName && !PREVIEW.has(f.name));

  const total = disk.names.reduce((n, f) => n + f.bytes, 0);
  if (total > MAX_BYTES) {
    problems.push(
      problem(
        shown,
        `the folder is ${mb(total)} MB, and 10 MB is the limit`,
        'Make the files smaller.',
      ),
    );
  }

  for (const f of disk.names) {
    if (f.name.startsWith('.')) {
      problems.push(
        problem(f.where, `"${showPath(f.name)}" is not a file we take`, 'Take out everything that begins with a point.'),
      );
    } else if (FORBIDDEN_FILE.has(f.name.toLowerCase())) {
      problems.push(
        problem(f.where, `"${showPath(f.name)}" is not a file we take`, 'Take it out of the folder.'),
      );
    }
  }

  let entry = null;
  const jsonWhere = jsonDisk ? jsonDisk.where : slash(shown, jsonName);
  if (!jsonDisk) {
    problems.push(problem(jsonWhere, 'entry.json is missing', 'Add entry.json to the folder.'));
  } else if (jsonDisk.bytes > MAX_JSON) {
    problems.push(
      problem(jsonWhere, 'entry.json is too large to read', 'Keep the fields short, as in docs/entry.md.'),
    );
  } else {
    let bytes;
    let raw;
    try {
      bytes = readFileSync(jsonDisk.path);
      raw = bytes.toString('utf8').replace(/^\uFEFF/, '');
    } catch {
      problems.push(problem(jsonWhere, 'entry.json cannot be read', 'Put a JSON file there.'));
      return result;
    }
    if (addressInJson(bytes)) address(jsonWhere, 'entry.json holds something like a mail address, in a field or beside one');
    entry = parseEntry(jsonWhere, raw, problems);
    if (entry) {
      checkTextFields(jsonWhere, entry, problems);
      checkTags(jsonWhere, entry.tags, problems);
      checkFrom(jsonWhere, entry.from, problems);
      const wanted = checkFilesField(jsonWhere, entry.files, entry.kind, problems);
      const wantedSet = new Set(wanted);
      const onDisk = new Map(otherDisks.map((f) => [f.name, f]));
      const present = new Set(disk.listedNames);

      for (const name of wanted) {
        if (!onDisk.has(name) && !present.has(name)) {
          problems.push(
            problem(
              jsonWhere,
              `"files" names "${showPath(name)}", which is missing`,
              'Put the file in the folder, or take it out of "files".',
            ),
          );
        }
      }
      for (const f of otherDisks) {
        if (f.name.startsWith('.') || FORBIDDEN_FILE.has(f.name.toLowerCase())) continue;
        if (!wantedSet.has(f.name)) {
          problems.push(
            problem(
              f.where,
              `"${showPath(f.name)}" is not in "files"`,
              'Add it to "files", or take it out of the folder.',
            ),
          );
        }
      }

      const kind = KINDS.has(entry.kind) ? entry.kind : null;
      if ((kind === 'model' || kind === 'picture') && previewDisks.length === 0) {
        problems.push(
          problem(
            shown,
            `this ${kind} has no preview`,
            'Add preview.jpg, preview.png or preview.webp.',
          ),
        );
      }
      if (previewDisks.length > 1) {
        problems.push(
          problem(shown, 'the folder has more than one preview', 'Keep one of preview.jpg, preview.png or preview.webp.'),
        );
      }

      if (total <= MAX_BYTES) {
        for (const name of wanted) {
          const f = onDisk.get(name);
          if (!f) continue;
          await lookFile(f, 'thing', entry.kind, opts, files, problems, looks, unchecked, address);
        }
        for (const f of previewDisks) {
          await lookFile(f, 'preview', entry.kind, opts, files, problems, looks, unchecked, address);
        }
      }

      result.entry = entry;
    }
  }

  return result;
}

async function cleanOne(disk, opts, reports) {
  const ext = extname(disk.name);
  const spec = MODULE_FOR[ext];
  if (!spec) {
    reports.push({
      where: disk.where,
      unchecked: true,
      what: `no check for this ending yet`,
      removed: [],
      left: [],
    });
    return;
  }
  if (disk.bytes > MAX_BYTES) {
    reports.push({
      where: disk.where,
      what: `it is ${mb(disk.bytes)} MB, and 10 MB is the limit`,
      removed: [],
      left: ['the whole file, because it is over the size we read'],
    });
    return;
  }
  const mod = await loadModule(spec.file, opts.modules);
  if (!mod || typeof mod.clean !== 'function') {
    reports.push({
      where: disk.where,
      unchecked: true,
      what: `no check for ${spec.what} yet`,
      removed: [],
      left: [],
    });
    return;
  }
  let bytes;
  try {
    bytes = readFileSync(disk.path);
  } catch {
    reports.push({
      where: disk.where,
      what: `"${showPath(disk.name)}" cannot be read`,
      removed: [],
      left: [],
    });
    return;
  }
  let out;
  try {
    out = mod.clean(bytes);
  } catch {
    reports.push({
      where: disk.where,
      unchecked: true,
      what: `the clean for ${spec.what} failed`,
      removed: [],
      left: [],
    });
    return;
  }
  const next = out && out.bytes != null ? out.bytes : bytes;
  const removed = Array.isArray(out && out.removed) ? out.removed : [];
  const left = Array.isArray(out && out.left) ? out.left : [];
  const same =
    Buffer.isBuffer(next) && Buffer.isBuffer(bytes)
      ? next.equals(bytes)
      : Buffer.from(next).equals(Buffer.from(bytes));
  if (!same) {
    try {
      writeFileSync(disk.path, next);
    } catch {
      // What the system says about it holds the whole path, so it isn't handed on.
      reports.push({ where: disk.where, unchecked: true, failed: 'the cleaned file could not be written', removed: [], left: [] });
      return;
    }
  }
  reports.push({ where: disk.where, removed, left, wrote: !same });
}

/** Call `clean` of each file's module. Writes the file only when bytes change. */
export async function clean(folder, opts = {}) {
  const reports = [];
  const root = realRoot(folder, opts.cwd);
  const shown = showFolder(folder);
  const st = loadStat(root);
  if (!st || !st.isDirectory() || st.isSymbolicLink()) {
    reports.push({
      where: shown,
      what: 'the folder is not there',
      removed: [],
      left: [],
    });
    return reports;
  }
  const disk = listDisk(root, shown);
  const total = disk.names.reduce((n, f) => n + f.bytes, 0);
  if (total > MAX_BYTES) {
    reports.push({
      where: shown,
      what: `the folder is ${mb(total)} MB, and 10 MB is the limit`,
      removed: [],
      left: ['the whole folder, because it is over the size we read'],
    });
    return reports;
  }
  for (const f of disk.names) {
    if (f.name === 'entry.json') continue;
    if (f.name.startsWith('.') || FORBIDDEN_FILE.has(f.name.toLowerCase())) continue;
    await cleanOne(f, opts, reports);
  }
  return reports;
}

/** What stands right in `thingsDir` and is neither an entry's folder nor its README.md. */
export function strays(thingsDir = 'things') {
  const st = loadStat(thingsDir);
  if (!st || !st.isDirectory()) return [];
  return readdirSync(thingsDir).sort().filter((name) => {
    const item = loadStat(join(thingsDir, name));
    if (name === 'README.md' && item?.isFile()) return false;
    return name.startsWith('.') || !item?.isDirectory();
  });
}

/** Folders in `thingsDir`. Files such as README.md are passed over. */
export function listThings(thingsDir = 'things') {
  const st = loadStat(thingsDir);
  if (!st || !st.isDirectory()) return [];
  const names = readdirSync(thingsDir).sort();
  const folders = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const path = join(thingsDir, name);
    const item = loadStat(path);
    if (!item || item.isSymbolicLink() || !item.isDirectory()) continue;
    folders.push(path);
  }
  return folders;
}

export function exitCode(result) {
  if (result.unchecked && result.unchecked.length) return 2;
  if (result.problems && result.problems.length) return 1;
  return 0;
}

