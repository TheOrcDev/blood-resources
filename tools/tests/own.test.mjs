// What the check tells givers about their own Git, before anybody else sees their commit.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { main as check } from '../check.mjs';
import { ownCommits } from '../lib/own.mjs';
import { asHead, entry, HIDDEN, PGP, REAL, SIGNATURES, SOUND } from './gift-repo.mjs';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'own-test-')), tool = path.resolve(import.meta.dirname, '../check.mjs');
after(() => fs.rmSync(at, { recursive: true, force: true }));
// Nothing of the computer that runs the test: no settings, no name, no address.
const CLEAN = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: at, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(at, 'none'), GIT_CEILING_DIRECTORIES: at };
let many = 0;

/** A clone as a giver has it, with a thing in it that isn't committed yet. */
function clone({ name = 'some-one', mail = HIDDEN, known = true } = {}) {
  const repo = path.join(at, `clone-${many += 1}`), env = { ...CLEAN };
  const git = (...a) => { const r = spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { env });
  git('config', 'user.useConfigOnly', 'true'); git('config', 'commit.gpgsign', 'false'); git('config', 'core.hooksPath', '/dev/null');
  git('-c', 'user.name=us', '-c', `user.email=${HIDDEN}`, 'commit', '-q', '--allow-empty', '-m', 'main');
  if (known) git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  if (name) git('config', 'user.name', name); if (mail) git('config', 'user.email', mail);
  const folder = path.join(repo, 'things/door-bolt'); fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, 'entry.json'), entry()); fs.writeFileSync(path.join(folder, 'a.mp3'), SOUND);
  const see = (...more) => {
    const r = spawnSync(process.execPath, [tool, ...more, 'things/door-bolt'], { cwd: repo, encoding: 'utf8', env }); assert.equal(r.stderr, '');
    assert.doesNotMatch(r.stdout, /@|example|some-one|\(not shown\)|no sentence for/, 'nothing of it is repeated'); return { out: r.stdout, code: r.status };
  };
  return { repo, env, git, see, give: (...more) => { git('add', 'things'); git('commit', '-q', '-m', 'Add door-bolt', ...more); } };
}
const wrong = (r, ...all) => { assert.equal(r.code, 1, r.out); for (const why of all) assert.match(r.out, why); assert.match(r.out, new RegExp(`\\n1 entry, ${all.length} things? wrong\\n$`)); };
const well = (r, line) => { assert.equal(r.code, 0, r.out); assert.match(r.out, line); assert.match(r.out, /\n1 entry, all well\n$/); };

const NEXT = /^WRONG {2}Git would put a mail address into your commit [^\n]*\n {7}On GitHub open Settings, Emails\.[^\n]*git config user\.email THAT-ADDRESS$/m, SHOWN = /^WRONG {2}your commit shows a mail address[^\n]*\n {7}Put name and address in Git right first\. [^\n]*$/m;
const NONE = /^GIT {2}you have no commit here yet\./m, GOOD = /^GIT {2}your commit holds just these files and shows only a hidden address/m, READY = /^READY {2}you can push this commit now$/m, OTHER = /^WRONG {2}your commit is not just what lies in this folder now/m, MANY = /^WRONG {2}you have 2 commits here, and a gift is exactly one\n {7}CONTRIBUTING\.md says under "Mend it"/m;

test('before the first commit: the name and the address that Git would take', () => {
  for (const good of [{}, { mail: 'some-one@users.noreply.github.com' }]) well(clone(good).see(), NONE);
  for (const bad of [{ mail: REAL }, { name: REAL }, { mail: 'some-one@computer' }, { mail: `x${REAL} ` }, { mail: 'nothing' }]) wrong(clone(bad).see(), NEXT);
  for (const bad of [{ name: '' }, { mail: '' }]) wrong(clone(bad).see(), /^WRONG {2}Git doesn't know your name and address yet\n {7}On GitHub open/m);
  wrong(clone({ name: 'x'.repeat(101) }).see(), /^WRONG {2}the name of its maker has more than 100 signs\n {7}Type here: git config user\.name/m);
  // Git takes them from the surroundings as well, for each of the two by itself.
  for (const key of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL', 'GIT_AUTHOR_NAME']) { const c = clone(); c.env[key] = REAL; wrong(c.see(), NEXT); }
  assert.match(clone({ mail: REAL }).see('--clean').out, NEXT);
});

test('after it: the commit itself, and that it is one', () => {
  const good = clone(); good.give(); well(good.see(), GOOD);
  // Put right afterwards, and not yet made anew.
  const late = clone({ mail: REAL }); late.give(); wrong(late.see(), NEXT, SHOWN); late.git('config', 'user.email', HIDDEN); wrong(late.see(), SHOWN); assert.match(late.see().out, /git commit --amend --reset-author -m "Add ID"/);
  late.git('commit', '-q', '--amend', '--reset-author', '-m', 'Add ID'); well(late.see(), GOOD);
  const signed = clone(); signed.give('-m', `Signed-off-by: S <${REAL}>`); wrong(signed.see(), SHOWN);
  // A header so long that nobody reads it to its end.
  const long = clone(); long.give(); const text = long.git('cat-file', 'commit', 'HEAD').replace('\n\n', `\nx-note ${'a '.repeat(20_000)}\n\n`), made = spawnSync('git', ['-C', long.repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: `${text}\n`, encoding: 'utf8', env: long.env }); long.git('update-ref', 'HEAD', made.stdout.trim()); wrong(long.see(), SHOWN);
  const two = clone(); two.give(); two.git('commit', '-q', '--allow-empty', '-m', 'more'); wrong(two.see(), MANY);
  // An older one counts as well, and then the way is that of "Mend it".
  const older = clone({ mail: REAL }); older.give(); older.git('config', 'user.email', HIDDEN); older.git('commit', '-q', '--allow-empty', '-m', 'more'); wrong(older.see(), MANY, SHOWN); assert.doesNotMatch(older.see().out, /--amend/);
  older.git('reset', '-q', '--soft', 'origin/main'); older.git('commit', '-q', '-m', 'Add ID'); well(older.see(), GOOD);
});

test('where it can see nothing it says so, and in the check of a gift it does not look', async () => {
  const lost = clone({ known: false }); lost.give(); well(lost.see(), /^LOOK {2}Git has no origin\/main here/m);
  const none = clone(); fs.rmSync(path.join(none.repo, '.git'), { recursive: true }); well(none.see(), /^LOOK {2}there is no Git around this folder/m);
  const bare = clone({ mail: REAL }); let out = ''; assert.equal(await check(['things/door-bolt'], { cwd: bare.repo, write: (s) => { out += s; } }), 0); assert.equal(out, '1 entry, all well\n');
  // Who names no folder looks at all entries, and gives nothing.
  const r = spawnSync(process.execPath, [tool], { cwd: bare.repo, encoding: 'utf8', env: bare.env }); assert.equal(r.status, 0); assert.equal(r.stdout, '1 entry, all well\n');
});

test('it changes nothing, and what was wrong before stays wrong', () => {
  const c = clone({ mail: REAL }), was = () => [c.git('status', '--porcelain'), c.git('config', '--local', '--list'), c.git('rev-parse', 'HEAD')], before = was(); c.see(); assert.deepEqual(was(), before);
  fs.writeFileSync(path.join(c.repo, 'things/door-bolt/b.mp3'), SOUND); const r = c.see(); assert.equal(r.code, 1); assert.match(r.out, NEXT); assert.match(r.out, /b\.mp3/); assert.match(r.out, /2 things wrong/);
});

test('the commit has to hold what the check read, and nothing else', () => {
  const ready = (c) => c.see('--ready');
  // The address is out of the folder, but the commit still has it.
  const c = clone(), file = path.join(c.repo, 'things/door-bolt/entry.json'); fs.writeFileSync(file, entry({ how: `Ask ${REAL}` })); c.give(); fs.writeFileSync(file, entry());
  wrong(c.see(), OTHER); wrong(ready(c), OTHER); assert.match(c.see().out, /git add -A things\/ID, then git commit --amend/);
  c.git('add', '-A', 'things/door-bolt'); wrong(ready(c), OTHER); c.git('commit', '-q', '--amend', '-m', 'Add door-bolt'); well(c.see(), GOOD); well(ready(c), READY);
  // A file less in the folder, a file less in the commit, and one that Git was told not to look at.
  const gone = clone(); fs.writeFileSync(path.join(gone.repo, 'things/door-bolt/b.mp3'), SOUND); gone.give(); fs.rmSync(path.join(gone.repo, 'things/door-bolt/b.mp3')); wrong(ready(gone), OTHER);
  const less = clone(); less.git('add', 'things/door-bolt/entry.json'); less.git('commit', '-q', '-m', 'Add door-bolt'); wrong(ready(less), OTHER);
  const quiet = clone(); quiet.give(); quiet.git('update-index', '--assume-unchanged', 'things/door-bolt/entry.json'); fs.writeFileSync(path.join(quiet.repo, 'things/door-bolt/entry.json'), entry({ tags: ['gate'] })); wrong(ready(quiet), OTHER);
  const program = clone(); program.git('add', 'things'); program.git('update-index', '--chmod=+x', 'things/door-bolt/a.mp3'); program.git('commit', '-q', '-m', 'Add door-bolt'); wrong(ready(program), OTHER);
  // Something beside the folder.
  const more = clone(); fs.writeFileSync(path.join(more.repo, 'things/door.txt'), REAL); more.give(); wrong(ready(more), OTHER); wrong(more.see(), OTHER);
  // A tree that Git takes and that no file system need hold: a name that looks like another one behind a tab, and a place that looks like ours behind a space.
  const tree = (c, lines) => { const r = spawnSync('git', ['-C', c.repo, 'mktree'], { input: lines.join(''), encoding: 'utf8', env: c.env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const put = (c, top) => c.git('reset', '-q', '--soft', c.git('commit-tree', tree(c, top), '-p', 'origin/main', '-m', 'Add door-bolt')), blob = (c, words) => { const r = spawnSync('git', ['-C', c.repo, 'hash-object', '-w', '--stdin'], { input: words, encoding: 'utf8', env: c.env }); return r.stdout.trim(); };
  for (const odd of ['entry.json\tcopy', 'entry.json\n', ' entry.json', 'entry.json ']) for (const swap of [false, true]) {
    const c = clone(); c.give(); const clean = blob(c, entry()), dirty = blob(c, entry({ how: `Ask ${REAL}` })), sound = blob(c, SOUND), line = (name, id) => `100644 blob ${id}\t${name}\0`, make = (lines) => { const r = spawnSync('git', ['-C', c.repo, 'mktree', '-z'], { input: lines.join(''), encoding: 'utf8', env: c.env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
    const bolt = make([...(swap ? [line('entry.json', clean), line(odd, dirty)] : [line('entry.json', dirty), line(odd, clean)]), line('a.mp3', sound)]), things = make([`040000 tree ${bolt}\tdoor-bolt\0`]); put(c, [`040000 tree ${things}\tthings\n`]); wrong(ready(c), OTHER);
    const two = make([line(odd, dirty), line('entry.json', clean)]); put(c, [`040000 tree ${make([`040000 tree ${two}\tdoor-bolt\0`])}\tthings\n`]); wrong(ready(c), OTHER);
  }
  // A folder with nothing in it is no file, and its name stays in the history all the same.
  for (const [where, name] of [['bolt', REAL], ['things', REAL], ['top', REAL], ['bolt', 'x'], ['top', 'x']]) {
    const c = clone(); c.give(); const empty = tree(c, []), more = `040000 tree ${empty}\t${name}\n`, list = (at) => c.git('ls-tree', at).split('\n').map((l) => `${l}\n`), add = (at, here) => (here ? [more] : []).concat(list(at));
    const bolt = tree(c, add('HEAD:things/door-bolt', where === 'bolt')), things = tree(c, [...add('HEAD:things', where === 'things').filter((l) => !l.endsWith('\tdoor-bolt\n')), `040000 tree ${bolt}\tdoor-bolt\n`]); put(c, [...(where === 'top' ? [more] : []), `040000 tree ${things}\tthings\n`]); assert.equal(c.git('status', '--porcelain', 'things/door-bolt'), ''); wrong(c.see(), OTHER); wrong(ready(c), OTHER);
  }
  // Two lines of one name with other bytes, both of which could be the file on a computer with other line ends.
  const ways = clone(), crlf = entry().replaceAll(',"', ',\r\n"'); fs.writeFileSync(path.join(ways.repo, 'things/door-bolt/entry.json'), crlf); fs.rmSync(path.join(ways.repo, 'things/door-bolt/a.mp3')); ways.give(); const pair = [crlf, crlf.replaceAll('\r\n', '\n')].map((w) => `100644 blob ${blob(ways, w)}\tentry.json\n`); put(ways, [`040000 tree ${tree(ways, [`040000 tree ${tree(ways, pair)}\tdoor-bolt\n`])}\tthings\n`]); assert.match(ready(ways).out, OTHER); assert.equal(ready(ways).code, 1);
  // A merge, and a commit on top of a thing that was there already with a file more.
  const merge = clone(); merge.give(); const m = merge.git('commit-tree', 'HEAD^{tree}', '-p', 'origin/main', '-p', merge.git('commit-tree', 'origin/main^{tree}', '-m', 'else'), '-m', 'Add door-bolt'); merge.git('reset', '-q', '--soft', m); assert.match(ready(merge).out, OTHER); assert.doesNotMatch(ready(merge).out, READY);
  const twice = clone(); twice.give(); const same = `100644 blob ${blob(twice, entry())}\tentry.json\n`; put(twice, [`040000 tree ${tree(twice, [`040000 tree ${tree(twice, [same, same])}\tdoor-bolt\n`])}\tthings\n`]); wrong(ready(twice), OTHER);
  for (const place of [' things', 'things ', '\tthings', 'Things']) { const c = clone(); c.give(); const notes = tree(c, [`100644 blob ${blob(c, REAL)}\tnotes.txt\n`]); put(c, [`040000 tree ${tree(c, [`040000 tree ${notes}\tdoor-bolt\n`])}\t${place}\n`, `040000 tree ${c.git('rev-parse', 'HEAD:things')}\tthings\n`]); wrong(ready(c), OTHER); }
  // Line ends that Git changes by itself are no other words.
  const ends = clone(); fs.writeFileSync(path.join(ends.repo, '.git/info/attributes'), '*.json text eol=lf\n'); fs.writeFileSync(path.join(ends.repo, 'things/door-bolt/entry.json'), `${entry().replaceAll(',"', ',\r\n"')}\r\n`); ends.give(); well(ready(ends), READY);
});

test('nothing good is said of a commit when its folder is wrong', () => {
  const c = clone(); fs.writeFileSync(path.join(c.repo, 'things/door-bolt/entry.json'), entry({ how: `Ask ${REAL}` }));
  for (const step of [() => {}, () => c.give()]) { step(); for (const more of [[], ['--ready']]) { const r = c.see(...more); assert.equal(r.code, 1); assert.doesNotMatch(r.out, /^GIT|^READY|only a hidden/m); } }
});

test('--ready ends well only for a commit that it has read', () => {
  const good = clone(); wrong(good.see('--ready'), /^WRONG {2}there is no commit of yours here\n {7}Type: git add/m); good.give(); well(good.see('--ready'), READY);
  const lost = clone({ known: false }); lost.give(); wrong(lost.see('--ready'), /^WRONG {2}Git has no origin\/main here/m);
  const none = clone(); fs.rmSync(path.join(none.repo, '.git'), { recursive: true }); wrong(none.see('--ready'), /^WRONG {2}there is no Git around this folder/m);
  const apart = clone(); apart.give(); apart.git('checkout', '-q', '--orphan', 'else'); apart.git('commit', '-q', '-m', 'Add door-bolt'); wrong(apart.see('--ready'), /^WRONG {2}not all of it is in this clone\n {7}Fetch the rest/m);
  const two = clone(); two.give(); two.git('commit', '-q', '--allow-empty', '-m', 'more'); wrong(two.see('--ready'), MANY);
  // A thing that main has already: where the commit stands, and only on the newest main.
  const TAKEN = /^WRONG {2}"things\/door-bolt" is there already\n {7}A new thing needs a name of its own\./m;
  const old = clone(); old.give(); old.git('update-ref', 'refs/remotes/origin/main', 'HEAD'); fs.writeFileSync(path.join(old.repo, 'things/door-bolt/entry.json'), entry({ tags: ['gate'] })); old.give(); wrong(old.see('--ready'), TAKEN); wrong(old.see(), TAKEN);
  const late = clone(); late.give(); const mine = late.git('rev-parse', 'HEAD'); late.git('commit', '-q', '--amend', '-m', 'theirs'); late.git('update-ref', 'refs/remotes/origin/main', 'HEAD'); late.git('reset', '-q', '--soft', mine); wrong(late.see('--ready'), TAKEN);
  // And one that main had where the commit stands, and has taken away since.
  const past = clone(); past.give(); const had = past.git('rev-parse', 'HEAD'), without = past.git('commit-tree', 'HEAD^^{tree}', '-p', had, '-m', 'Take it away'); fs.writeFileSync(path.join(past.repo, 'things/door-bolt/entry.json'), entry({ tags: ['gate'] })); past.give(); past.git('update-ref', 'refs/remotes/origin/main', without); wrong(past.see('--ready'), TAKEN);
  // The folder went away after it was checked.
  const went = ownCommits(path.join(at, 'went'), true, true); assert.equal(went.wrong.length, 1); assert.match(went.wrong[0], /the folder is not there any more/);
  // Started somewhere else, it is the repo of the folder that counts, and not the place.
  const far = (c) => { const r = spawnSync(process.execPath, [tool, '--ready', path.join(c.repo, 'things/door-bolt')], { cwd: at, encoding: 'utf8', env: c.env }); return { out: r.stdout, code: r.status }; }; const away = clone({ mail: REAL }); away.give(); good.git('config', 'diff.relative', 'true'); well(far(good), READY); wrong(far(away), NEXT, SHOWN);
  const bad = clone(); fs.writeFileSync(path.join(bad.repo, 'things/door-bolt/entry.json'), entry({ kind: 'x' })); bad.give(); const r = bad.see('--ready'); assert.equal(r.code, 1); assert.doesNotMatch(r.out, READY);
  for (const more of [[], ['things/door-bolt', 'things/door-bolt']]) { const one = spawnSync(process.execPath, [tool, '--ready', ...more], { cwd: good.repo, encoding: 'utf8', env: good.env }); assert.equal(one.status, 2); assert.match(one.stdout, /name one folder behind --ready/); }
});

test('a branch that moves while it is read is not ready', { skip: process.platform === 'win32' && 'the stand-in for Git is a shell script' }, () => {
  // A stand-in for Git that makes the commit anew, with a real address, as soon as the tree of the old one was compared.
  const c = clone(); c.give(); const bin = path.join(at, 'bin'), real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim(); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase "$*" in *write-tree*) (unset GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES; "${real}" -C "${c.repo}" -c user.email=${REAL} commit -q --amend --reset-author -m else);; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  c.env.PATH = `${bin}${path.delimiter}${c.env.PATH}`; wrong(c.see('--ready'), /^WRONG {2}your branch moved while this check was reading/m);
});

test('a signed commit holds up the push, and one command makes it anew without', () => {
  const BAD = /^WRONG {2}your commit is signed\. [^\n]*\n {7}Make it without one: git commit --amend --no-gpg-sign -m "Add ID"\./m, MORE = /^(?:LOOK|WRONG) {2}your commit has something in its header that Git does not need/m;
  const signed = (...more) => { const c = clone(); c.give(); const text = c.git('cat-file', 'commit', 'HEAD').replace('\n\n', () => `\n${more.join('')}\n`), r = spawnSync('git', ['-C', c.repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: `${text}\n`, encoding: 'utf8', env: c.env }); c.git('update-ref', 'HEAD', r.stdout.trim()); return c; };
  for (const more of [...Object.values(SIGNATURES).map((text) => asHead(text)), asHead(PGP, 'gpgsig-sha256')]) { const c = signed(more); wrong(c.see(), BAD); wrong(c.see('--ready'), BAD); c.git('commit', '-q', '--amend', '--no-gpg-sign', '-m', 'Add ID'); well(c.see('--ready'), READY); }
  const c = signed('change-id kkmp\n'); well(c.see(), MORE); assert.doesNotMatch(c.see().out, GOOD); wrong(c.see('--ready'), MORE); c.git('reset', '-q', '--soft', 'origin/main'); c.git('commit', '-q', '-m', 'Add ID'); well(c.see('--ready'), READY);
  const set = clone(); set.git('config', 'commit.gpgsign', 'true'); well(set.see(), /^LOOK {2}Git is set to sign your commits[^\n]*\n {7}Commit without one: git commit --no-gpg-sign -m "Add ID"\./m); assert.doesNotMatch(set.see().out, NONE);
});

test('the commands of the guide push nothing that shows an address', { skip: process.platform === 'win32' && 'the guide is for a shell' }, () => {
  const root = path.resolve(import.meta.dirname, '../..'), guide = fs.readFileSync(path.join(root, 'CONTRIBUTING.md'), 'utf8'), blocks = [...guide.matchAll(/```sh\n([^]*?)```/g)].map((m) => m[1]); assert.equal(blocks.length, 5);
  // A fork with our tools in it, and the giver's own computer.
  const c = clone(), fork = path.join(at, 'hub/blood-resources.git'), from = path.join(at, 'from'); spawnSync('git', ['init', '-q', '--bare', '-b', 'main', fork], { env: CLEAN });
  for (const f of ['tools', 'docs', '.gitattributes', '.gitignore', 'CONTRIBUTING.md']) fs.cpSync(path.join(root, f), path.join(from, f), { recursive: true }); fs.mkdirSync(path.join(from, 'things')); fs.writeFileSync(path.join(from, 'things/README.md'), 'Things\n');
  const run = (words, cwd, env = CLEAN) => spawnSync('bash', ['-c', words.replaceAll('https://github.com/YOUR-NAME/blood-resources.git', pathToFileURL(fork).href).replaceAll('HIDDEN-ADDRESS', HIDDEN).replaceAll('YOUR-NAME', 'some-one').replaceAll('ID', 'door-bolt')], { cwd, env: { ...CLEAN, ...env }, encoding: 'utf8' });
  const first = run(`git init -q -b main . && git add -A && git -c user.name=us -c user.email=${HIDDEN} commit -qm main && git push -q "${fork}" main`, from); assert.equal(first.status, 0, first.stderr);
  const there = () => spawnSync('git', ['-C', fork, 'for-each-ref', '--format=%(refname) %(objectname)'], { encoding: 'utf8', env: CLEAN }).stdout.trim().split('\n'), before = there(); assert.equal(before.length, 1);
  const [get, look, keep, send, mend] = blocks, here = path.join(at, 'blood-resources'), r = run(get, at); assert.equal(r.status, 0, r.stderr); fs.cpSync(path.join(c.repo, 'things/door-bolt'), path.join(here, 'things/door-bolt'), { recursive: true });
  // All pasted at once, with a real address out of the surroundings: that is stronger than what the guide sets.
  for (const key of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) for (const all of [look + keep + send, mend]) { const bad = run(all, here, { [key]: REAL }); assert.notEqual(bad.status, 0); assert.match(bad.stdout, SHOWN); assert.doesNotMatch(bad.stdout, READY); assert.deepEqual(there(), before); }
  // A tag of the giver's own has an address as well, and some have Git send it along.
  const tag = () => { for (const words of ['config push.followTags true', `-c user.email=${REAL} tag -a mine -m mine origin/main`]) assert.equal(run(`git ${words}`, here).status, 0); }; tag();
  const good = run(mend, here); assert.equal(good.status, 0, good.stdout + good.stderr); assert.match(good.stdout, READY); assert.equal(there().length, 2); assert.match(there()[0], /^refs\/heads\/door-bolt /);
  // And once more as if nothing had gone wrong.
  spawnSync('git', ['-C', fork, 'update-ref', '-d', 'refs/heads/door-bolt'], { env: CLEAN }); fs.rmSync(here, { recursive: true }); run(get, at); tag(); fs.cpSync(path.join(c.repo, 'things/door-bolt'), path.join(here, 'things/door-bolt'), { recursive: true }); const plain = run(look + keep + send, here); assert.equal(plain.status, 0, plain.stdout + plain.stderr); assert.equal(there().length, 2);
});
