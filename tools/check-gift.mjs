#!/usr/bin/env node
// Checks a gift with the tools of our own main, never with the giver's: node tools/check-gift.mjs COMMIT
// The commit is only read through Git. Nothing of it is checked out and nothing of it runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main as check } from './check.mjs';
import { git, IndexError, listEntryFiles } from './index.mjs';
import { showShort, showWhole, signs, unseen } from './lib/words.mjs';

const MOST_FILES = 14; // 12 files, the preview and entry.json
const MOST_BYTES = 10_000_000;
const MOST_COMMITS = 50;
const MOST_STATES = 20;
const MOST_WORDS = 1000;
const FILE = /^[a-z0-9_-]{1,40}\.[a-z0-9]{1,5}$/;

function stop(what, fix) {
  throw new IndexError(`WRONG  ${what}\n       ${fix}`);
}

/** The message of a commit as it lies in Git, without the one end of line that Git puts behind it. Nothing else falls away. */
function messageOf(repo, one) {
  const what = `commit ${one.slice(0, 12)}`;
  const raw = git(repo, ['cat-file', 'commit', one]);
  const gap = raw.indexOf('\n\n');
  // Git ends a line of the header with a line feed and with nothing else, so a carriage return begins no line here.
  const codes = raw.subarray(0, Math.max(gap, 0)).toString('latin1').split('\n').filter((line) => /^encoding/i.test(line));
  if (gap < 0 || codes.length > 1 || (codes.length === 1 && !/^encoding utf-?8$/i.test(codes[0]))) stop(`${what} has a message that isn't written as UTF-8`, 'Ask for a single commit with a plain message.');
  let bytes = raw.subarray(gap + 2);
  if (bytes.at(-1) === 0x0a) bytes = bytes.subarray(0, -1);
  // A sign has at most four bytes, so a long one needn't be counted.
  const long = () => stop(`${what} has a message of more than ${MOST_WORDS} signs`, 'Signs that nobody sees count too. Ask for a single commit with a short message.');
  if (bytes.length > MOST_WORDS * 4) long();
  let said = '\0';
  if (!raw.includes(0)) try { said = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { /* it stops below */ }
  if (said.includes('\0')) stop(`${what} has a message that can't be read as text`, 'Ask for a single commit with a plain message.');
  if (signs(said) > MOST_WORDS) long();
  return said;
}

/** Checks the one entry that `commit` brings to `repo`. Gives the exit code of the check. */
export async function checkGift(repo, commit, io = {}) {
  const write = io.write || ((s) => process.stdout.write(s));
  const ask = (...a) => git(repo, a).toString('utf8').trim();
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) stop('that is no whole commit', 'Name all 40 signs of its hash, so that nobody can change what is read.');
  const ours = ask('rev-parse', 'HEAD');
  if (ours !== ask('rev-parse', 'refs/remotes/origin/main')) stop('this is not main as GitHub has it', 'git fetch origin main, then stand on origin/main. The check has to be ours.');
  if (ask('status', '--porcelain', '--', 'tools')) stop('something in tools/ is changed here', 'Put it away first. The check has to be the one of main.');

  // Every commit of the gift comes into our history, not only the last one, so each has to keep to the one folder. And each stands on
  // exactly one other: a merge can look small beside one of its two and still take away what the other one brought.
  const chain = ask('rev-list', '--parents', `--max-count=${MOST_COMMITS + 1}`, `${ours}..${commit}`).split('\n').filter(Boolean).map((line) => line.split(' '));
  if (chain.length === 0) stop('there is nothing new in it', 'It is on main already.');
  if (chain.length > MOST_COMMITS) stop(`it has more than ${MOST_COMMITS} commits`, 'Ask for one commit on the newest main.');
  const ids = new Set();
  const states = new Set();
  for (const [one, ...parents] of chain) {
    if (parents.length !== 1) stop(`${one} is a merge, or stands on nothing`, 'Ask for the work as commits of its own on the newest main, without a merge.');
    const pieces = git(repo, ['diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', parents[0], one]).toString('utf8').split('\0');
    for (let i = 0; i + 1 < pieces.length; i += 2) {
      const [, , , blob] = pieces[i].split(' ');
      const m = /^things\/([a-z0-9-]{3,40})\/([^/]+)$/.exec(pieces[i + 1]);
      if (!m) stop(`${showShort(pieces[i + 1])}: a gift changes only its own folder in things/, in each of its commits`, 'Read this one by hand. Nothing was checked.');
      ids.add(m[1]);
      if (!/^0+$/.test(blob)) states.add(`${blob} ${m[2]}`);
    }
  }
  if (ids.size !== 1) stop(`it changes ${ids.size} things, and a gift is one`, 'Ask for one pull request for each.');
  const [id] = ids;
  if (ask('ls-tree', '--name-only', ours, '--', `things/${id}`)) stop(`things/${id} is there already`, 'A new thing needs a name of its own. A wanted change of an old one is read by hand.');
  const names = [...listEntryFiles(repo, commit, id)];
  if (names.length === 0 || names.length > MOST_FILES) stop(`things/${id} has ${names.length} files`, `1 to ${MOST_FILES} are taken, with the preview and entry.json.`);
  for (const name of names) {
    if (!FILE.test(name)) stop(`${showShort(name)}: that is not a name we take`, 'Use a to z, digits, - and _, up to 40 signs, then the ending.');
    states.delete(`${ask('rev-parse', `${commit}:things/${id}/${name}`)} ${name}`);
  }
  let bytes = 0;
  for (const name of names) bytes += Number(ask('cat-file', '-s', `${commit}:things/${id}/${name}`));
  if (!(bytes <= MOST_BYTES)) stop(`things/${id} is over 10 MB`, 'Make its files smaller.');

  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-'));
  try {
    const folder = path.join(place, 'things', id);
    fs.mkdirSync(folder, { recursive: true });
    for (const name of names) fs.writeFileSync(path.join(folder, name), git(repo, ['cat-file', 'blob', `${commit}:things/${id}/${name}`]), { flag: 'wx' });
    write(`things/${id} at ${commit}, read by the check of ${ours}\n`);
    // A commit's words come into our history with it, and people and agents read them there.
    for (const [one] of chain) {
      // Only what is shown here can be read by somebody before it is merged, so all of it is shown, just as it was counted.
      const said = messageOf(repo, one);
      const dark = unseen(said);
      write(`LOOK  commit ${one.slice(0, 12)} says: "${showWhole(said)}"\n       It stays in our history. Are these plain words about the gift?\n`);
      if (dark) write(`       ${dark} of its signs nobody sees, or takes for a plain space. They stand here as \\u{...}.\n`);
    }
    for (const state of [...states].slice(0, MOST_STATES)) {
      write(`LOOK  ${showShort(state.split(' ').slice(1).join(' '))}: an earlier commit of the gift holds it in another state, which nobody checked\n       It would stay in our history. Ask for a single commit.\n`);
    }
    if (states.size > MOST_STATES) write(`LOOK  and ${states.size - MOST_STATES} more files in another state\n       Ask for a single commit.\n`);
    return await check([`things/${id}`], { cwd: place, write });
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  checkGift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), process.argv[2]).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err instanceof IndexError ? err.message : showShort(err?.message || String(err))); process.exitCode = 2; },
  );
}
