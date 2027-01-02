import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve, sep } from 'node:path';
import { addressInJson, brokenLine, twice } from './json.mjs';
import { say, showPath, told } from './say.mjs';
import { addressesIn, bytesHoldAddress, hasLink, hidden, signs } from './words.mjs';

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
const PREVIEW = new Set(['preview.jpg', 'preview.png']);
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
  '.glb': { file: 'glb.mjs', what: say(100) },
  '.png': { file: 'picture.mjs', what: say(101) },
  '.jpg': { file: 'picture.mjs', what: say(101) },
  '.wav': { file: 'sound.mjs', what: say(102) },
  '.mp3': { file: 'sound.mjs', what: say(102) },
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
  return name ? showPath(folder, name) : folder;
}

/** A folder as it is shown. The real one is only for the disk. */
function showFolder(folder) {
  return showPath(...String(folder).replaceAll('\\', '/').replace(/(?<=.)\/$/, '').split('/'));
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
    out.push(problem(where, say(103, field), say(104)));
    return out;
  }
  if (max != null && value.length > max * 2) {
    out.push(
      problem(
        where,
        say(105, field, max, max),
        say(106),
      ),
    );
    return out;
  }
  const n = signs(value);
  if (min != null && n < min) {
    out.push(
      problem(
        where,
        say(107, field, n, min),
        say(108),
      ),
    );
  }
  if (max != null && n > max) {
    out.push(
      problem(
        where,
        say(109, field, n, max),
        say(106),
      ),
    );
    return out;
  }
  if (value.includes('\n') || value.includes('\r')) {
    out.push(problem(where, say(110, field), say(111)));
  } else if (hidden(value).length) {
    out.push(
      problem(where, say(112, field), say(113)),
    );
  }
  if (!allowLink && hasLink(value)) {
    out.push(
      problem(
        where,
        say(114, field),
        say(115),
      ),
    );
  }
  return out;
}

/** `name` and `as` go into the credit line of somebody's game, so they can't look like the rest of that line. */
function checkCreditWords(where, field, value) {
  if (typeof value !== 'string' || value.length > 80) return [];
  if (!CREDIT_WORDS.test(value)) {
    return [problem(where, say(116, field), say(117))];
  }
  if (CREDIT_TAKEN.test(value.normalize('NFKC'))) {
    return [problem(where, say(118, field), say(119))];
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
    problems.push(problem(shown, say(120), say(121)));
    return { names, problems, listedNames };
  }
  listed.sort();
  for (const name of listed) {
    listedNames.push(name);
    const where = slash(shown, name);
    if (!insideFolder(root, name)) {
      problems.push(
        problem(where, say(122, showPath(name)), say(123)),
      );
      continue;
    }
    const path = join(root, name);
    const st = loadStat(path);
    if (!st) {
      problems.push(problem(where, say(124, showPath(name)), say(125)));
      continue;
    }
    if (st.isSymbolicLink()) {
      problems.push(
        problem(where, say(126, showPath(name)), say(127)),
      );
      continue;
    }
    if (st.isDirectory()) {
      problems.push(
        problem(where, say(128, showPath(name)), say(129)),
      );
      continue;
    }
    if (!st.isFile()) {
      problems.push(
        problem(where, say(130, showPath(name)), say(131)),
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
        say(132, showPath(id)),
        say(133),
      ),
    );
  }
}

/**
 * What stands in the samples of our guide for somebody else to fill in. Left standing it says nothing about the thing, and its maker would be nobody. A
 * name like "Mossy boulder" and a tag like "stone" may well be meant, so they are not here.
 */
const SAMPLE = {
  what: ['a boulder with moss on one side, knee high, for woods and hills.', 'the rain under the thunder'],
  maker: ['your-github-name', 'your-name', 'their name', 'their-name'],
  how: ['sculpted and painted by hand.'],
  page: ['https://example.com/the-page-that-says-so'],
};

/** The same for a field of an entry or of a part: `key` is its name there, `shown` how a message calls it. */
function checkSample(where, key, value, shown = key) {
  return typeof value === 'string' && SAMPLE[key].includes(value.trim().toLowerCase()) ? [problem(where, say(238, shown), shown === key ? say(239) : say(241))] : [];
}

function checkTextFields(where, entry, problems) {
  for (const key of ['what', 'maker', 'how']) problems.push(...checkSample(where, key, entry[key]));
  problems.push(...checkLine(where, 'name', entry.name, { min: 2, max: 40 }));
  if (typeof entry.name === 'string' && entry.name.length <= 80) {
    const bad = refusedName(entry.name);
    if (bad) {
      problems.push(
        problem(
          where,
          say(134, bad),
          say(135),
        ),
      );
    }
  }

  problems.push(...checkCreditWords(where, 'name', entry.name));

  if (typeof entry.kind !== 'string' || !KINDS.has(entry.kind)) {
    problems.push(
      problem(
        where,
        say(136),
        say(137),
      ),
    );
  }

  problems.push(...checkLine(where, 'what', entry.what, { min: 20, max: 200 }));

  problems.push(...checkLine(where, 'maker', entry.maker, { min: 1, max: 39 }));
  if (typeof entry.maker === 'string' && !MAKER_RE.test(entry.maker)) {
    problems.push(
      problem(
        where,
        say(138),
        say(139),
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
        say(140),
        say(141),
      ),
    );
  }

  if (typeof entry.ai !== 'string' || !AIS.has(entry.ai)) {
    problems.push(
      problem(
        where,
        say(142),
        say(143),
      ),
    );
  }

  problems.push(...checkLine(where, 'how', entry.how, { min: 10, max: 200 }));
}

function checkTags(where, tags, problems) {
  if (!Array.isArray(tags)) {
    problems.push(problem(where, say(144), say(145)));
    return;
  }
  if (tags.length < 1 || tags.length > 6) {
    problems.push(
      problem(
        where,
        say(146, tags.length),
        say(147),
      ),
    );
  }
  const seen = new Set();
  tags.slice(0, 6).forEach((tag, i) => {
    const field = `tags[${i + 1}]`;
    if (typeof tag !== 'string') {
      problems.push(problem(where, say(148, field), say(149)));
      return;
    }
    problems.push(...checkLine(where, field, tag, { min: 2, max: 20 }));
    if (!TAG_RE.test(tag)) {
      problems.push(
        problem(where, say(150, field), say(151)),
      );
    }
    if (seen.has(tag)) {
      problems.push(problem(where, say(152, field), say(153)));
    }
    seen.add(tag);
  });
}

function checkFrom(where, from, problems) {
  if (!Array.isArray(from)) {
    problems.push(problem(where, say(154), say(155)));
    return;
  }
  if (from.length > 5) {
    problems.push(
      problem(
        where,
        say(156, from.length),
        say(157),
      ),
    );
  }
  from.slice(0, 5).forEach((part, i) => {
    const item = `from[${i + 1}]`;
    if (part == null || typeof part !== 'object' || Array.isArray(part)) {
      problems.push(problem(where, say(158, item), say(159)));
      return;
    }
    const other = Object.keys(part).filter((key) => !FROM_FIELDS.includes(key)).length;
    if (other) problems.push(problem(where, say(162, item, other === 1 ? say(160) : say(161, other)), say(163)));
    for (const key of FROM_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(part, key)) {
        problems.push(problem(where, say(164, item, key), say(159)));
      }
    }
    for (const key of ['what', 'maker', 'page']) problems.push(...checkSample(where, key, part[key], `${item}.${key}`));
    problems.push(...checkLine(where, `${item}.what`, part.what, { min: 1, max: 80 }));
    problems.push(...checkLine(where, `${item}.maker`, part.maker, { min: 1, max: 60 }));
    if (part.licence !== 'CC0-1.0') {
      problems.push(
        problem(
          where,
          say(165, item),
          say(166),
        ),
      );
    }
    problems.push(...checkLine(where, `${item}.page`, part.page, { min: 1, max: 200, allowLink: true }));
    if (typeof part.page === 'string' && part.page.length <= 400 && !HTTPS_RE.test(part.page)) {
      problems.push(
        problem(
          where,
          say(167, item),
          say(168),
        ),
      );
    }
  });
}

function checkFilesField(where, files, kind, problems) {
  if (!Array.isArray(files)) {
    problems.push(problem(where, say(169), say(170)));
    return [];
  }
  if (files.length > MAX_FILES) {
    problems.push(
      problem(
        where,
        say(171, files.length, MAX_FILES),
        say(172),
      ),
    );
  }
  if (files.length < 1) {
    problems.push(problem(where, say(173), say(174)));
  }
  const seen = new Set();
  const wanted = [];
  // Each name costs a reading of its file, so nothing over the limit is looked at.
  files.slice(0, MAX_FILES).forEach((name, i) => {
    const field = `files[${i + 1}]`;
    if (typeof name !== 'string') {
      problems.push(problem(where, say(175, field), say(176)));
      return;
    }
    problems.push(...checkLine(where, field, name, { min: 1, max: 80 }));
    if (name === 'entry.json' || PREVIEW.has(name)) {
      problems.push(
        problem(where, say(177, field, showPath(name)), say(178)),
      );
      return;
    }
    if (!fileNameOk(name)) {
      problems.push(
        problem(
          where,
          say(122, field),
          say(179),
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
          say(180, showPath(name), kind),
          allowed.size === 1 ? say(181, [...allowed][0]) : say(181, [...allowed].reduce((a, b) => say(236, a, b))),
        ),
      );
    }
    if (!MODULE_FOR[ext]) {
      problems.push(
        problem(
          where,
          say(182, showPath(name)),
          say(183),
        ),
      );
    }
    if (seen.has(name)) {
      problems.push(problem(where, say(184, field, showPath(name)), say(185)));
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
    problems.push(problem(where, say(186, brokenLine(raw)), say(240)));
    return null;
  }
  if (data == null || typeof data !== 'object' || Array.isArray(data)) {
    problems.push(problem(where, say(188), say(187)));
    return null;
  }
  const again = twice(raw);
  if (again !== null) {
    problems.push(problem(where, say(190, TAKEN_FIELDS.has(again) || FROM_FIELDS.includes(again) ? say(189, again) : say(160)), say(191)));
  }
  // What a field is called is a word of the giver too, so it is only counted.
  const other = Object.keys(data).filter((key) => !TAKEN_FIELDS.has(key)).length;
  if (other) problems.push(problem(where, say(192, other === 1 ? say(160) : say(161, other)), say(193)));
  for (const key of FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) {
      problems.push(problem(where, say(194, key), say(195)));
    }
  }
  return data;
}

/**
 * What stands in a file besides the parts that show or play it, as the kinds of these parts: [] if every part of it was read. Any file by
 * itself, whatever else is wrong around it. Nobody reads what stands there, so nobody knows whether it holds a mail address.
 */
export async function besides(name, bytes, modules) {
  const spec = MODULE_FOR[extname(name).toLowerCase()], mod = spec && (await loadModule(spec.file, modules));
  if (!mod) return [say(196)];
  try {
    return mod.look(bytes, name, { kind: 'model', role: PREVIEW.has(name) ? 'preview' : 'thing' }).problems.filter((p) => !p.limit).map((p) => told(p.what));
  } catch { return [say(197)]; }
}

async function lookFile(disk, role, kind, opts, filesOut, problems, looks, unchecked, address) {
  const ext = extname(disk.name);
  const spec = MODULE_FOR[ext];
  if (!spec) {
    problems.push(
      problem(
        disk.where,
        say(182, showPath(disk.name)),
        say(183),
      ),
    );
    return;
  }
  // Size first: a huge file must not be read.
  if (disk.bytes > MAX_BYTES) {
    problems.push(
      problem(
        disk.where,
        say(198, mb(disk.bytes)),
        say(199),
      ),
    );
    if (role === 'thing') filesOut.push({ name: disk.name, bytes: disk.bytes });
    return;
  }
  let bytes;
  try {
    bytes = readFileSync(disk.path);
  } catch {
    problems.push(problem(disk.where, say(124, showPath(disk.name)), say(200)));
    return;
  }
  if (bytesHoldAddress(bytes)) address(disk.where, say(237));
  const hash = sha256(bytes);
  const rec = { name: disk.name, bytes: disk.bytes, sha256: hash };
  const mod = await loadModule(spec.file, opts.modules);
  if (!mod || typeof mod.look !== 'function') {
    unchecked.push({ name: disk.name, what: say(201, spec.what) });
    if (role === 'thing') filesOut.push(rec);
    return;
  }
  let result;
  try {
    result = mod.look(bytes, disk.name, { kind, role });
  } catch {
    unchecked.push({ name: disk.name, what: say(202, spec.what) });
    if (role === 'thing') filesOut.push(rec);
    return;
  }
  if (!result || typeof result !== 'object') {
    unchecked.push({ name: disk.name, what: say(201, spec.what) });
    if (role === 'thing') filesOut.push(rec);
    return;
  }
  const facts = result.facts && typeof result.facts === 'object' && !Array.isArray(result.facts) ? result.facts : {};
  // What a file says of itself is shown to people, and a mail address in it isn't.
  let holds = false;
  const heard = (words) => { if (addressesIn(String(words)).length) holds = true; return told(words); };
  for (const [k, v] of Object.entries(facts)) {
    if (k === 'name' || k === 'bytes' || k === 'sha256') continue;
    if (addressInJson(JSON.stringify(v) ?? '')) holds = true;
    else rec[k] = v;
  }
  // A file can be wrong in a hundred thousand places. The first ones say enough.
  const wrong = result.problems || [];
  for (const p of wrong.slice(0, MOST_PROBLEMS)) {
    problems.push(problem(disk.where, heard(p.what), p.fix ? told(p.fix) : say(203)));
  }
  if (wrong.length > MOST_PROBLEMS) {
    problems.push(problem(disk.where, say(204), say(205)));
  }
  for (const look of (result.looks || []).slice(0, MOST_PROBLEMS)) {
    looks.push({
      where: disk.where,
      what: heard(look.what),
      fix: told(look.fix),
    });
  }
  if (holds) address(disk.where, say(206));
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
    result.problems.push(problem(showFolder(folder), say(207), say(205)));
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
    problems.push(problem(where, what, say(208)));
  };
  const root = realRoot(folder, opts.cwd);
  const shown = showFolder(folder);

  const st = loadStat(root);
  if (!st) {
    problems.push(problem(shown, say(209), say(121)));
    return result;
  }
  if (st.isSymbolicLink()) {
    problems.push(problem(shown, say(210), say(211)));
    return result;
  }
  if (!st.isDirectory()) {
    problems.push(problem(shown, say(212), say(121)));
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
        say(213, mb(total)),
        say(214),
      ),
    );
  }

  for (const f of disk.names) {
    if (f.name.startsWith('.')) {
      problems.push(
        problem(f.where, say(182, showPath(f.name)), say(215)),
      );
    } else if (FORBIDDEN_FILE.has(f.name.toLowerCase())) {
      problems.push(
        problem(f.where, say(182, showPath(f.name)), say(131)),
      );
    }
  }

  let entry = null;
  const jsonWhere = jsonDisk ? jsonDisk.where : slash(shown, jsonName);
  if (!jsonDisk) {
    problems.push(problem(jsonWhere, say(216), say(217)));
  } else if (jsonDisk.bytes > MAX_JSON) {
    problems.push(
      problem(jsonWhere, say(218), say(219)),
    );
  } else {
    let bytes;
    let raw;
    try {
      bytes = readFileSync(jsonDisk.path);
      raw = bytes.toString('utf8').replace(/^\uFEFF/, '');
    } catch {
      problems.push(problem(jsonWhere, say(220), say(221)));
      return result;
    }
    if (addressInJson(bytes)) address(jsonWhere, say(222));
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
              say(223, showPath(name)),
              say(224),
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
              say(225, showPath(f.name)),
              say(226),
            ),
          );
        }
      }

      const kind = KINDS.has(entry.kind) ? entry.kind : null;
      if ((kind === 'model' || kind === 'picture') && previewDisks.length === 0) {
        problems.push(
          problem(
            shown,
            say(227, kind),
            say(228),
          ),
        );
      }
      if (previewDisks.length > 1) {
        problems.push(
          problem(shown, say(229), say(230)),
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
      what: say(231),
      removed: [],
      left: [],
    });
    return;
  }
  if (disk.bytes > MAX_BYTES) {
    reports.push({
      where: disk.where,
      what: say(198, mb(disk.bytes)),
      removed: [],
      left: [say(232)],
    });
    return;
  }
  const mod = await loadModule(spec.file, opts.modules);
  if (!mod || typeof mod.clean !== 'function') {
    reports.push({
      where: disk.where,
      unchecked: true,
      what: say(201, spec.what),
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
      what: say(124, showPath(disk.name)),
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
      what: say(233, spec.what),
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
      reports.push({ where: disk.where, unchecked: true, failed: say(234), removed: [], left: [] });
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
      what: say(209),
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
      what: say(213, mb(total)),
      removed: [],
      left: [say(235)],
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

