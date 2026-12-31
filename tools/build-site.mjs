#!/usr/bin/env node
// Build the public page from the listed entries. Vercel: node tools/build-site.mjs
// Output folder: out/
//
// listed.json names which things are on the page. This command fills each
// record from the current HEAD (so a shallow clone still has the files), then
// runs the index and the page. It never adds an id that is not in the list.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { indexListed, IndexError } from './index.mjs';
import { build as buildPage } from './page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function git(args) {
  const result = spawnSync('git', ['-C', root, ...args], {
    maxBuffer: 32 * 1024 * 1024,
    encoding: 'buffer',
  });
  if (result.status !== 0) {
    const err = (result.stderr || result.stdout || Buffer.from('')).toString('utf8').trim();
    throw new Error(err || `git ${args.join(' ')} failed`);
  }
  return result.stdout;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function loadListed(listedPath) {
  let text;
  try {
    text = fs.readFileSync(listedPath, 'utf8');
  } catch (err) {
    fail(
      `Need listed.json at ${listedPath}: ${err.message}\n` +
        '       Put the ids of reviewed entries there. This command never lists everything by itself.',
    );
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    fail(`listed.json isn't JSON: ${err.message}\n       Fix listed.json.`);
  }
  if (!data || typeof data !== 'object' || !data.things || typeof data.things !== 'object') {
    fail('listed.json needs a "things" object. Each id is a reviewed entry.');
  }
  const gone = data.gone ?? [];
  if (!Array.isArray(gone) || gone.some((id) => typeof id !== 'string')) {
    fail('listed.json "gone" has to be a list of ids, or left out.');
  }
  return { things: data.things, gone };
}

function filesAt(commit, id) {
  let out;
  try {
    out = git(['ls-tree', '-r', '--name-only', commit, '--', `things/${id}`]).toString('utf8');
  } catch (err) {
    fail(
      `WRONG  things/${id}: HEAD has no folder for it (${err.message})\n` +
        '       Commit the entry before building the page.',
    );
  }
  const files = {};
  for (const line of out.split('\n')) {
    if (!line) continue;
    const prefix = `things/${id}/`;
    if (!line.startsWith(prefix)) continue;
    const name = line.slice(prefix.length);
    if (!name || name.includes('/')) {
      fail(`WRONG  ${line}: nested files aren't an entry.`);
    }
    const bytes = git(['cat-file', 'blob', `${commit}:things/${id}/${name}`]);
    files[name] = sha256(bytes);
  }
  if (!Object.keys(files).length) {
    fail(
      `WRONG  things/${id}: HEAD has no files for it\n` +
        '       Commit the entry before building the page.',
    );
  }
  return files;
}

function resolveListed(listed) {
  let head;
  try {
    head = git(['rev-parse', '--verify', 'HEAD^{commit}']).toString('utf8').trim();
  } catch (err) {
    fail(
      `Need a Git commit in ${root}: ${err.message}\n` +
        '       The index pins each file to a commit, so the clone has to be a Git repo.',
    );
  }
  const things = {};
  for (const id of Object.keys(listed.things)) {
    things[id] = { commit: head, files: filesAt(head, id) };
  }
  return { things, gone: listed.gone };
}

function copyDir(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name);
    const dest = path.join(to, name);
    if (fs.statSync(src).isDirectory()) copyDir(src, dest);
    else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  }
}

export async function buildSite({ listed, out } = {}) {
  const listedPath = path.resolve(root, listed || 'listed.json');
  const outDir = path.resolve(root, out || 'out');
  const raw = loadListed(listedPath);
  const resolved = resolveListed(raw);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'blood-listed-'));
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'blood-site-'));
  const resolvedPath = path.join(work, 'listed.json');
  try {
    fs.writeFileSync(resolvedPath, `${JSON.stringify(resolved, null, 2)}\n`);
    await indexListed({ listed: resolvedPath, repo: root, out: site });
    buildPage({ index: path.join(site, 'index.json'), out: outDir });
    fs.copyFileSync(path.join(site, 'index.json'), path.join(outDir, 'index.json'));
    fs.copyFileSync(path.join(site, 'index.md'), path.join(outDir, 'index.md'));
    copyDir(path.join(site, 't'), path.join(outDir, 't'));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    fs.rmSync(site, { recursive: true, force: true });
  }
  return outDir;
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

if (calledAsMain()) {
  buildSite().catch((err) => {
    const text = err instanceof IndexError ? err.message : err.stack || String(err);
    fail(text);
  });
}
