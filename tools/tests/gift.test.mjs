import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkGift } from '../check-gift.mjs';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-test-')), repo = path.join(at, 'repo');
after(() => fs.rmSync(at, { recursive: true, force: true }));
const git = (...a) => { const r = spawnSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const put = (files) => { for (const [f, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), b); } };
spawnSync('git', ['init', '-q', '-b', 'main', repo]);
put({ 'tools/check.mjs': '// ours\n', 'things/README.md': 'Things\n' });
git('add', '-A'); git('commit', '-qm', 'main');
const ours = git('rev-parse', 'HEAD');
git('update-ref', 'refs/remotes/origin/main', ours);

const entry = (more = {}) => JSON.stringify({ name: 'Door bolt', kind: 'sound', what: 'A door bolt that slides shut, for old doors.', maker: 'someone', licence: 'CC0-1.0', ai: 'none', how: 'Recorded at home with a phone.', tags: ['door'], files: ['a.mp3'], from: [], ...more });
const FRAME = Buffer.alloc(96); FRAME.set([0xff, 0xfb, 0x14, 0xc0]);
const SOUND = Buffer.concat(Array(20).fill(FRAME));
/** A commit beside main with those files, while the folder itself stays on main. */
function gift(files, more = () => {}) {
  git('checkout', '-q', '--detach', ours); put(files); more(); git('add', '-A'); git('commit', '-qm', 'gift');
  const commit = git('rev-parse', 'HEAD'); git('checkout', '-q', '-f', 'main'); git('clean', '-fdq'); return commit;
}
const one = { 'things/door-bolt/entry.json': entry(), 'things/door-bolt/a.mp3': SOUND };
const run = async (commit) => { let out = ''; const code = await checkGift(repo, commit, { write: (s) => { out += s; } }); return { out, code }; };

test('a gift is read out of its commit, and nothing of it lands in our folder', async () => {
  const r = await run(gift(one));
  assert.equal(r.code, 0, r.out); assert.match(r.out, new RegExp(`read by the check of ${ours}\\n1 entry, all well`));
  assert.deepEqual(fs.readdirSync(path.join(repo, 'things')), ['README.md']); assert.equal(git('status', '--porcelain'), '');
  assert.equal((await run(gift({ ...one, 'things/door-bolt/entry.json': entry({ kind: 'x' }) }))).code, 1);
});

test('a commit that changes anything else is not checked', async () => {
  for (const other of ['tools/check.mjs', 'AGENTS.md', '.gitattributes', 'out/hello.html', 'things/AGENTS.md', 'things/door-bolt/in/a.mp3']) await assert.rejects(run(gift({ ...one, [other]: 'x' })), /only its own folder/, other);
  await assert.rejects(run(gift({ ...one, 'things/other-one/entry.json': entry() })), /changes 2 things/);
  await assert.rejects(run(gift(one, () => fs.symlinkSync('/etc/hostname', path.join(repo, 'things/door-bolt/b.mp3')))), /symbolic links/);
  await assert.rejects(run(gift(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`things/door-bolt/a${i}.mp3`, SOUND])))), /has 15 files/);
  await assert.rejects(run(gift({ ...one, 'things/door-bolt/a.mp3': Buffer.alloc(10_000_001) })), /over 10 MB/);
});

test('it reads only with the tools of main as GitHub has it, and only a whole hash', async () => {
  const commit = gift(one);
  await assert.rejects(run(commit.slice(0, 12)), /no whole commit/); await assert.rejects(run('main'), /no whole commit/);
  fs.appendFileSync(path.join(repo, 'tools/check.mjs'), '// changed\n'); await assert.rejects(run(commit), /tools\/ is changed/);
  git('checkout', '-q', '-f', 'main'); put({ 'tools/lib/x.mjs': '' }); await assert.rejects(run(commit), /tools\/ is changed/); git('clean', '-fdq');
  git('checkout', '-q', '--detach', commit); await assert.rejects(run(commit), /not main/); git('checkout', '-q', 'main');
});
