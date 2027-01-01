import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkGift, messageOf } from '../check-gift.mjs';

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
  assert.equal(r.code, 0, r.out); assert.match(r.out, /\n1 entry, all well\n$/); assert.match(r.out, new RegExp(`read by the check of ${ours}\\n`));
  assert.deepEqual(fs.readdirSync(path.join(repo, 'things')), ['README.md']); assert.equal(git('status', '--porcelain'), '');
  assert.equal((await run(gift({ ...one, 'things/door-bolt/entry.json': entry({ kind: 'x' }) }))).code, 1);
});

test('a commit that changes anything else is not checked', async () => {
  for (const other of ['tools/check.mjs', 'AGENTS.md', '.gitattributes', 'out/hello.html', 'things/AGENTS.md', 'things/door-bolt/in/a.mp3']) await assert.rejects(run(gift({ ...one, [other]: 'x' })), /only its own folder/, other);
  await assert.rejects(run(gift({ ...one, 'things/other-one/entry.json': entry() })), /changes 2 things/);
  await assert.rejects(run(gift(one, () => fs.symlinkSync('/etc/hostname', path.join(repo, 'things/door-bolt/b.mp3')))), /symbolic links/);
  await assert.rejects(run(gift(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`things/door-bolt/a${i}.mp3`, SOUND])))), /has 15 files/);
  await assert.rejects(run(gift({ ...one, 'things/door-bolt/a.mp3': Buffer.alloc(10_000_001) })), /over 10 MB/);
  for (const name of ['A.mp3', 'a\\b.mp3', '-a b.mp3', `${'a'.repeat(200)}.mp3`]) await assert.rejects(run(gift({ ...one, [`things/door-bolt/${name}`]: SOUND })), (e) => /not a name we take/.test(e.message) && e.message.length < 600, name);
});

/** Work on a commit of its own that is no branch, and back to main. */
function beside(work) { git('checkout', '-q', '--detach', ours); work(); const commit = git('rev-parse', 'HEAD'); git('checkout', '-q', '-f', 'main'); git('clean', '-fdq'); return commit; }
const step = (files, gone = []) => { put(files); for (const f of gone) fs.rmSync(path.join(repo, f)); git('add', '-A'); git('commit', '-qm', 'step'); };

test('each commit of a gift keeps to its folder and stands on one other', async () => {
  const several = await run(beside(() => { step({ 'things/door-bolt/entry.json': entry({ name: 'Old bolt' }) }); step(one); }));
  assert.equal(several.code, 0, several.out); assert.match(several.out, /LOOK {2}entry\.json: an earlier commit/);
  assert.doesNotMatch((await run(gift(one))).out, /another state/);
  await assert.rejects(run(beside(() => { step({ ...one, 'tools/hello.mjs': 'x' }); step({}, ['tools/hello.mjs']); })), /in each of its commits/);
  const side = beside(() => step({ 'tools/new.mjs': 'x' }));
  for (const how of ['ours', 'theirs']) {
    const merged = beside(() => { step(one); git('merge', '-q', '--no-ff', '-s', 'ours', '-m', 'join', side); if (how === 'theirs') git('checkout', '-q', side, '--', 'tools/new.mjs'); if (how === 'theirs') git('commit', '-q', '--amend', '--no-edit'); });
    await assert.rejects(run(merged), /is a merge/);
  }
  // Two of our own commits as its parents, and the files of only the older one.
  const older = ours, newer = beside(() => step({ 'tools/check.mjs': '// ours, mended\n' }));
  const tree = git('rev-parse', `${gift(one)}^{tree}`), two = git('commit-tree', tree, '-p', older, '-p', newer, '-m', 'gift');
  git('checkout', '-q', '--detach', newer); git('update-ref', 'refs/remotes/origin/main', newer);
  try { await assert.rejects(run(two), /is a merge/); } finally { git('update-ref', 'refs/remotes/origin/main', ours); git('checkout', '-q', 'main'); }
  const alone = git('commit-tree', tree, '-m', 'gift'); await assert.rejects(run(alone), /stands on nothing/);
  await assert.rejects(run(ours), /nothing new/);
  await assert.rejects(run(beside(() => { for (let i = 0; i < 51; i++) step({ 'things/door-bolt/entry.json': entry({ name: `Bolt ${i}` }) }); })), /more than 50 commits/);
});

test('the words of each commit are put before the reader, on one line and not longer than the rest', async () => {
  const says = (words) => beside(() => { put(one); git('add', '-A'); git('commit', '-qm', words); });
  assert.match((await run(says('Add a door bolt\n\nRecorded at home.'))).out, /LOOK {2}commit [0-9a-f]{12} says: "Add a door bolt.*Recorded at home\."\n/);
  const all = (await run(says(`Bolt ${'x'.repeat(900)} end`))).out; assert.ok(all.includes(`"Bolt ${'x'.repeat(900)} end"`));
  await assert.rejects(run(says('Bolt\u200b \u001b[31mred')), /commit [0-9a-f]{12} has a message that isn't plain text: it holds \\u\{200b\}\n/);
  await assert.rejects(run(says(`${'A bolt. '.repeat(125)}Dear reader`)), /has a message of more than 1000 signs/);
  const two = (await run(beside(() => { step({ 'things/door-bolt/entry.json': entry() }); step(one); }))).out;
  assert.equal(two.match(/ says: "step"/g).length, 2);
});

/** The raw bytes of a commit whose message is exactly those bytes, as no `git commit` would leave them. */
const rawOf = (words, head = '', tree = '0'.repeat(40)) => Buffer.concat([Buffer.from(`tree ${tree}\nparent ${ours}\nauthor test <test@example.com> 1700000000 +0000\ncommitter test <test@example.com> 1700000000 +0000\n${head}\n`), Buffer.from(words)]);
const LONG = /has a message of more than 1000 signs/, ODD = /isn't plain text/;
const says = (words, head) => messageOf(rawOf(words, head));

test('only plain text passes as a message: each sign that nobody sees stops it, wherever it stands', () => {
  let tried = 0;
  for (let cp = 0; cp < 0x110000; cp++) {
    const ch = String.fromCodePoint(cp);
    if (ch === '\n' || ch === '\ufe0f' || !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\ue000\u0378]/u.test(ch)) continue;
    for (const words of [`${ch}Bolt`, `Bo${ch}lt`, `Bolt${ch}`, `Bolt${ch}\n`]) if (!(ch === '\r' && words.endsWith('\r\n'))) assert.throws(() => says(words), ODD, `U+${cp.toString(16)} in ${JSON.stringify(words)}`);
    tried++;
  }
  assert.ok(tried > 4000, `${tried} signs tried`);
  assert.throws(() => says('A\tB'), /it holds \\u\{9\}\n/); assert.throws(() => says('A\rB'), /it holds \\u\{d\}\n/);
  for (const words of [Buffer.from([0x42, 0xff, 0x42]), Buffer.from([0xc3]), Buffer.from([0xed, 0xa0, 0x80])]) assert.throws(() => says(words), ODD);
});

test('a commit that says how its message is written is not read', () => {
  for (const head of ['encoding ISO-8859-1\n', 'encoding UTF-8\n', 'x-note note\rencoding UTF-8\nencoding ISO-8859-1\n', 'encoding UTF-8\nencoding ISO-8859-1\n']) assert.throws(() => says('\u00e9'.repeat(501), head), ODD, JSON.stringify(head));
  assert.throws(() => says('Bolt', 'x-note a\0b\n'), ODD); assert.throws(() => messageOf(Buffer.from('tree 0\n')), ODD);
  assert.equal(says('Bolt', 'x-note encoding is a word here\n'), 'Bolt');
});

test('1000 signs of a message pass and 1001 don\'t, and only the last line end falls away', () => {
  for (const sign of ['x', ' ', '\u00a0', '\n', '\u9580', '\u{1f529}']) {
    assert.equal(says(`${sign.repeat(1000)}\n`), sign.repeat(1000)); assert.throws(() => says(`${sign.repeat(1001)}\n`), LONG); assert.throws(() => says(`Bolt${sign.repeat(997)}\n`), LONG); assert.throws(() => says(`${sign.repeat(997)}Bolt\n`), LONG);
  }
  assert.equal(says('x\r\n'.repeat(333) + '\n'), 'x\r\n'.repeat(333)); assert.throws(() => says('x\r\n'.repeat(334) + '\n'), LONG); assert.throws(() => says('x'.repeat(5_000_000)), LONG);
});

test('honest messages in other letters pass whole, and two that differ never look alike', async () => {
  const tree = git('rev-parse', `${gift(one)}^{tree}`);
  const shown = async (words) => { const r = spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: rawOf(words, '', tree) }); assert.equal(r.status, 0, String(r.stderr)); const { out, code } = await run(r.stdout.toString().trim()); assert.equal(code, 0, out); return / says: "(.*)"\n/.exec(out)[1]; };
  for (const words of [`Türriegel\n\n${'Aufgenommen zu Hause. '.repeat(30)}\n- mit dem Telefon ❤️\nFertig`, '木门的门闩\n\n在家用手机录制。完', 'مزلاج باب خشبي\n\nسُجِّل في البيت بالهاتف.', 'दरवाज़े की कुंडी\n\nघर पर फ़ोन से रिकॉर्ड किया।']) assert.equal(await shown(`${words}\n`), words.replaceAll('\n', '\\u{a}').replaceAll('\ufe0f', '\\u{fe0f}'));
  assert.equal(await shown('A\r\nB "C"'), 'A\\u{d}\\u{a}B \\"C\\"');
  assert.equal(await shown('A\u00a0B\u3000C D'), 'A\\u{a0}B\\u{3000}C D');
  for (const [a, b] of [['A\nB', 'A\\u{a}B'], ['A\u00a0B', 'A B'], ['A\u3000B', 'A B'], ['A\\B', 'A\\\\B'], ['A\r\nB', 'A\nB'], ['A', 'A '], ['A', 'A\n\n'], ['A"', 'A\\"']]) assert.notEqual(await shown(a), await shown(b), JSON.stringify(a));
});

test('it says how many more old states there are', async () => {
  const { out } = await run(beside(() => { for (let i = 0; i < 24; i++) step({ 'things/door-bolt/entry.json': entry({ name: `Bolt ${i}` }) }); step(one); }));
  assert.equal(out.match(/holds it in another state/g).length, 20); assert.match(out, /and 4 more files in another state/);
});

test('a thing that is there already is not replaced', async () => {
  const had = beside(() => step(one)); git('checkout', '-q', '--detach', had); git('update-ref', 'refs/remotes/origin/main', had);
  put({ 'things/door-bolt/entry.json': entry({ maker: 'somebody-else' }) }); git('add', '-A'); git('commit', '-qm', 'gift'); const next = git('rev-parse', 'HEAD'); git('checkout', '-q', '--detach', had);
  try { await assert.rejects(run(next), /is there already/); } finally { git('update-ref', 'refs/remotes/origin/main', ours); git('checkout', '-q', 'main'); }
});

test('it reads only with the tools of main as GitHub has it, and only a whole hash', async () => {
  const commit = gift(one);
  await assert.rejects(run(commit.slice(0, 12)), /no whole commit/); await assert.rejects(run('main'), /no whole commit/);
  fs.appendFileSync(path.join(repo, 'tools/check.mjs'), '// changed\n'); await assert.rejects(run(commit), /tools\/ is changed/);
  git('checkout', '-q', '-f', 'main'); put({ 'tools/lib/x.mjs': '' }); await assert.rejects(run(commit), /tools\/ is changed/); git('clean', '-fdq');
  git('checkout', '-q', '--detach', commit); await assert.rejects(run(commit), /not main/); git('checkout', '-q', 'main');
});
