#!/usr/bin/env node
// Checks a gift with the tools of our own main, never with the giver's: node tools/check-gift.mjs COMMIT
// The commit is only read through Git. Nothing of it is checked out and nothing of it runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main as check } from './check.mjs';
import { git, IndexError, listEntryFiles } from './index.mjs';
import { show, showShort } from './lib/words.mjs';

const MOST_FILES = 14; // 12 files, the preview and entry.json
const MOST_BYTES = 10_000_000;

function stop(what, fix) {
  throw new IndexError(`WRONG  ${what}\n       ${fix}`);
}

/** Checks the one entry that `commit` brings to `repo`. Gives the exit code of the check. */
export async function checkGift(repo, commit, io = {}) {
  const write = io.write || ((s) => process.stdout.write(s));
  const ask = (...a) => git(repo, a).toString('utf8').trim();
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) stop('that is no whole commit', 'Name all 40 signs of its hash, so that nobody can change what is read.');
  const ours = ask('rev-parse', 'HEAD');
  if (ours !== ask('rev-parse', 'refs/remotes/origin/main')) stop('this is not main as GitHub has it', 'git fetch origin main, then stand on origin/main. The check has to be ours.');
  if (ask('status', '--porcelain', '--', 'tools')) stop('something in tools/ is changed here', 'Put it away first. The check has to be the one of main.');

  const base = ask('merge-base', ours, commit);
  const changed = git(repo, ['diff-tree', '-r', '-z', '--no-renames', '--name-only', base, commit]).toString('utf8').split('\0').filter(Boolean);
  const ids = new Set();
  for (const file of changed) {
    const m = /^things\/([a-z0-9-]{3,40})\/[^/]+$/.exec(file);
    if (!m) stop(`${showShort(file)}: a gift changes only its own folder in things/`, 'Read this commit by hand. Nothing was checked.');
    ids.add(m[1]);
  }
  if (ids.size !== 1) stop(`it changes ${ids.size} things, and a gift is one`, 'Ask for one pull request for each.');
  const [id] = ids;
  const names = [...listEntryFiles(repo, commit, id)];
  if (names.length === 0 || names.length > MOST_FILES) stop(`things/${id} has ${names.length} files`, `1 to ${MOST_FILES} are taken, with the preview and entry.json.`);
  let bytes = 0;
  for (const name of names) bytes += Number(ask('cat-file', '-s', `${commit}:things/${id}/${name}`));
  if (!(bytes <= MOST_BYTES)) stop(`things/${id} is over 10 MB`, 'Make its files smaller.');

  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-'));
  try {
    const folder = path.join(place, 'things', id);
    fs.mkdirSync(folder, { recursive: true });
    for (const name of names) fs.writeFileSync(path.join(folder, name), git(repo, ['cat-file', 'blob', `${commit}:things/${id}/${name}`]), { flag: 'wx' });
    write(`things/${id} at ${commit}, read by the check of ${ours}\n`);
    return await check([`things/${id}`], { cwd: place, write });
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  checkGift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), process.argv[2]).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err instanceof IndexError ? err.message : show(err?.message || String(err))); process.exitCode = 2; },
  );
}
