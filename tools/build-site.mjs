#!/usr/bin/env node
// Build the public page from the pinned listed entries. Vercel: node tools/build-site.mjs
// Output folder: out/
//
// listed.json pins each reviewed entry to its commit and file SHA-256 sums.
// This command never overwrites those sums from HEAD and never adds an id that
// is not in the list.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { indexListed, IndexError } from './index.mjs';
import { show } from './lib/words.mjs';
import { build as buildPage } from './page.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function copyDir(from, to) {
  let rootStat;
  try {
    rootStat = fs.lstatSync(from);
  } catch {
    return;
  }
  if (rootStat.isSymbolicLink()) {
    throw new IndexError(`WRONG  ${show(from)}: symbolic links are not copied.`);
  }
  if (!rootStat.isDirectory()) return;
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (name.startsWith('.')) {
      throw new IndexError(`WRONG  ${show(name)}: hidden files are not copied.`);
    }
    const src = path.join(from, name);
    const dest = path.join(to, name);
    const st = fs.lstatSync(src);
    if (st.isSymbolicLink()) {
      throw new IndexError(`WRONG  ${show(src)}: symbolic links are not copied.`);
    }
    if (st.isDirectory()) copyDir(src, dest);
    else if (st.isFile()) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  }
}

/**
 * Everything in the finished folder goes online, so it has to begin empty. Our own `out/` is taken away first, or only the link
 * if it is one. A folder that somebody named by hand is never emptied: it has to be empty already.
 */
function freshFolder(outDir, ours) {
  if (ours) {
    fs.rmSync(outDir, { recursive: true, force: true });
    return;
  }
  const st = fs.lstatSync(outDir, { throwIfNoEntry: false });
  if (!st) return;
  if (!st.isDirectory()) throw new IndexError(`WRONG  ${show(outDir)}: it is no folder, or a link to one. Name a new folder.`);
  if (fs.readdirSync(outDir).length) throw new IndexError(`WRONG  ${show(outDir)}: it isn't empty. Name a new folder, or empty this one.`);
}

export async function buildSite({ listed, out, repo, read } = {}) {
  const targetRepo = path.resolve(repo || root);
  const listedPath = path.resolve(targetRepo, listed || 'listed.json');
  const outDir = path.resolve(targetRepo, out || 'out');

  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'blood-site-'));
  try {
    const opts = { listed: listedPath, repo: targetRepo, out: site };
    if (read) opts.read = read;
    await indexListed(opts);
    freshFolder(outDir, !out);
    buildPage({ index: path.join(site, 'index.json'), out: outDir });
    fs.copyFileSync(path.join(site, 'index.json'), path.join(outDir, 'index.json'));
    fs.copyFileSync(path.join(site, 'index.md'), path.join(outDir, 'index.md'));
    copyDir(path.join(site, 't'), path.join(outDir, 't'));
  } finally {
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
    const text = err instanceof IndexError ? err.message : show(err?.message || String(err));
    fail(text);
  });
}
