#!/usr/bin/env node
// Checks a gift with the tools of our own main, never with the giver's: node tools/check-gift.mjs COMMIT
// The commit is only read through Git. Nothing of it is checked out and nothing of it runs.
// It ends with 0 if all is well, and with 3 if the gift waits because one of its commits shows a mail address. Anything else is a mistake in it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main as check } from './check.mjs';
import { git as gitOf, IndexError, listEntryFiles } from './index.mjs';
import { addressInCommit, headOf, MOST_HEADER } from './lib/commit.mjs';
import { addressInJson } from './lib/json.mjs';
import { addressesIn, nameHoldsAddress, notPlain, showNoAddress, showPath, showWhole, signs } from './lib/words.mjs';

const MOST_FILES = 14; // 12 files, the preview and entry.json
const MOST_BYTES = 10_000_000;
const MOST_COMMITS = 50;
const MOST_STATES = 20;
const MOST_WORDS = 1000;
const NOTHING = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // Git's own name for a folder with nothing in it
const MOST_ENTRY = 64 * 1024; // many times what its fields may hold
const FILE = /^[a-z0-9_-]{1,40}\.[a-z0-9]{1,5}$/;

/** Git without the network: where something is missing it stops, and fetches nothing. */
const git = (repo, args) => gitOf(repo, args, { GIT_NO_LAZY_FETCH: '1' });

function stop(what, fix) {
  throw new IndexError(`WRONG  ${what}\n       ${fix}`);
}

/** The owner's word: a gift with a mail address in it waits. Nobody merges it, and nobody makes a commit of ours from it. */
const HOLD = 'It is not shown here. The gift waits: it is not merged, and no commit of ours takes its place.';
const wait = (what) => stop(what, HOLD);

/** The message in the raw bytes of a commit. Only plain text passes, and the one line end that Git puts behind it is all that falls away. */
export function messageOf(raw, what = 'the commit') {
  const odd = (why) => stop(`${what} has a message that isn't plain text: ${why}`, 'Ask for a single commit with a plain message: letters, digits, punctuation, symbols, spaces and line ends, as UTF-8.');
  const long = () => stop(`${what} has a message of more than ${MOST_WORDS} signs`, 'Ask for a single commit with a short message.');
  const gap = raw.subarray(0, MOST_HEADER + 2).indexOf('\n\n');
  if (gap < 0 && raw.length > MOST_HEADER) stop(`${what} has a header that we don't take: it is longer than any that Git or GitHub makes, or has no end`, 'Ask for a single commit, made with Git or on GitHub.');
  if (gap < 0 || raw.includes(0)) odd('it holds a zero, or no message at all');
  if (/\nencoding/i.test(raw.subarray(0, gap).toString('latin1'))) odd('its header names another way of writing');
  const bytes = raw.subarray(gap + 2);
  // A sign has at most four bytes, so a long one needn't be counted.
  if (bytes.length > MOST_WORDS * 4 + 1) long();
  let all = '';
  try { all = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { odd('its bytes are no UTF-8'); }
  const other = notPlain(all);
  if (other) odd(`it holds ${showWhole(other)}`);
  const said = all.endsWith('\n') ? all.slice(0, -1) : all;
  if (signs(said) > MOST_WORDS) long();
  return said;
}

/** Whether this person's line shows a mail address that isn't one of GitHub's. */
const showsAddress = (p) => p.addresses.length > 0 || !(p.github || p.login);

/** What a reader has to see of a commit before it comes into our history: who made it, what else its header holds, and its message. A mail address is named, never shown. */
export function wordsOf(raw, what = 'the commit') {
  const made = 'Ask for a single commit, made with Git or on GitHub.';
  const said = messageOf(raw, what);
  if (addressesIn(said).length) wait(`${what} has a mail address in its message, or something like one`);
  const head = headOf(raw, (why, address) => (address ? wait(`${what}: ${why}`) : stop(`${what} has a header that we don't take: ${why}`, made)));
  const lines = [];
  const who = (did, p) => {
    const from = p.github ? 'with the address of GitHub itself' : p.login ? `with the hidden address of the account ${p.login}` : "with a mail address that isn't GitHub's hidden one, not shown here";
    const bare = showsAddress(p);
    lines.push(`LOOK  ${what} was ${did} by "${showNoAddress(p.name, p.addresses)}", ${from}\n       ${bare ? `Don't merge it: the address would stay in our history for all to see. ${HOLD}` : 'The name stays in our history. Anybody can write any name there. Is it that of the giver?'}\n`);
  };
  who('made', head.author);
  if (head.other && !(head.committer.github && head.committer.name === 'GitHub')) who('put in', head.committer);
  if (head.signed) lines.push(`LOOK  ${what} is signed, with ${head.signed} letters that nobody read\n       They stay in our history. This check doesn't prove whose they are, or that they say nothing. GitHub says "Verified" beside a commit if it knows.\n`);
  if (head.more) {
    if (signs(head.more) > MOST_WORDS) stop(`${what} has more than ${MOST_WORDS} signs in its header that Git doesn't need`, made);
    const other = notPlain(head.more);
    if (other) stop(`${what} has a header that we don't take: it holds ${showWhole(other)}`, made);
    if (addressesIn(head.more).length) wait(`${what} has a mail address in its header beside those of its makers, or something like one`);
    lines.push(`LOOK  ${what} holds more in its header than Git needs: "${showNoAddress(head.more)}"\n       Nobody sees it on GitHub, and it stays in our history. Some tools write a mark there. Are there words in it?\n`);
  }
  // Only what is shown here can be read by somebody before it is merged, so all of it is shown, just as it was counted.
  lines.push(`LOOK  ${what} says: "${showNoAddress(said)}"\n       It stays in our history. Are these plain words about the gift?\n`);
  return lines.join('');
}

/** The raw bytes of a commit, measured before they are read. */
function rawOf(repo, one) {
  if (Number(git(repo, ['cat-file', '-s', one]).toString('utf8')) > MOST_HEADER + MOST_WORDS * 4 + 3) stop(`commit ${one.slice(0, 12)} has a header or a message far longer than any we take`, 'Ask for a single commit with a short message, made with Git or on GitHub.');
  return git(repo, ['cat-file', 'commit', one]);
}

/** Our newest main, and we stand on it with nothing changed in tools/. Else it stops. */
function ourMain(repo) {
  const ask = (...a) => git(repo, a).toString('utf8').trim();
  const ours = ask('rev-parse', 'HEAD');
  if (ours !== ask('rev-parse', 'refs/remotes/origin/main')) stop('this is not main as GitHub has it', 'git fetch origin main, then stand on origin/main. The check has to be ours.');
  if (ask('status', '--porcelain', '--', 'tools')) stop('something in tools/ is changed here', 'Put it away first. The check has to be the one of main.');
  return ours;
}

/** Every commit from `ours` to `commit`, each with those it stands on, at most one more than we take. */
const chainOf = (repo, ours, commit) => git(repo, ['rev-list', '--parents', `--max-count=${MOST_COMMITS + 1}`, `${ours}..${commit}`]).toString('utf8').split('\n').filter(Boolean).map((line) => line.split(' '));

/** The files that a commit changes: the name of each and the hash of what it holds then, which is all zeros if it is gone. */
function changesOf(repo, parent, one) {
  const pieces = git(repo, ['diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', parent, one]).toString('utf8').split('\0');
  const all = [];
  for (let i = 0; i + 1 < pieces.length; i += 2) {
    const [, mode, , blob] = pieces[i].split(' ');
    all.push({ blob, name: pieces[i + 1], file: /^1/.test(mode) && mode !== '160000' });
  }
  return all;
}

/** Where a commit shows something like a mail address, each in a few words of ours. Asked before anything else, so that no other mistake in it hides that. */
function addressesOf(repo, one, parent) {
  const size = (object) => Number(git(repo, ['cat-file', '-s', object]).toString('utf8'));
  const found = [];
  // What is longer is not read, and is refused below.
  if (size(one) <= MOST_BYTES && addressInCommit(git(repo, ['cat-file', 'commit', one]))) found.push('in its own words: its makers, its header or its message');
  // A name stays in our history too, also that of a file which a later commit takes away. So does each state of entry.json.
  const changes = changesOf(repo, parent, one);
  if (changes.some((c) => nameHoldsAddress(c.name))) found.push('in the name of a file');
  const entries = changes.filter((c) => c.file && path.posix.basename(c.name).toLowerCase() === 'entry.json').slice(0, MOST_FILES);
  if (entries.some((c) => size(c.blob) <= MOST_ENTRY && addressInJson(git(repo, ['cat-file', 'blob', c.blob]).toString('utf8')))) found.push('in entry.json');
  return found;
}

/** Checks the one entry that `commit` brings to `repo`. Gives the exit code of the check, or 3 if the gift waits. */
export async function checkGift(repo, commit, io = {}) {
  const write = io.write || ((s) => process.stdout.write(s));
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) stop('that is no whole commit', 'Name all 40 signs of its hash, so that nobody can change what is read.');
  const ours = ourMain(repo);
  // A tag points to a commit and has a hash and words of its own.
  if (git(repo, ['cat-file', '-t', commit]).toString('utf8').trim() !== 'commit') stop('that is the hash of something else than a commit', 'Name the hash of the commit itself.');
  const chain = chainOf(repo, ours, commit);
  const waits = new Map();
  for (const [one, parent] of chain) {
    const found = addressesOf(repo, one, parent ?? NOTHING);
    if (found.length) waits.set(one, found);
  }
  if (!waits.size) {
    let inFile = false;
    const code = await checkChain(repo, commit, ours, chain, write, () => { inFile = true; });
    if (!inFile) return code;
    return last('One of its files says');
  }
  for (const [one, found] of waits) write(`WRONG  commit ${one.slice(0, 12)} shows something like a mail address ${found.join(', and ')}\n       ${HOLD}\n`);
  // Everything else is looked at all the same, as far as it can be. But nobody asks the giver for anything.
  const quiet = (s) => write(s.replace(/^ {7}Ask for .*\n/gm, ''));
  try {
    await checkChain(repo, commit, ours, chain, quiet);
  } catch (e) {
    quiet(e instanceof IndexError ? `${e.message}\n` : 'WRONG  something went wrong that this check does not know\n');
  }
  return last(`${waits.size} of its commits ${waits.size === 1 ? 'shows' : 'show'}`);

  // The last line is the one that people read, so it says what counts most.
  function last(who) {
    write(`WRONG  ${who} something like a mail address, see above. Don't merge this gift, however well its files are\n       ${HOLD}\n`);
    return 3;
  }
}

async function checkChain(repo, commit, ours, chain, write, address) {
  const ask = (...a) => git(repo, a).toString('utf8').trim();

  // Every commit of the gift comes into our history, not only the last one, so each has to keep to the one folder. And each stands on
  // exactly one other: a merge can look small beside one of its two and still take away what the other one brought.
  if (chain.length === 0) stop('there is nothing new in it', 'It is on main already.');
  if (chain.length > MOST_COMMITS) stop(`it has more than ${MOST_COMMITS} commits`, 'Read this one by hand. Not all of them were looked at: if one shows a mail address, the gift waits.');
  const ids = new Set();
  const states = new Set();
  // The commits that may not come into our history, whatever their files are like.
  const refused = new Set();
  for (const [one, ...parents] of chain) {
    if (parents.length !== 1) stop(`${one} is a merge, or stands on nothing`, 'Ask for the work as commits of its own on the newest main, without a merge.');
    for (const { blob, name } of changesOf(repo, parents[0], one)) {
      const m = /^things\/([a-z0-9-]{3,40})\/([^/]+)$/.exec(name);
      if (!m) stop(`${showPath(name)}: a gift changes only its own folder in things/, in each of its commits`, 'Read this one by hand. Nothing was checked.');
      ids.add(m[1]);
      if (/^0+$/.test(blob)) continue;
      states.add(`${blob} ${m[2]}`);
      if (m[2] === 'entry.json' && Number(ask('cat-file', '-s', blob)) > MOST_ENTRY) stop(`entry.json has more than ${MOST_ENTRY / 1024} KB in ${one.slice(0, 12)}, and nobody reads that`, 'Ask for a single commit with the fields of docs/entry.md.');
    }
  }
  if (ids.size !== 1) stop(`it changes ${ids.size} things, and a gift is one`, 'Ask for one pull request for each.');
  const [id] = ids;
  if (ask('ls-tree', '--name-only', ours, '--', `things/${id}`)) stop(`things/${id} is there already`, 'A new thing needs a name of its own. A wanted change of an old one is read by hand.');
  const names = [...listEntryFiles(repo, commit, id, git)];
  if (names.length === 0 || names.length > MOST_FILES) stop(`things/${id} has ${names.length} files`, `1 to ${MOST_FILES} are taken, with the preview and entry.json.`);
  for (const name of names) {
    if (!FILE.test(name)) stop(`${showPath(name)}: that is not a name we take`, 'Use a to z, digits, - and _, up to 40 signs, then the ending.');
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
      try {
        write(wordsOf(rawOf(repo, one), `commit ${one.slice(0, 12)}`));
      } catch (e) {
        if (!(e instanceof IndexError)) throw e;
        refused.add(one);
        write(`${e.message}\n`);
      }
    }
    for (const state of [...states].slice(0, MOST_STATES)) {
      write(`LOOK  ${showPath(state.split(' ').slice(1).join(' '))}: an earlier commit of the gift holds it in another state, which nobody checked\n       It would stay in our history. Ask for a single commit.\n`);
    }
    if (states.size > MOST_STATES) write(`LOOK  and ${states.size - MOST_STATES} more files in another state\n       Ask for a single commit.\n`);
    const code = await check([`things/${id}`], { cwd: place, write, address });
    // Without `address` the gift waits already, and whoever asked says so.
    if (!refused.size || !address) return code;
    // Its files were looked at all the same. The last line is the one that people read.
    write(`WRONG  ${refused.size} of its commits can't come into our history, see above. Don't merge this gift, however well its files are\n       Ask for a single commit, made with Git or on GitHub.\n`);
    return code || 1;
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  checkGift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), process.argv[2]).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err instanceof IndexError ? err.message : showPath(err?.message || String(err))); process.exitCode = 2; },
  );
}
