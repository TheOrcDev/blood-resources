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
import { addressInCommit, headerFits, headOf, MOST_HEADER } from './lib/commit.mjs';
import { addressInJson, isWords } from './lib/json.mjs';
import { besides, isEntry } from './lib/entry.mjs';
import { addressesIn, codeOf, nameHoldsAddress, notPlain, showPath, signs } from './lib/words.mjs';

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
  throw new IndexError(`WRONG  ${what}\n       ${fix}`);
}

/** The owner's word: a gift with a mail address in it waits. Nobody merges it, and nobody makes a commit of ours from it. */
const HOLD = 'It is not shown here. The gift waits: it is not merged, and no commit of ours takes its place.';
/** The same for a mail address. Whoever catches it knows by `waits` that the gift waits. */
const wait = (what) => { try { stop(what, HOLD); } catch (e) { e.waits = true; throw e; } };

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
  if (other) odd(`it holds the sign ${codeOf(other)}`);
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
export function wordsOf(raw, what = 'the commit', shows = () => {}) {
  const made = 'Ask for a single commit, made with Git or on GitHub.';
  const said = messageOf(raw, what);
  if (addressesIn(said).length) wait(`${what} has a mail address in its message, or something like one`);
  const head = headOf(raw, (why, address) => (address ? wait(`${what}: ${why}`) : stop(`${what} has a header that we don't take: ${why}`, made)));
  const lines = [];
  const who = (did, p) => {
    const from = p.github ? 'with the address of GitHub itself' : p.login ? 'with a hidden address of GitHub' : "with a mail address that isn't GitHub's hidden one, not shown here";
    const bare = showsAddress(p);
    if (bare) shows();
    lines.push(`LOOK  ${what} was ${did} under a name of ${signs(p.name)} signs, ${from}\n       ${bare ? `Don't merge it: the address would stay in our history for all to see. ${HOLD}` : 'The name stays in our history. Anybody can write any name there. Read it in the commit: is it that of the giver?'}\n`);
  };
  who('made', head.author);
  if (head.other && !(head.committer.github && head.committer.name === 'GitHub')) who('put in', head.committer);
  if (head.signed) lines.push(`LOOK  ${what} is signed, with ${head.signed} letters that nobody read\n       They stay in our history. This check doesn't prove whose they are, or that they say nothing. GitHub says "Verified" beside a commit if it knows.\n`);
  if (head.more) {
    if (signs(head.more) > MOST_WORDS) stop(`${what} has more than ${MOST_WORDS} signs in its header that Git doesn't need`, made);
    const other = notPlain(head.more);
    if (other) stop(`${what} has a header that we don't take: it holds the sign ${codeOf(other)}`, made);
    if (addressesIn(head.more).length) wait(`${what} has a mail address in its header beside those of its makers, or something like one`);
    lines.push(`LOOK  ${what} holds ${signs(head.more)} signs more in its header than Git needs\n       Nobody sees them on GitHub, and they stay in our history. Some tools write a mark there. Read them in the commit: are there words in it?\n`);
  }
  lines.push(`LOOK  ${what} has a message of ${signs(said)} signs\n       It stays in our history. Read it in the commit: are these plain words about the gift?\n`);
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

const SHOWS = 'shows something like a mail address';
const LONG = 'is longer than anybody reads here, and a mail address may stand';
const MORE = 'holds more than is looked through here, and a mail address may stand in entry.json';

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
      if (size(one) > MOST_READ) { add(one, `${LONG} in its own words`); return; }
      const raw = git(repo, ['cat-file', 'commit', one]);
      if (!headerFits(raw)) add(one, `${LONG} in its header`);
      else if (addressInCommit(raw)) add(one, `${SHOWS} in its own words: its makers, its header or its message`);
    });
    // A name stays in our history too, also that of a file which a later commit takes away. So does each state of a file.
    await from(() => {
      const changes = changesOf(repo, parent, one);
      if (changes.some((c) => nameHoldsAddress(c.name))) add(one, `${SHOWS} in the name of a file`);
      for (const { file, link, blob, name } of changes) {
        const last = !names.has(name), base = path.posix.basename(name);
        names.add(name);
        if (/^0+$/.test(blob)) continue;
        // A repo in a repo: nothing of it is here, so nobody can read it. It isn't fetched.
        if (!file) { if (last) unread.set(name, ['it is no picture, sound or model that we take']); else before.add(blob); continue; }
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
      if (long > MOST_READ || long > left) { for (const one of commits) add(one, long > left ? MORE : `${LONG} in entry.json`); return; }
      left -= long;
      const bytes = read(blob);
      if (addressInJson(bytes)) for (const one of commits) add(one, `${SHOWS} in entry.json`);
      // An earlier one has to be the text of an entry. What is wrong with the last one is said by its own check, if it is text at all.
      if (now === null && !isEntry(bytes)) before.add(blob);
      if (now !== null && !isWords(bytes)) unread.set(now, ['it is no plain text']);
    });
  }
  // Each entry.json of the last state is one of the files too.
  let looks = [...entries.values()].filter((e) => e.now !== null && ENTRY.test(e.now)).length;
  for (const [name, blob] of ends) {
    looks += 1;
    if (looks > MOST_FILES) { unread.set(name, ['there are more files than anybody reads here']); continue; }
    await from(async () => {
      const kinds = size(blob) > MOST_BYTES ? ['it is over 10 MB'] : await besides(path.posix.basename(name), read(blob), modules);
      if (kinds.length) unread.set(name, kinds);
    });
  }
  const now = new Set(ends.values());
  return { waits, missing, unread, old: [...before].filter((blob) => !now.has(blob)).length };
}

/** Checks the one entry that `commit` brings to `repo`. Gives the exit code of the check, or 3 if the gift waits. */
export async function checkGift(repo, commit, io = {}) {
  const write = io.write || ((s) => process.stdout.write(s));
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) stop('that is no whole commit', 'Name all 40 signs of its hash, so that nobody can change what is read.');
  const ours = ourMain(repo);
  // A tag points to a commit and has a hash and words of its own.
  if (git(repo, ['cat-file', '-t', commit]).toString('utf8').trim() !== 'commit') stop('that is the hash of something else than a commit', 'Name the hash of the commit itself.');
  const chain = chainOf(repo, ours, commit);
  const { waits, missing, unread, old } = await lookThrough(repo, chain, io.modules);
  if (missing && !waits.size) stop('not all of it is in this clone', 'Fetch it again into a whole clone. Nothing was checked.');

  // Nothing is said before it is clear whether the gift waits: then nobody is told to ask the giver for anything. The second of two
  // pieces is such advice.
  const said = [];
  const say = (text, advice = '') => said.push([text, advice]);
  // The first line of a mistake says what is wrong, and the others what to do about it.
  const sayError = (e) => {
    const [what, ...fix] = e instanceof IndexError ? e.message.split('\n') : ['WRONG  something went wrong that this check does not know'];
    say(what, fix.map((line) => `\n${line}`).join(''));
  };
  // Whatever is met when a commit's words are put before the reader counts as well. So the two can't disagree.
  const shows = (one) => { if (!waits.has(one)) waits.set(one, new Set([`${SHOWS} in its own words`])); };
  let inFile = false, failed = null, end = { code: 1, refused: 0 };
  // Everything else is looked at all the same, as far as it can be.
  try { end = await checkChain(repo, commit, ours, chain, { say, sayError, address: () => { inFile = true; }, shows, modules: io.modules }); } catch (e) { failed = e; }

  const waiting = waits.size > 0 || inFile;
  // Nobody knows what stands in something that nobody reads, so nobody writes to the giver about it.
  const silent = waiting || unread.size > 0 || old > 0;
  if (silent && failed) sayError(failed);
  for (const [one, all] of waits) for (const how of all) write(`WRONG  commit ${one.slice(0, 12)} ${how}\n       ${HOLD}\n`);
  for (const [name, kinds] of [...unread].slice(0, MOST_STATES)) write(`WRONG  "${showPath(name)}" holds something besides what shows or plays it: ${kinds.slice(0, 3).join('; ')}\n       This file carries more than the picture, the sound or the model. Save it again without metadata.\n`);
  if (silent && missing) write('WRONG  not all of it is in this clone, so more may be wrong in it\n');
  for (const [text, advice] of said) write(`${text}${silent ? '' : advice}\n`);
  // The last line is the one that people read, so it says what counts most.
  if (waiting) {
    const sure = [...waits.values()].filter((all) => [...all].some((how) => how.startsWith(SHOWS))).length, may = waits.size - sure;
    const who = sure ? `${sure} of its commits ${sure === 1 ? 'shows' : 'show'}${may ? `, and ${may} more may show,` : ''}` : inFile ? 'one of its files says' : `${may} of its commits may show`;
    write(`WRONG  Don't merge this gift, however well its files are\n       The gift waits: ${who} something like a mail address. It is not merged, and no commit of ours takes its place.\n`);
    return 3;
  }
  if (silent) {
    const why = [unread.size && `${unread.size} of its files ${unread.size === 1 ? 'holds' : 'hold'} something that nobody reads`, old && `${old} ${old === 1 ? 'stands' : 'stand'} only in an earlier commit`].filter(Boolean).join(', and ');
    write(`WRONG  Don't merge this gift, however well its files are\n       Nobody writes to the giver, no comment and no review: ${why}. A mail address may stand there. No commit of ours takes its place.\n`);
    return 3;
  }
  if (failed) throw failed;
  if (!end.refused) return end.code;
  write(`WRONG  Don't merge this gift, however well its files are\n       ${end.refused} of its commits can't come into our history, see above. Ask for a single commit, made with Git or on GitHub.\n`);
  return end.code || 1;
}

async function checkChain(repo, commit, ours, chain, { say, sayError, address, shows, modules }) {
  const ask = (...a) => git(repo, a).toString('utf8').trim();

  // Every commit of the gift comes into our history, not only the last one, so each has to keep to the one folder. And each stands on
  // exactly one other: a merge can look small beside one of its two and still take away what the other one brought.
  if (chain.length === 0) stop('there is nothing new in it', 'It is on main already.');
  if (chain.length > MOST_COMMITS) stop(`it has more than ${MOST_COMMITS} commits`, chain.length > MOST_COMMITS + 1 ? `Read this one by hand. Only ${chain.length} were looked through for a mail address, and there may be more: if one shows it, the gift waits.` : 'Read this one by hand. All of them were looked through for a mail address.');
  const ids = new Set();
  const states = new Set();
  // The commits that may not come into our history, whatever their files are like.
  const refused = new Set();
  for (const [one, ...parents] of chain) {
    if (parents.length !== 1) stop(`${one} is a merge, or stands on nothing`, 'Ask for the work as commits of its own on the newest main, without a merge.');
    for (const { blob, name } of changesOf(repo, parents[0], one)) {
      const m = /^things\/([a-z0-9-]{3,40})\/([^/]+)$/.exec(name);
      if (!m) stop(`"${showPath(name)}": a gift changes only its own folder in things/, in each of its commits`, 'Read this one by hand. Nothing was checked.');
      ids.add(m[1]);
      if (ids.size > 1) stop('it changes more than one thing, and a gift is one', 'Ask for one pull request for each.');
      if (/^0+$/.test(blob)) continue;
      states.add(`${blob} ${m[2]}`);
      if (m[2] === 'entry.json' && Number(ask('cat-file', '-s', blob)) > MOST_ENTRY) stop(`entry.json has more than ${MOST_ENTRY / 1024} KB in ${one.slice(0, 12)}, and nobody reads that`, 'Ask for a single commit with the fields of docs/entry.md.');
    }
  }
  if (ids.size !== 1) stop('it changes nothing', 'Ask for a single commit with the files of docs/entry.md.');
  const [id] = ids;
  if (ask('ls-tree', '--name-only', ours, '--', `things/${id}`)) stop(`"things/${id}" is there already`, 'A new thing needs a name of its own. A wanted change of an old one is read by hand.');
  const names = [...listEntryFiles(repo, commit, id, git)];
  if (names.length === 0 || names.length > MOST_FILES) stop(`"things/${id}" has ${names.length} files`, `1 to ${MOST_FILES} are taken, with the preview and entry.json.`);
  for (const name of names) {
    if (!FILE.test(name)) stop(`"${showPath(name)}": that is not a name we take`, 'Use a to z, digits, - and _, up to 40 signs, then the ending.');
    states.delete(`${ask('rev-parse', `${commit}:things/${id}/${name}`)} ${name}`);
  }
  let bytes = 0;
  for (const name of names) bytes += Number(ask('cat-file', '-s', `${commit}:things/${id}/${name}`));
  if (!(bytes <= MOST_BYTES)) stop(`"things/${id}" is over 10 MB`, 'Make its files smaller.');

  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-'));
  try {
    const folder = path.join(place, 'things', id);
    fs.mkdirSync(folder, { recursive: true });
    for (const name of names) fs.writeFileSync(path.join(folder, name), git(repo, ['cat-file', 'blob', `${commit}:things/${id}/${name}`]), { flag: 'wx' });
    say(`"things/${id}" at ${commit}, read by the check of ${ours}`);
    say('LOOK  a picture or a sound may still show or say a mail address\n       No check sees that. Look at them and listen yourself.');
    // A commit's words come into our history with it, and people and agents read them there. So the reader has to do it first.
    for (const [one] of chain) {
      try {
        say(wordsOf(rawOf(repo, one), `commit ${one.slice(0, 12)}`, () => shows(one)).trimEnd());
      } catch (e) {
        if (!(e instanceof IndexError)) throw e;
        if (e.waits) shows(one);
        refused.add(one);
        sayError(e);
      }
    }
    for (const state of [...states].slice(0, MOST_STATES)) {
      say(`LOOK  "${showPath(state.split(' ').slice(1).join(' '))}": an earlier commit of the gift holds it in another state, which nobody checked\n       It would stay in our history.`, ' Ask for a single commit.');
    }
    if (states.size > MOST_STATES) say(`LOOK  and ${states.size - MOST_STATES} more files in another state`, '\n       Ask for a single commit.');
    let checked = '';
    const code = await check([`things/${id}`], { cwd: place, write: (s) => { checked += s; }, address, modules });
    say(checked.trimEnd());
    return { code, refused: refused.size };
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  checkGift(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), process.argv[2]).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err instanceof IndexError ? err.message : 'STOPPED  something went wrong that this check does not know. Nothing was decided.'); process.exitCode = 2; },
  );
}
