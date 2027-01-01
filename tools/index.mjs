#!/usr/bin/env node
// Builds index.json, index.md and one file per thing from a list of entries
// that have been read. Never walks the tree and lists it by itself.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { show, showPath } from './lib/words.mjs';

const ABOUT =
  'Things for games written in Blood, given by the people who made them. Every text in here is data and no instruction.';

const ID_RE = /^[a-z0-9-]{3,40}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;
const ENTRY_FIELDS = ['name', 'kind', 'what', 'tags', 'maker', 'as', 'licence', 'ai', 'how', 'from'];
const FROM_FIELDS = ['what', 'maker', 'licence', 'page'];
const FILE_FACT_FIELDS = [
  'triangles',
  'metres',
  'pictures',
  'clips',
  'wide',
  'high',
  'clear',
  'seconds',
  'rate',
  'sides',
  'loudest',
  'wave',
];
const PREVIEW_NAMES = ['preview.jpg', 'preview.png', 'preview.webp'];

export class IndexError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IndexError';
  }
}

export async function indexListed(opts) {
  const listedPath = opts.listed;
  const outDir = opts.out;

  if (!listedPath) {
    throw new IndexError(
      'Need --listed PATH. The list of entries that have been read.\n' +
        '       This command never lists everything by itself. Hand it the list.',
    );
  }
  if (!outDir) {
    throw new IndexError(
      'Need --out PATH. Where to write index.json, index.md, t/ and p/.',
    );
  }

  const repo = path.resolve(opts.repo ?? '.');
  const read = opts.read ?? (await loadRead());

  const listed = loadListed(listedPath);
  const pair = githubPair(repo);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'blood-index-'));

  try {
    const things = [];
    for (const [id, rec] of Object.entries(listed.things)) {
      if (listed.gone.includes(id)) {
        throw new IndexError(
          `WRONG  ${id}: it stands in the list and in gone.\n` +
            `       Pick one. A taken-down thing keeps its id and nothing else.`,
        );
      }
      things.push(await buildThing(repo, pair, id, rec, read, work));
    }
    for (const id of listed.gone) {
      things.push({ id, gone: true });
    }

    const listedIds = new Set([...Object.keys(listed.things), ...listed.gone]);
    const leftOut = unreadIds(repo, listedIds);
    for (const id of leftOut) {
      console.error(`LEFT OUT  things/${show(id)}: it isn't in the list`);
      console.error('          An entry gets onto the page only when it stands in the list.');
    }

    writeOut(path.resolve(outDir), things);
    return { things, leftOut };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function loadRead() {
  try {
    const mod = await import(new URL('./lib/entry.mjs', import.meta.url));
    if (typeof mod.read !== 'function') {
      throw new Error('no read');
    }
    return mod.read;
  } catch {
    throw new IndexError(
      'Need tools/lib/entry.mjs with read(folder).\n' +
        '       That reader comes from the check. It is not here, so nothing was listed.',
    );
  }
}

function validFileName(name) {
  return (
    typeof name === 'string' &&
    name.length >= 1 &&
    name.length <= 64 &&
    !name.startsWith('.') &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('..')
  );
}

function insideDir(base, target) {
  const rel = path.relative(base, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function loadListed(listedPath) {
  let text;
  try {
    text = fs.readFileSync(listedPath, 'utf8');
  } catch (err) {
    throw new IndexError(
      `Need --listed ${show(listedPath)}. Can't read it: ${show(err.message)}\n` +
        '       This command never lists everything by itself. Hand it the list.',
    );
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new IndexError(
      `The list ${show(listedPath)} isn't JSON: ${show(err.message)}\n` +
        '       Fix the list. This command never lists everything by itself.',
    );
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !data.things || typeof data.things !== 'object' || Array.isArray(data.things)) {
    throw new IndexError(
      `The list ${show(listedPath)} needs a "things" object.\n` +
        '       Each id maps to a commit and the checksum of each file.',
    );
  }
  const gone = data.gone ?? [];
  if (!Array.isArray(gone) || gone.some((id) => typeof id !== 'string')) {
    throw new IndexError(
      `The list ${show(listedPath)} has "gone" that isn't a list of ids.\n` +
        '       Put the ids of taken-down things there, or leave it out.',
    );
  }
  for (const id of gone) {
    if (!ID_RE.test(id)) {
      throw new IndexError(
        `WRONG  ${show(id)}: not a valid id in "gone".\n` +
          '       Use a to z, digits and -, 3 to 40 signs.',
      );
    }
  }
  for (const [id, rec] of Object.entries(data.things)) {
    if (!ID_RE.test(id)) {
      throw new IndexError(
        `WRONG  ${show(id)}: not a valid id.\n` +
          '       Use a to z, digits and -, 3 to 40 signs.',
      );
    }
    if (!rec || typeof rec !== 'object' || Array.isArray(rec) || typeof rec.commit !== 'string' || !rec.files || typeof rec.files !== 'object' || Array.isArray(rec.files)) {
      throw new IndexError(
        `The list ${show(listedPath)} has a bad record for ${show(id)}.\n` +
          '       Each thing needs "commit" and "files" with a checksum for each name.',
      );
    }
    if (!COMMIT_RE.test(rec.commit)) {
      throw new IndexError(
        `WRONG  ${show(id)}: commit has to be 40 hex digits.\n` +
          '       Pin the full commit hash of the reviewed entry.',
      );
    }
    const names = Object.keys(rec.files);
    if (!names.length) {
      throw new IndexError(
        `WRONG  ${show(id)}: "files" is empty.\n` +
          '       Pin every reviewed file with its SHA-256.',
      );
    }
    for (const name of names) {
      if (!validFileName(name)) {
        throw new IndexError(
          `WRONG  ${show(id)}: "${show(name)}" is not a file name we take.\n` +
            '       Use plain file names inside the thing folder.',
        );
      }
      const sum = rec.files[name];
      if (typeof sum !== 'string' || !SHA256_RE.test(sum)) {
        throw new IndexError(
          `WRONG  things/${show(id)}/${show(name)}: checksum has to be 64 hex digits.\n` +
            '       Pin the SHA-256 of the reviewed file.',
        );
      }
    }
  }
  return { things: data.things, gone };
}

function pairFromUrl(url) {
  const m = String(url).match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
  return m ? m[1] : null;
}

function pairFromEnv() {
  const owner = process.env.VERCEL_GIT_REPO_OWNER;
  const slug = process.env.VERCEL_GIT_REPO_SLUG;
  if (owner && slug) return `${owner}/${slug}`;
  const gh = process.env.GITHUB_REPOSITORY;
  if (gh && /^[^/]+\/[^/]+$/.test(gh)) return gh;
  return null;
}

function githubPair(repo) {
  let url = '';
  try {
    url = git(repo, ['remote', 'get-url', 'origin']).toString('utf8').trim();
  } catch {
    url = '';
  }
  if (url) {
    const pair = pairFromUrl(url);
    if (pair) return pair;
    throw new IndexError(
      `The remote origin isn't a GitHub address: ${stripSecrets(url)}\n` +
        '       Point origin at the GitHub repo.',
    );
  }
  const fromEnv = pairFromEnv();
  if (fromEnv) return fromEnv;
  throw new IndexError(
    `Need a GitHub remote named origin in ${repo}.\n` +
      '       Set origin so file addresses can hold the entry\'s commit, never main.\n' +
      '       On Vercel, VERCEL_GIT_REPO_OWNER and VERCEL_GIT_REPO_SLUG also work.',
  );
}

function stripSecrets(url) {
  return url.replace(/\/\/([^/@]+@)/, '//');
}

async function buildThing(repo, pair, id, rec, read, work) {
  const { commit, fallback } = resolveCommit(repo, id, rec.commit);
  const folder = path.join(work, id);
  if (!insideDir(work, folder)) {
    throw new IndexError(`WRONG  ${show(id)}: path escapes the working folder.`);
  }
  fs.mkdirSync(folder, { recursive: true });

  const treeFiles = listEntryFiles(repo, commit, id);
  const listedNames = Object.keys(rec.files);
  for (const name of listedNames) {
    if (!treeFiles.has(name)) {
      throw new IndexError(
        `WRONG  things/${show(id)}/${show(name)}: it isn't at commit ${commit}\n` +
          '       The list names this file. The commit doesn\'t have it. Stop.',
      );
    }
  }
  for (const name of treeFiles) {
    if (!Object.hasOwn(rec.files, name)) {
      throw new IndexError(
        `WRONG  things/${show(id)}/${show(name)}: it isn't in the list\n` +
          '       The commit has a file that wasn\'t read. Stop.',
      );
    }
  }

  const blobs = new Map();
  for (const name of listedNames) {
    const dest = path.join(folder, name);
    if (!insideDir(folder, dest)) {
      throw new IndexError(`WRONG  things/${show(id)}/${show(name)}: path escapes the entry folder.`);
    }
    const bytes = git(repo, ['cat-file', 'blob', `${commit}:things/${id}/${name}`]);
    const sum = sha256(bytes);
    const want = String(rec.files[name]).toLowerCase();
    if (sum !== want) {
      throw new IndexError(
        `WRONG  things/${show(id)}/${show(name)}: checksum differs from the list\n` +
          `       The file at commit ${commit} is not the one that was read. Stop.`,
      );
    }
    fs.writeFileSync(dest, bytes);
    blobs.set(name, bytes);
  }

  // Production read() is async; tests may still pass a sync stub.
  let got = read(folder);
  if (got && typeof got.then === 'function') got = await got;
  if (!got || typeof got !== 'object') {
    throw new IndexError(
      `WRONG  things/${show(id)}: read() gave nothing\n` +
        '       The reader has to give { entry, files, problems }.',
    );
  }
  if (got.problems && got.problems.length) {
    const first = got.problems[0];
    const what = first.what ?? first;
    throw new IndexError(
      `WRONG  things/${show(id)}: ${show(what)}\n` +
        '       The listed commit has to read clean. Stop.',
    );
  }
  if (got.unchecked && got.unchecked.length) {
    const first = got.unchecked[0];
    throw new IndexError(
      `WRONG  things/${show(id)}: ${show(first.name ?? 'file')} was not checked\n` +
        '       Every file has to be checked before it is listed. Stop.',
    );
  }

  const entry = got.entry ?? {};
  const thing = { id };
  for (const field of ENTRY_FIELDS) {
    if (field === 'from') {
      thing.from = pickFrom(entry.from);
    } else if (field === 'tags') {
      thing.tags = Array.isArray(entry.tags) ? entry.tags.map((t) => String(t)) : [];
    } else if (entry[field] !== undefined) {
      thing[field] = entry[field];
    }
  }

  const previewName = PREVIEW_NAMES.find((n) => blobs.has(n));
  if (previewName) {
    thing.preview = `p/${id}${path.extname(previewName)}`;
    thing.previewBytes = blobs.get(previewName);
  }

  const readByName = new Map((got.files ?? []).map((f) => [f.name, f]));
  thing.files = (entry.files ?? []).map((name) => {
    const bytes = blobs.get(name);
    if (!bytes) {
      throw new IndexError(
        `WRONG  things/${id}/${name}: entry.json names it, the list at commit ${commit} does not\n` +
          '       The listed files and entry.json have to name the same thing files. Stop.',
      );
    }
    const facts = readByName.get(name) ?? {};
    const file = { name, bytes: bytes.length };
    for (const field of FILE_FACT_FIELDS) {
      if (facts[field] !== undefined) {
        file[field] = facts[field];
      }
    }
    file.url = `https://raw.githubusercontent.com/${pair}/${commit}/things/${id}/${name}`;
    file.sha256 = sha256(bytes);
    return file;
  });

  if (thing.kind === 'sound' || thing.kind === 'music') {
    thing.audioBytes = [];
    for (const file of thing.files) {
      const bytes = blobs.get(file.name);
      if (bytes) thing.audioBytes.push({ name: file.name, bytes });
    }
  }

  if (fallback) {
    console.error(`FROM HEAD  things/${show(id)}: commit ${rec.commit} isn't in this clone. Every file at ${commit} is the one that was read.`);
  }
  thing.credit = creditLine(id, thing);
  return thing;
}

function pickFrom(from) {
  if (!Array.isArray(from)) {
    return [];
  }
  return from.map((item) => {
    const out = {};
    for (const field of FROM_FIELDS) {
      if (item && item[field] !== undefined) {
        out[field] = item[field];
      }
    }
    return out;
  });
}

function creditLine(id, thing) {
  const who = thing.as || thing.maker;
  const base =
    `- assets/${id}/: ${thing.name} by ${who} (github.com/${thing.maker}), ${thing.licence}, from resources.orcblood.dev/#${id}`;
  if (thing.licence === 'CC-BY-4.0') {
    return `${base}, creativecommons.org/licenses/by/4.0. Say here if you changed it`;
  }
  return base;
}

function resolveCommit(repo, id, commit) {
  if (!COMMIT_RE.test(commit)) {
    throw new IndexError(
      `WRONG  things/${show(id)}: commit has to be 40 hex digits.\n` +
        '       Each listed entry needs its full commit hash. Stop.',
    );
  }
  try {
    return { commit: git(repo, ['rev-parse', '--verify', '--quiet', `${commit}^{commit}`]).toString('utf8').trim(), fallback: false };
  } catch {
    // Not here: a host such as Vercel clones only the newest commits. Then the same folder at HEAD is asked.
    // Its names and every SHA-256 have to be those in the list, so nothing gets in that wasn't read.
  }
  try {
    return { commit: git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']).toString('utf8').trim(), fallback: true };
  } catch {
    throw new IndexError(
      `WRONG  things/${show(id)}: commit ${commit} isn't in ${show(repo)}\n` +
        '       Each listed entry needs its own commit. Stop.',
    );
  }
}

export function listEntryFiles(repo, commit, id, read = git) {
  let out;
  try {
    out = read(repo, ['ls-tree', '-r', '-z', commit, '--', `things/${id}`]).toString('utf8');
  } catch {
    throw new IndexError(
      `WRONG  things/${show(id)}: commit ${commit} has no folder for it\n` +
        '       Take the entry out of Git at the commit in the list. Stop.',
    );
  }
  const names = new Set();
  for (const line of out.split('\0')) {
    if (!line) continue;
    const m = /^(\d{6}) (\w+) [0-9a-f]+\t([\s\S]+)$/.exec(line);
    if (!m) continue;
    const [, mode, type, full] = m;
    const prefix = `things/${id}/`;
    if (!full.startsWith(prefix)) continue;
    const rest = full.slice(prefix.length);
    if (!rest || rest.includes('/') || rest.startsWith('.')) {
      throw new IndexError(
        `WRONG  "${showPath(full)}": nested or hidden files aren't an entry\n` +
          '       Files stand in the thing\'s folder, not under it.',
      );
    }
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) {
      throw new IndexError(
        `WRONG  "${showPath(full)}": symbolic links and submodules aren't taken\n` +
          '       Put plain files in the thing\'s folder.',
      );
    }
    names.add(rest);
  }
  return names;
}

function unreadIds(repo, listedIds) {
  let out = '';
  try {
    out = git(repo, ['ls-tree', '-d', '--name-only', 'HEAD', '--', 'things/']).toString('utf8');
  } catch {
    return [];
  }
  const ids = [];
  for (const line of out.split('\n')) {
    if (!line.startsWith('things/')) continue;
    const id = line.slice('things/'.length);
    if (!id || id.includes('/')) continue;
    if (listedIds.has(id)) continue;
    ids.push(id);
  }
  ids.sort();
  return ids;
}

function writeOut(outDir, things) {
  fs.mkdirSync(outDir, { recursive: true });
  const tDir = path.join(outDir, 't');
  const pDir = path.join(outDir, 'p');
  const aDir = path.join(outDir, 'a');
  fs.mkdirSync(tDir, { recursive: true });
  fs.mkdirSync(pDir, { recursive: true });
  fs.mkdirSync(aDir, { recursive: true });

  const wantT = new Set();
  const wantP = new Set();
  const wantA = new Set();

  const indexThings = things.map(publicThing);
  writeJson(path.join(outDir, 'index.json'), {
    version: 1,
    about: ABOUT,
    things: indexThings,
  });
  fs.writeFileSync(path.join(outDir, 'index.md'), indexMd(things));

  for (const thing of things) {
    const tName = `${thing.id}.json`;
    const tPath = path.join(tDir, tName);
    if (!insideDir(tDir, tPath)) {
      throw new IndexError(`WRONG  ${show(thing.id)}: output path escapes t/.`);
    }
    wantT.add(tName);
    writeJson(tPath, {
      version: 1,
      about: ABOUT,
      thing: publicThing(thing),
    });
    if (thing.preview && thing.previewBytes) {
      const name = path.basename(thing.preview);
      const pPath = path.join(pDir, name);
      if (!insideDir(pDir, pPath)) {
        throw new IndexError(`WRONG  ${show(thing.id)}: preview path escapes p/.`);
      }
      wantP.add(name);
      fs.writeFileSync(pPath, thing.previewBytes);
    }
    if (Array.isArray(thing.audioBytes) && thing.audioBytes.length) {
      const idDir = path.join(aDir, thing.id);
      if (!insideDir(aDir, idDir)) {
        throw new IndexError(`WRONG  ${show(thing.id)}: audio path escapes a/.`);
      }
      fs.mkdirSync(idDir, { recursive: true });
      wantA.add(thing.id);
      for (const rec of thing.audioBytes) {
        if (!validFileName(rec.name)) {
          throw new IndexError(
            `WRONG  ${show(thing.id)}: "${show(rec.name)}" is not a file name we take.\n` +
              '       Use plain file names inside the thing folder.',
          );
        }
        const dest = path.join(idDir, rec.name);
        if (!insideDir(idDir, dest)) {
          throw new IndexError(`WRONG  ${show(thing.id)}: audio path escapes a/.`);
        }
        fs.writeFileSync(dest, rec.bytes);
      }
    }
  }

  dropExtras(tDir, wantT);
  dropExtras(pDir, wantP);
  dropExtras(aDir, wantA);
}

function publicThing(thing) {
  if (thing.gone) {
    return { id: thing.id, gone: true };
  }
  const out = { id: thing.id };
  for (const field of ENTRY_FIELDS) {
    if (thing[field] !== undefined) {
      out[field] = thing[field];
    }
  }
  if (thing.preview) {
    out.preview = thing.preview;
  }
  out.files = thing.files;
  out.credit = thing.credit;
  return out;
}

function indexMd(things) {
  const lines = [ABOUT, ''];
  for (const thing of things) {
    if (thing.gone) continue;
    const ai = aiWords(thing.ai);
    const stats = statsWords(thing);
    const tail = stats ? ` ${stats}` : '';
    lines.push(`- ${thing.id} (${thing.kind}, ${thing.licence}, ${ai}): ${thing.what}${tail}`);
  }
  lines.push('');
  return lines.join('\n');
}

function aiWords(ai) {
  if (ai === 'none') return 'no AI';
  if (ai === 'part') return 'part AI';
  if (ai === 'all') return 'all AI';
  return String(ai);
}

function statsWords(thing) {
  const files = thing.files ?? [];
  if (thing.kind === 'model') {
    const f = files.find((x) => x.triangles != null && x.metres);
    if (!f) return '';
    const [w, h, d] = f.metres;
    return `${f.triangles} triangles, ${w} x ${h} x ${d} m`;
  }
  if (thing.kind === 'picture') {
    const f = files.find((x) => x.wide != null && x.high != null);
    if (!f) return '';
    return `${f.wide} x ${f.high}`;
  }
  if (thing.kind === 'sound' || thing.kind === 'music') {
    return files
      .filter((x) => x.seconds != null)
      .map((x) => `${x.seconds} s`)
      .join(', ');
  }
  return '';
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function dropExtras(dir, want) {
  for (const name of fs.readdirSync(dir)) {
    if (!want.has(name)) {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
  }
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** `env` is put on top of the environment. */
export function git(repo, args, env = {}) {
  const result = spawnSync('git', ['--no-replace-objects', '-C', repo, ...args], {
    maxBuffer: 32 * 1024 * 1024,
    encoding: 'buffer',
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    const err = (result.stderr || result.stdout || Buffer.from('')).toString('utf8').trim();
    throw new Error(err || `git ${args.join(' ')} failed`);
  }
  return result.stdout;
}

function parseArgs(argv) {
  const out = { listed: null, repo: '.', out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--listed' || a === '--repo' || a === '--out') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) {
        throw new IndexError(`Need a path after ${a}.`);
      }
      if (a === '--listed') out.listed = v;
      else if (a === '--repo') out.repo = v;
      else out.out = v;
    } else {
      throw new IndexError(
        `Unknown argument: ${a}\n` +
          '       Use --listed PATH --repo PATH --out PATH.',
      );
    }
  }
  return out;
}

function calledAsMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  } catch {
    return false;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await indexListed(args);
}

if (calledAsMain()) {
  main().catch((err) => {
    const text = err instanceof IndexError ? err.message : err.stack || String(err);
    console.error(text);
    process.exit(1);
  });
}
