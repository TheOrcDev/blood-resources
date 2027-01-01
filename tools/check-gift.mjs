#!/usr/bin/env node
// Checks a gift with the tools of our own main, never with the giver's: node tools/check-gift.mjs COMMIT
// The commit is only read through Git. Nothing of it is checked out and nothing of it runs.
// It ends with 0 if all is well, and with 3 if the gift waits because one of its commits shows a mail address. Anything else is a mistake in it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main as check } from './check.mjs';
import { git as gitOf, listEntryFiles } from './index.mjs';
import { addressInCommit, headerFits, headOf, MOST_HEADER } from './lib/commit.mjs';
import { addressInJson, isWords } from './lib/json.mjs';
import { besides, isEntry } from './lib/entry.mjs';
import { print, run, say, showPath, Stop, told } from './lib/say.mjs';
import { addressesIn, nameHoldsAddress, notPlain, signs } from './lib/words.mjs';

const MOST_FILES = 14; // 12 files, the preview and entry.json
const MOST_BYTES = 10_000_000;
const MOST_COMMITS = 50;
const MOST_STATES = 20;
const MOST_WORDS = 1000;
const NOTHING = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // Git's own name for a folder with nothing in it
const MOST_ENTRY = 64 * 1024; // many times what its fields may hold
// What is looked through for a mail address: at most so much of one commit or entry.json, and of all entry.json together.
const MOST_READ = 1024 * 1024;
const MOST_IN_ALL = 64 * MOST_READ;
const MOST_LOOKS = 300; // different ones
const FILE = /^[a-z0-9_-]{1,40}\.[a-z0-9]{1,5}$/;
const ENTRY = /^things\/[^/]+\/entry\.json$/; // the whole path, never only how a name ends

/** Git without the network: where something is missing it stops, and fetches nothing. */
const git = (repo, args) => gitOf(repo, args, { GIT_NO_LAZY_FETCH: '1' });

function stop(what, fix) {
  throw new Stop(what, fix);
}

/** The owner's word: a gift with a mail address in it waits. Nobody merges it, and nobody makes a commit of ours from it. */
const HOLD = say(901);
/** The same for a mail address. Whoever catches it knows by `waits` that the gift waits. */
const wait = (what) => { try { stop(what, HOLD); } catch (e) { e.waits = true; throw e; } };

/** The message in the raw bytes of a commit. Only plain text passes, and the one line end that Git puts behind it is all that falls away. */
export function messageOf(raw, what = say(902)) {
  const odd = (why) => stop(say(903, what, why), say(904));
  const long = () => stop(say(905, what, MOST_WORDS), say(906));
  const gap = raw.subarray(0, MOST_HEADER + 2).indexOf('\n\n');
  if (gap < 0 && raw.length > MOST_HEADER) stop(say(907, what), say(908));
  if (gap < 0 || raw.includes(0)) odd(say(909));
  if (/\nencoding/i.test(raw.subarray(0, gap).toString('latin1'))) odd(say(910));
  const bytes = raw.subarray(gap + 2);
  // A sign has at most four bytes, so a long one needn't be counted.
  if (bytes.length > MOST_WORDS * 4 + 1) long();
  let all = '';
  try { all = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { odd(say(911)); }
  const other = notPlain(all);
  if (other) odd(say(912, `U+${other.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`));
  const said = all.endsWith('\n') ? all.slice(0, -1) : all;
  if (signs(said) > MOST_WORDS) long();
  return said;
}

/** Whether this person's line shows a mail address that isn't one of GitHub's. */
const showsAddress = (p) => p.addresses.length > 0 || !(p.github || p.login);

/**
 * What a reader has to know of a commit before it comes into our history: that it has a name, a message, and maybe more in its header. None
 * of these words is repeated here, only how long they are: whoever reads them does so in the commit itself. Each is plain text, or it stops.
 * `shows` is called for a mail address that doesn't end the reading.
 */
export function linesOf(raw, what = say(902), shows = () => {}) {
  const made = say(908);
  const said = messageOf(raw, what);
  if (addressesIn(said).length) wait(say(913, what));
  const head = headOf(raw, (why, address) => (address ? wait(say(914, what, why)) : stop(say(915, what, why), made)));
  const lines = [];
  const who = (did, p) => {
    const from = p.github ? say(916) : p.login ? say(917) : say(918);
    const bare = showsAddress(p);
    if (bare) shows();
    lines.push(say(921, what, did, signs(p.name), from, bare ? say(919, HOLD) : say(920)));
  };
  who(say(922), head.author);
  if (head.other && !(head.committer.github && head.committer.name === 'GitHub')) who(say(923), head.committer);
  if (head.signed) lines.push(say(924, what, head.signed));
  if (head.more) {
    if (signs(head.more) > MOST_WORDS) stop(say(925, what, MOST_WORDS), made);
    const other = notPlain(head.more);
    if (other) stop(say(926, what, `U+${other.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`), made);
    if (addressesIn(head.more).length) wait(say(927, what));
    lines.push(say(928, what, signs(head.more)));
  }
  lines.push(say(929, what, signs(said)));
  return lines;
}

/** The raw bytes of a commit, measured before they are read. */
function rawOf(repo, one) {
  if (Number(git(repo, ['cat-file', '-s', one]).toString('utf8')) > MOST_HEADER + MOST_WORDS * 4 + 3) stop(say(930, one.slice(0, 12)), say(931));
  return git(repo, ['cat-file', 'commit', one]);
}

/** Our newest main, and we stand on it with nothing changed in tools/. Else it stops. */
function ourMain(repo) {
  const ask = (...a) => git(repo, a).toString('utf8').trim();
  const ours = ask('rev-parse', 'HEAD');
  if (ours !== ask('rev-parse', 'refs/remotes/origin/main')) stop(say(932), say(933));
  if (ask('status', '--porcelain', '--', 'tools')) stop(say(934), say(935));
  return ours;
}

/** Every commit from `ours` to `commit`, each with those it stands on, at most two more than we take. */
const chainOf = (repo, ours, commit) => git(repo, ['rev-list', '--topo-order', '--parents', `--max-count=${MOST_COMMITS + 2}`, `${ours}..${commit}`]).toString('utf8').split('\n').filter(Boolean).map((line) => line.split(' '));

/** The files that a commit changes: the name of each and the hash of what it holds then, which is all zeros if it is gone. */
function changesOf(repo, parent, one) {
  const pieces = git(repo, ['diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', parent, one]).toString('utf8').split('\0');
  const all = [];
  for (let i = 0; i + 1 < pieces.length; i += 2) {
    const [, mode, , blob] = pieces[i].split(' ');
    all.push({ blob, name: pieces[i + 1], file: /^1/.test(mode) && mode !== '160000', link: mode === '120000' });
  }
  return all;
}

const SHOWS = say(936);
const LONG = say(937);
const MORE = say(938);

/**
 * Looks at everything that a gift brings into our history, before anything else, so that no other mistake hides it. `waits` has for each
 * commit where something like a mail address stands, in words of ours: in the commit itself, in the name of a file, or in an entry.json. One
 * that is too long to be read counts as well, since nobody knows what stands in it. No other file is searched: each has to be made of the
 * parts that show or play it and of nothing else. `unread` has the files that aren't, and `old` counts those that stand only in an earlier
 * commit. `missing` is true if something isn't in this clone: nothing is fetched, and nothing that was found is lost.
 */
async function lookThrough(repo, chain, modules) {
  const waits = new Map(), entries = new Map(), ends = new Map(), before = new Set(), names = new Set(), unread = new Map();
  let missing = false;
  const from = async (work) => { try { await work(); } catch (e) { if (e?.constructor !== Error) throw e; missing = true; } };
  const size = (object) => Number(git(repo, ['cat-file', '-s', object]).toString('utf8'));
  const read = (object) => git(repo, ['cat-file', 'blob', object]);
  const add = (one, how) => waits.set(one, (waits.get(one) ?? new Set()).add(how));
  // Each commit comes before the one it stands on, whatever dates they say.
  for (const [one, parent = NOTHING] of chain) {
    await from(() => {
      if (size(one) > MOST_READ) { add(one, say(939, LONG)); return; }
      const raw = git(repo, ['cat-file', 'commit', one]);
      if (!headerFits(raw)) add(one, say(940, LONG));
      else if (addressInCommit(raw)) add(one, say(941, SHOWS));
    });
    // A name stays in our history too, also that of a file which a later commit takes away. So does each state of a file.
    await from(() => {
      const changes = changesOf(repo, parent, one);
      if (changes.some((c) => nameHoldsAddress(c.name))) add(one, say(942, SHOWS));
      for (const { file, link, blob, name } of changes) {
        const last = !names.has(name), base = path.posix.basename(name);
        names.add(name);
        if (/^0+$/.test(blob)) continue;
        // A repo in a repo: nothing of it is here, so nobody can read it. It isn't fetched.
        if (!file) { if (last) unread.set(name, [say(943)]); else before.add(blob); continue; }
        // The same bytes are read once, whatever they are called.
        if (base.toLowerCase() === 'entry.json') {
          if (!entries.has(blob) && entries.size < MOST_LOOKS) entries.set(blob, { commits: new Set(), now: null });
          const entry = entries.get(blob);
          if (entry) { entry.commits.add(one); if (last) entry.now = name; } else add(one, MORE);
        }
        // Each state of an entry.json is read to its last word. Of any other file only the last state is checked.
        if (last && !ENTRY.test(name)) ends.set(name, blob);
        if (!last && (link || !ENTRY.test(name))) before.add(blob);
      }
    });
  }
  let left = MOST_IN_ALL;
  for (const [blob, { commits, now }] of entries) {
    await from(() => {
      const long = size(blob);
      if (long > MOST_READ || long > left) { for (const one of commits) add(one, long > left ? MORE : say(944, LONG)); return; }
      left -= long;
      const bytes = read(blob);
      if (addressInJson(bytes)) for (const one of commits) add(one, say(944, SHOWS));
      // An earlier one has to be the text of an entry. What is wrong with the last one is said by its own check, if it is text at all.
      if (now === null && !isEntry(bytes)) before.add(blob);
      if (now !== null && !isWords(bytes)) unread.set(now, [say(945)]);
    });
  }
  // Each entry.json of the last state is one of the files too.
  let looks = [...entries.values()].filter((e) => e.now !== null && ENTRY.test(e.now)).length;
  for (const [name, blob] of ends) {
    looks += 1;
    if (looks > MOST_FILES) { unread.set(name, [say(946)]); continue; }
    await from(async () => {
      const kinds = size(blob) > MOST_BYTES ? [say(947)] : await besides(path.posix.basename(name), read(blob), modules);
      if (kinds.length) unread.set(name, kinds);
    });
  }
  const now = new Set(ends.values());
  return { waits, missing, unread, old: [...before].filter((blob) => !now.has(blob)).length };
}

/**
 * Checks the one entry that `commit` brings to `repo`. Gives the exit code: 0 if all is well, 1 if something is wrong, 2 if it was not checked
 * to its end, and 3 if the gift waits. Anything but 0 ends with a line that says not to merge it.
 */
export async function checkGift(repo, commit, io = {}) {
  try { return await readGift(repo, commit, io); } catch (e) {
    print(told(e), io.write);
    print(say(8), io.write);
    return 2;
  }
}

async function readGift(repo, commit, { write, modules }) {
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) stop(say(948), say(949));
  const ours = ourMain(repo);
  // A tag points to a commit and has a hash and words of its own.
  if (git(repo, ['cat-file', '-t', commit]).toString('utf8').trim() !== 'commit') stop(say(950), say(951));
  const chain = chainOf(repo, ours, commit);
  const { waits, missing, unread, old } = await lookThrough(repo, chain, modules);
  if (missing && !waits.size) stop(say(952), say(953));

  // Nothing is said before it is clear whether the gift waits: then nobody is told to ask the giver for anything. The second of two
  // sentences is the one without such advice.
  const said = [];
  const tell = (all, bare = all) => said.push([all, bare]);
  // The first line of a mistake says what is wrong, and the second what to do about it.
  const tellError = (e) => tell(told(e), e instanceof Stop && e.fix ? say(6, e.what) : told(e));
  // Whatever is met when a commit's words are put before the reader counts as well. So the two can't disagree.
  const shows = (one) => { if (!waits.has(one)) waits.set(one, new Set([say(939, SHOWS)])); };
  let inFile = false, failed = null, end = { code: 1, refused: 0 };
  // Everything else is looked at all the same, as far as it can be.
  try { end = await checkChain(repo, commit, ours, chain, { tell, tellError, address: () => { inFile = true; }, shows, modules }); } catch (e) { failed = e; }

  const waiting = waits.size > 0 || inFile;
  // Nobody knows what stands in something that nobody reads, so nobody writes to the giver about it.
  const silent = waiting || unread.size > 0 || old > 0;
  if (silent && failed) tellError(failed);
  for (const [one, all] of waits) for (const how of all) print(say(955, one.slice(0, 12), how, HOLD), write);
  for (const [name, kinds] of [...unread].slice(0, MOST_STATES)) print(say(956, showPath(name), kinds.slice(0, 3).reduce((a, b) => say(3, a, b))), write);
  if (silent && missing) print(say(957), write);
  for (const [all, bare] of said) print(silent ? bare : all, write);
  // The last line is the one that people read, so it says what counts most.
  if (waiting) {
    const sure = [...waits.values()].filter((all) => [...all].some((how) => how.startsWith(SHOWS))).length, may = waits.size - sure;
    const who = sure ? say(962, sure, sure === 1 ? say(959) : say(960), may ? say(961, may) : '') : inFile ? say(963) : say(964, may);
    print(say(965, who), write);
    return 3;
  }
  if (silent) {
    const why = [unread.size && say(968, unread.size, unread.size === 1 ? say(966) : say(967)), old && say(971, old, old === 1 ? say(969) : say(970))].filter(Boolean).reduce((a, b) => say(5, a, b));
    print(say(972, why), write);
    return 3;
  }
  if (failed) throw failed;
  if (end.code === 2) {
    print(say(8), write);
    return 2;
  }
  if (!end.refused) {
    if (end.code) print(say(7), write);
    return end.code;
  }
  print(say(973, end.refused), write);
  return end.code || 1;
}

async function checkChain(repo, commit, ours, chain, { tell, tellError, address, shows, modules }) {
  const ask = (...a) => git(repo, a).toString('utf8').trim();

  // Every commit of the gift comes into our history, not only the last one, so each has to keep to the one folder. And each stands on
  // exactly one other: a merge can look small beside one of its two and still take away what the other one brought.
  if (chain.length === 0) stop(say(974), say(975));
  if (chain.length > MOST_COMMITS) stop(say(976, MOST_COMMITS), chain.length > MOST_COMMITS + 1 ? say(977, chain.length) : say(978));
  const ids = new Set();
  const states = new Set();
  // The commits that may not come into our history, whatever their files are like.
  const refused = new Set();
  for (const [one, ...parents] of chain) {
    if (parents.length !== 1) stop(say(979, one), say(980));
    for (const { blob, name } of changesOf(repo, parents[0], one)) {
      const m = /^things\/([a-z0-9-]{3,40})\/([^/]+)$/.exec(name);
      if (!m) stop(say(981, showPath(name)), say(982));
      ids.add(m[1]);
      if (ids.size > 1) stop(say(983), say(984));
      if (/^0+$/.test(blob)) continue;
      states.add(`${blob} ${m[2]}`);
      if (m[2] === 'entry.json' && Number(ask('cat-file', '-s', blob)) > MOST_ENTRY) stop(say(985, MOST_ENTRY / 1024, one.slice(0, 12)), say(986));
    }
  }
  if (ids.size !== 1) stop(say(987), say(988));
  const [id] = ids;
  if (ask('ls-tree', '--name-only', ours, '--', `things/${id}`)) stop(say(989, showPath(id)), say(990));
  const names = [...listEntryFiles(repo, commit, id, git)];
  if (names.length === 0 || names.length > MOST_FILES) stop(say(991, showPath(id), names.length), say(992, MOST_FILES));
  for (const name of names) {
    if (!FILE.test(name)) stop(say(993, showPath(name)), say(994));
    states.delete(`${ask('rev-parse', `${commit}:things/${id}/${name}`)} ${name}`);
  }
  let bytes = 0;
  for (const name of names) bytes += Number(ask('cat-file', '-s', `${commit}:things/${id}/${name}`));
  if (!(bytes <= MOST_BYTES)) stop(say(995, showPath(id)), say(996));

  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-'));
  try {
    const folder = path.join(place, 'things', id);
    fs.mkdirSync(folder, { recursive: true });
    for (const name of names) fs.writeFileSync(path.join(folder, name), git(repo, ['cat-file', 'blob', `${commit}:things/${id}/${name}`]), { flag: 'wx' });
    tell(say(997, showPath(id), commit, ours));
    tell(say(998));
    // A commit's words come into our history with it, and people and agents read them there. So the reader has to do it first.
    for (const [one] of chain) {
      try {
        for (const line of linesOf(rawOf(repo, one), say(9, one.slice(0, 12)), () => shows(one))) tell(line);
      } catch (e) {
        if (!(e instanceof Stop)) throw e;
        if (e.waits) shows(one);
        refused.add(one);
        tellError(e);
      }
    }
    for (const state of [...states].slice(0, MOST_STATES)) {
      const name = showPath(state.split(' ').slice(1).join(' '));
      tell(say(1004, name), say(999, name));
    }
    if (states.size > MOST_STATES) tell(say(1005, states.size - MOST_STATES), say(1001, states.size - MOST_STATES));
    const code = await check([`things/${id}`], { cwd: place, write: (text) => tell(text.trimEnd()), address, modules });
    return { code, refused: refused.size };
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run(() => checkGift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), process.argv[2]), 2);
}
