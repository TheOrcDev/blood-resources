// What Git on the giver's own computer puts into their commits. They should hear it before others see it: nobody writes to them about it later.
// It asks Git and changes nothing. What it finds is never shown, only what to put right.
import fs from 'node:fs';
import path from 'node:path';
import { git } from '../index.mjs';
import { addressInCommit, headerFits, headOf } from './commit.mjs';
import { signatureOf } from './github-signature.mjs';
import { say, showPath, Stop } from './say.mjs';
import { isWhole } from './tree.mjs';

/** Whether the head of a commit has only what Git itself needs, and maybe a signature. */
const plain = (bytes) => { try { return !headOf(bytes, (why) => { throw new Stop(why); }).unknown; } catch { return false; } };

/**
 * Whether the commit is its parent with just those files put in that lie in the folder, each byte for byte. Only then the check of the folder
 * says something about the commit. The whole tree is made anew and compared, as it is for a gift, so nothing else can stand in it: no file, no
 * folder with nothing in it, no name that looks like another.
 */
function same(raw, commit, top, id) {
  const [, ...parents] = raw('rev-list', '--parents', '--max-count=1', commit).toString('utf8').trim().split(' ');
  if (parents.length !== 1) return false;
  const files = new Map();
  for (const name of fs.readdirSync(path.join(top, 'things', id))) {
    const file = path.join(top, 'things', id, name);
    if (!/^[\w.-]+$/.test(name) || !fs.lstatSync(file).isFile()) return false;
    const mine = fs.readFileSync(file), blob = raw('rev-parse', '--verify', `${commit}:things/${id}/${name}`).toString('utf8').trim(), sent = raw('cat-file', 'blob', blob);
    // Git writes the line ends of entry.json its own way, as .gitattributes says.
    if (!sent.equals(mine) && !(name === 'entry.json' && sent.equals(Buffer.from(mine.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')))) return false;
    files.set(name, blob);
  }
  return isWhole(top, parents[0], commit, id, files);
}

/** Whether main has a thing of that name already, or had it where the commit stands. Such a gift is refused. */
const there = (raw, places, id) => places.some((one) => raw('ls-tree', '--name-only', '--full-tree', one, '--', `things/${id}`).length > 0);

/**
 * Our sentences about the one folder of a gift and the repo around it: `wrong` has what makes a gift wait or keeps it out, `looks` the
 * rest. Before a push (`ready`) it is wrong as well if something couldn't be read, or if there is no commit yet. Something good is said only if
 * the folder itself is well (`good`): what is wrong in it stands in the commit too.
 */
export function ownCommits(folder, good, ready = false) {
  const wrong = [], looks = [], unread = (what, fix) => (ready ? wrong.push(say(2, what, fix)) : looks.push(say(879, what, fix)));
  if (!fs.existsSync(folder)) { if (ready) wrong.push(say(2, say(893), say(898))); return { wrong, looks }; }
  let top = folder;
  const raw = (...a) => git(top, a, { GIT_NO_LAZY_FETCH: '1' });
  const ask = (...a) => { try { return raw(...a).toString('utf8').trim(); } catch { return null; } };
  if (ask('rev-parse', '--is-inside-work-tree') !== 'true') { unread(say(880), say(878)); return { wrong, looks }; }
  top = fs.realpathSync(ask('rev-parse', '--show-toplevel'));
  const place = path.relative(top, fs.realpathSync(folder)).split(path.sep).join('/');

  // The head of the next commit, as Git would write it. So the same rule reads it that reads a gift.
  const [author, committer] = ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].map((who) => ask('var', who));
  if (!author || !committer) wrong.push(say(2, say(881), say(883)));
  else {
    const next = Buffer.from(`tree ${'0'.repeat(40)}\nauthor ${author}\ncommitter ${committer}\n\n`);
    if (addressInCommit(next)) wrong.push(say(2, say(882), say(883)));
    else try { headOf(next, (why) => { throw new Stop(why); }); } catch (e) { wrong.push(say(2, e.what, say(884))); }
  }

  const main = ask('rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}');
  // One hash from here to the end, whatever moves in the meantime.
  const tip = ask('rev-parse', '--verify', '--quiet', 'HEAD^{commit}'), mine = main && tip && ask('rev-list', '--max-count=1000', `${main}..${tip}`);
  if (mine === null) { unread(say(885), say(877)); return { wrong, looks }; }
  const made = mine.split('\n').filter(Boolean);
  const heads = made.map((one) => raw('cat-file', 'commit', one)), bare = heads.some((bytes) => !headerFits(bytes) || addressInCommit(bytes));
  if (made.length > 1) wrong.push(say(2, say(886, made.length), say(887)));
  if (bare) wrong.push(say(2, say(888), made.length > 1 ? say(889) : say(890)));
  if (made.length) {
    if (ask('merge-base', main, tip) === null) { unread(say(952), say(954)); return { wrong, looks }; }
    const id = /^things\/([a-z0-9-]{3,40})$/.exec(place)?.[1];
    let whole = false;
    // What can't be read is not the same.
    try { whole = Boolean(id) && same(raw, tip, top, id); } catch { /* It stays false. */ }
    if (!whole) wrong.push(say(2, say(894), made.length > 1 ? say(887) : say(895)));
    else if (id && there(raw, made.length > 1 ? [main] : [main, `${tip}^`], id)) wrong.push(say(2, say(989, showPath(id)), say(990)));
    if (heads.some((bytes) => signatureOf(bytes) === 'other')) wrong.push(say(2, say(874), made.length > 1 ? say(887) : say(875)));
    else if (!heads.every(plain)) unread(say(849), say(887));
    if (ready && ask('rev-parse', 'HEAD') !== tip) wrong.push(say(2, say(847), say(898)));
    if (good && !wrong.length && !looks.length) looks.push(ready ? say(896) : say(891));
  } else if (ready) wrong.push(say(2, say(897), say(898)));
  else if (ask('config', '--type=bool', 'commit.gpgsign') === 'true') looks.push(say(879, say(876), say(848)));
  else if (good && !wrong.length) looks.push(say(892));
  return { wrong, looks };
}
