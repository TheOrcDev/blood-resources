#!/usr/bin/env node
// Checks a gift with the tools of our own main, never with the giver's: node tools/check-gift.mjs COMMIT
// The commit is only read through Git. Nothing of it is checked out and nothing of it runs.
// With --show it lays out the pictures and sounds of a good gift in a new folder of its own, each picture written anew, for the one who reads it.
// A gift is one commit on top of main that brings plain files into one folder of things/. Each end but 0 says not to merge it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main as check } from './check.mjs';
import { git as gitOf } from './index.mjs';
import { addressInCommit, headerFits, headOf, MOST_HEADER } from './lib/commit.mjs';
import { addressInJson, isWords } from './lib/json.mjs';
import { besides } from './lib/entry.mjs';
import { picturesIn } from './lib/glb.mjs';
import { paint, pointsIn } from './lib/paint.mjs';
import { rewrite } from './lib/sound.mjs';
import { print, run, say, showPath, started, Stop, told } from './lib/say.mjs';
import { addressesIn, bytesHoldAddress, nameHoldsAddress, notPlain, signs } from './lib/words.mjs';

const MOST_FILES = 14; // 12 files, the preview and entry.json
const MOST_BYTES = 10_000_000;
const MOST_LINES = 20;
const MOST_POINTS = 100_000_000; // so many points are laid out of one gift, all its pictures together
const MOST_WORDS = 1000;
const MOST_ENTRY = 64 * 1024; // many times what its fields may hold
const MOST_READ = 1024 * 1024; // so much of its commit or of entry.json is looked through for a mail address
const FILE = /^[a-z0-9_-]{1,40}\.[a-z0-9]{1,5}$/;
const PLACE = /^things\/([a-z0-9-]{3,40})\/([^/]+)$/;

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

/**
 * Whether the commit is main's own one with these files put in, as Git itself writes it, to the last bit. So nothing else is in it that a list
 * of changes doesn't name: a folder with nothing in it, a name twice, or an odd mode. All that is written lands in a place of its own.
 */
function isWhole(repo, parent, commit, id, files) {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-')), objects = path.join(place, 'objects');
  try {
    fs.mkdirSync(objects);
    const ask = (...a) => gitOf(repo, a, { GIT_NO_LAZY_FETCH: '1', GIT_INDEX_FILE: path.join(place, 'index'), GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: ours }).toString('utf8').trim();
    const ours = git(repo, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']).toString('utf8').trim();
    ask('read-tree', parent);
    try { ask('update-index', '--add', ...[...files].flatMap(([name, blob]) => ['--cacheinfo', `100644,${blob},things/${id}/${name}`])); } catch { return false; }
    return ask('write-tree', '--missing-ok') === git(repo, ['rev-parse', `${commit}^{tree}`]).toString('utf8').trim();
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

/**
 * What a gift brings: the folder in things/ and its files, each with its name and the hash of its bytes. Or `why` it has another shape. Only
 * one shape is taken: a single commit on top of one of main, in which each change adds or changes a plain file in one folder of things/. So
 * nothing can lie underneath it, and nothing is searched in any other shape.
 */
function shapeOf(repo, ours, commit) {
  const ask = (...a) => git(repo, a).toString('utf8');
  if (ask('rev-parse', '--is-shallow-repository').trim() !== 'false') stop(say(952), say(953));
  const chain = ask('rev-list', '--parents', '--max-count=2', `${ours}..${commit}`).split('\n').filter(Boolean);
  if (chain.length === 0) stop(say(974), say(975));
  if (chain.length > 1) return { why: say(976) };
  const [, ...parents] = chain[0].split(' ');
  if (parents.length !== 1) return { why: say(979) };
  const files = new Map(), ids = new Set();
  const pieces = ask('diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', parents[0], commit).split('\0');
  for (let i = 0; i + 1 < pieces.length; i += 2) {
    const [before, mode, , blob, how] = pieces[i].split(' '), at = PLACE.exec(pieces[i + 1]);
    if (how === 'D') return { why: say(977) };
    if (!/^[AM]$/.test(how) || mode !== '100644' || !/^:(?:000000|100644)$/.test(before)) return { why: say(978) };
    if (!at) return { why: say(981) };
    ids.add(at[1]);
    if (ids.size > 1) return { why: say(983) };
    // The same name twice in one folder: no honest Git writes that.
    if (files.has(at[2])) return { why: say(978) };
    files.set(at[2], blob);
  }
  if (ids.size === 0) return { why: say(987) };
  const [id] = ids;
  if (files.size <= MOST_FILES && !isWhole(repo, parents[0], commit, id, files)) return { why: say(978) };
  return { id, files, there: [ours, parents[0]].some((one) => ask('ls-tree', '--name-only', one, '--', `things/${id}`).trim()) };
}

const SHOWS = say(936);
const LONG = say(937);

/**
 * Looks for what makes a gift wait, before anything else, so that no other mistake hides it. `waits` says where something like a mail address
 * stands: in its commit, in the name of a file or in entry.json. One that is too long to be read counts as well, since nobody knows what
 * stands in it. Any other file has to be made of the parts that show or play it and of nothing else, and `unread` has those that aren't. Under
 * that lies one net: the plain bytes of each whole file are searched once. `missing` is true if something isn't in this clone: nothing is fetched, and nothing that was found is lost.
 */
async function lookThrough(repo, commit, files, modules) {
  const waits = new Set(), unread = new Map();
  let missing = false;
  const from = async (work) => { try { await work(); } catch { missing = true; } };
  const size = (object) => Number(git(repo, ['cat-file', '-s', object]).toString('utf8'));
  const read = (object) => git(repo, ['cat-file', 'blob', object]);
  if (size(commit) > MOST_READ) waits.add(say(939, LONG));
  else {
    const raw = git(repo, ['cat-file', 'commit', commit]);
    if (!headerFits(raw)) waits.add(say(940, LONG));
    else if (addressInCommit(raw)) waits.add(say(941, SHOWS));
  }
  if ([...files.keys()].some(nameHoldsAddress)) waits.add(say(942, SHOWS));
  const entry = files.get('entry.json');
  if (entry) await from(() => {
    if (size(entry) > MOST_READ) { waits.add(say(944, LONG)); return; }
    const bytes = read(entry);
    if (addressInJson(bytes)) waits.add(say(944, SHOWS));
    if (!isWords(bytes)) unread.set('entry.json', [say(945)]);
  });
  let looks = entry ? 1 : 0;
  for (const [name, blob] of files) {
    if (name === 'entry.json') continue;
    looks += 1;
    if (looks > MOST_FILES) { unread.set(name, [say(946)]); continue; }
    await from(async () => {
      if (size(blob) > MOST_BYTES) { unread.set(name, [say(947)]); return; }
      const bytes = read(blob);
      if (bytesHoldAddress(bytes)) waits.add(say(943, SHOWS));
      const kinds = await besides(name, bytes, modules);
      if (kinds.length) unread.set(name, kinds);
    });
  }
  return { waits, unread, missing };
}

/**
 * Checks the one entry that `commit` brings to `repo`. Gives the exit code: 0 if all is well, 1 if it can't be merged, whatever the reason, 2 if
 * it was not checked to its end, and 3 if it waits, since a mail address shows or may show. In doubt between 1 and 3 it is 3. Anything but 0
 * ends with a line that says not to merge it.
 */
export async function checkGift(repo, commit, io = {}) {
  try { return await readGift(repo, commit, io); } catch (e) {
    // Nobody may be there to read it any more. Then the code alone says it.
    try { print(told(e), io.write); print(say(8), io.write); } catch { return 2; }
    return 2;
  }
}

async function readGift(repo, commit, { write, modules, show, slip }) {
  if (slip) stop(say(1007), say(1008));
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) stop(say(948), say(949));
  const ours = ourMain(repo);
  // A tag points to a commit and has a hash and words of its own.
  if (git(repo, ['cat-file', '-t', commit]).toString('utf8').trim() !== 'commit') stop(say(950), say(951));
  const shape = shapeOf(repo, ours, commit);
  if (shape.why) {
    print(say(6, shape.why), write);
    print(say(980), write);
    return 1;
  }
  const { waits, unread, missing } = await lookThrough(repo, commit, shape.files, modules);
  if (missing && !waits.size && !unread.size) stop(say(952), say(953));

  // Nothing is said before it is clear whether the gift waits: then nothing says how it could be mended. The second of two
  // sentences is the one without that.
  const said = [];
  let shown = null;
  const tell = (all, bare = all) => said.push([all, bare]);
  // The first line of a mistake says what is wrong, and the second what to do about it.
  const tellError = (e) => { broken ||= !(e instanceof Stop); tell(told(e), e instanceof Stop && e.fix ? say(6, e.what) : told(e)); };
  let inFile = false, refused = false, broken = missing, code = 1;
  tell(say(997, showPath(shape.id), commit, ours));
  tell(say(998));
  // A commit's words come into our history with it, and people and agents read them there. So the reader has to do it first. Whatever is met
  // here counts as well, so what is looked for and what is shown can't disagree.
  try {
    for (const line of linesOf(rawOf(repo, commit), say(9, commit.slice(0, 12)), () => waits.add(say(939, SHOWS)))) tell(line);
  } catch (e) {
    tellError(e);
    if (e.waits) waits.add(say(939, SHOWS));
    refused = true;
  }
  // Everything else is looked at all the same, as far as it can be.
  if (missing) tell(say(957));
  else try { code = await checkFiles(repo, shape, { tell, address: () => { inFile = true; }, modules }); } catch (e) { tellError(e); }

  const silent = waits.size > 0 || inFile || unread.size > 0;
  // Only of a gift that is good from end to end, and before its first line: if that goes wrong, the check wasn't done to its end. What is
  // laid out stands right behind the sentence that says to look at it.
  if (show && !silent && !broken && !refused && code === 0) {
    shown = layOut(repo, shape.files);
    said.splice(2, 0, ...shown.lines.map((line) => [line, line]));
  }
  for (const how of waits) print(say(955, commit.slice(0, 12), how, HOLD), write);
  for (const [name, kinds] of [...unread].slice(0, MOST_LINES)) print(say(956, showPath('things', shape.id, name), kinds.slice(0, 3).reduce((a, b) => say(3, a, b))), write);
  // Whoever can't read the lines to the last one doesn't know how it ended: then what was laid out goes away again.
  try { for (const [all, bare] of said) print(silent ? bare : all, write); } catch (e) {
    if (shown) fs.rmSync(shown.done, { recursive: true, force: true });
    throw e;
  }
  // The last line is the one that people read, so it says what counts most.
  if (waits.size || inFile) {
    print(say(965, [...waits].some((how) => how.startsWith(SHOWS)) ? say(962) : inFile ? say(963) : say(964)), write);
    return 3;
  }
  // Nobody knows what stands in something that nobody reads, so nobody writes to the giver about it.
  if (unread.size) {
    print(say(972, say(968, unread.size, unread.size === 1 ? say(966) : say(967))), write);
    return 3;
  }
  if (broken || code === 2) {
    print(say(8), write);
    return 2;
  }
  if (!refused && code === 0) return 0;
  print(refused ? say(973) : say(7), write);
  return 1;
}

/** The pictures of a file of a gift, each one once: of a picture itself, of a model those inside it. */
const picturesOf = (name, bytes) => (name.endsWith('.glb') ? picturesIn(bytes) : /\.(?:png|jpg)$/.test(name) ? [{ bytes }] : []);

/**
 * Lays out the pictures and sounds of a gift under names of our own, 01.png or 02.wav, and gives the folder and the lines that say what each one is. Pictures
 * are unpacked and written anew, and so is a WAV. An MP3 is copied: it holds only frames that the check has read. One after the other, in a
 * folder that gets its name when all of it is there. If anything goes wrong, nothing stays.
 */
function layOut(repo, files) {
  const read = (blob) => git(repo, ['cat-file', 'blob', blob]), all = [...files].filter(([name]) => name !== 'entry.json'), lines = [];
  // How much it will be is known from the heads, before anything is unpacked.
  let points = 0;
  for (const [name, blob] of all) for (const picture of picturesOf(name, read(blob))) points += pointsIn(picture.bytes);
  if (points > MOST_POINTS) stop(say(1002, Math.ceil(points / 1e6), MOST_POINTS / 1e6), say(1003));
  const above = fs.realpathSync(os.tmpdir()), from = path.relative(fs.realpathSync(repo), above);
  if (!(from === '..' || from.startsWith(`..${path.sep}`) || path.isAbsolute(from))) stop(say(1000), say(1001));
  const place = fs.mkdtempSync(path.join(above, 'gift-part-')), done = place.replace(/gift-part-([^/\\]*)$/, 'gift-show-$1');
  try {
    let n = 0;
    const put = (name, bytes) => { fs.writeFileSync(path.join(place, name), bytes, { flag: 'wx' }); return showPath(name); };
    for (const [name, blob] of all) {
      const bytes = read(blob), ending = path.extname(name), pictures = picturesOf(name, bytes);
      for (const { bytes: picture, index } of pictures) {
        const number = String(n += 1).padStart(2, '0');
        for (const part of paint(picture)) {
          const file = put(`${number}${part.name}.png`, part.bytes);
          lines.push(part.name === '-through-fine' ? say(1011, file) : part.name === '-through' ? say(1009, file) : part.name ? say(1010, file) : index === undefined ? say(1004, file, showPath(name)) : say(1005, file, index, showPath(name)));
        }
      }
      if (ending === '.wav' || ending === '.mp3') lines.push(say(1004, put(`${String(n += 1).padStart(2, '0')}${ending}`, ending === '.wav' ? rewrite(bytes) : bytes), showPath(name)));
    }
    fs.renameSync(place, done);
    return { done, lines: [...lines, say(1006, showPath(path.basename(done)))] };
  } catch (e) {
    fs.rmSync(place, { recursive: true, force: true });
    throw e;
  }
}

/** Puts the files of a gift into an empty place and runs the check of an entry on them. Gives its exit code. */
async function checkFiles(repo, { id, files, there }, { tell, address, modules }) {
  if (there) stop(say(989, showPath(id)), say(990));
  if (files.size > MOST_FILES) stop(say(991, showPath(id), files.size), say(992, MOST_FILES));
  let bytes = 0;
  for (const [name, blob] of files) {
    if (!FILE.test(name)) stop(say(993, showPath(name)), say(994));
    const size = Number(git(repo, ['cat-file', '-s', blob]).toString('utf8'));
    if (name === 'entry.json' && size > MOST_ENTRY) stop(say(985, MOST_ENTRY / 1024), say(986));
    bytes += size;
  }
  if (!(bytes <= MOST_BYTES)) stop(say(995, showPath(id)), say(996));
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-'));
  try {
    const folder = path.join(place, 'things', id);
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, blob] of files) fs.writeFileSync(path.join(folder, name), git(repo, ['cat-file', 'blob', blob]), { flag: 'wx' });
    return await check([`things/${id}`], { cwd: place, write: (text) => tell(text.trimEnd()), address, modules });
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

/** COMMIT, and --show if somebody wants it. Anything else is a slip, and is not guessed at. */
function main([commit, flag, ...more]) {
  const slip = (flag !== undefined && flag !== '--show') || more.length > 0;
  return checkGift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), commit, { show: flag === '--show', slip });
}

if (started(import.meta.url)) run(() => main(process.argv.slice(2)), 2);
