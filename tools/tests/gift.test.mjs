import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkGift, messageOf, wordsOf } from '../check-gift.mjs';
import { addressInCommit, headOf } from '../lib/commit.mjs';
import * as realGlb from '../lib/glb.mjs';
import { addressesIn } from '../lib/words.mjs';

const at = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-test-')), repo = path.join(at, 'repo');
after(() => fs.rmSync(at, { recursive: true, force: true }));
const git = (...a) => { const r = spawnSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=1+test@users.noreply.github.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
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
const run = async (commit, modules) => { let out = ''; const code = await checkGift(repo, commit, { modules, write: (s) => { out += s; } }); return { out, code }; };

test('a gift is read out of its commit, and nothing of it lands in our folder', async () => {
  const r = await run(gift(one));
  assert.equal(r.code, 0, r.out); assert.match(r.out, /\n1 entry, all well\n$/); assert.match(r.out, new RegExp(`read by the check of ${ours}\\n`));
  assert.deepEqual(fs.readdirSync(path.join(repo, 'things')), ['README.md']); assert.equal(git('status', '--porcelain'), '');
  assert.equal((await run(gift({ ...one, 'things/door-bolt/entry.json': entry({ kind: 'x' }) }))).code, 1);
});

/** Something in the gift is read by nobody: it is not merged, and nobody is told to write to the giver. `why` is what else it says. */
const silent = (r, why = /./, what = '') => { assert.equal(r.code, 3, `${what}: ${r.out}`); assert.match(r.out, /\nWRONG {2}Don't merge this gift[^\n]*\n {7}Nobody writes to the giver, no comment and no review: [^\n]*(?:holds?|stands?) [^\n]*\. A mail address may stand there\. No commit of ours takes its place\.\n$/, what); assert.match(r.out, why, what); assert.doesNotMatch(r.out, /[@\uff20\ufe6b]|%40|u0040|example|SECRET|Ask for|ask the giver/i, what); };

test('a commit that changes anything else is not checked', async () => {
  for (const other of ['tools/check.mjs', 'AGENTS.md', '.gitattributes', 'out/hello.html', 'things/AGENTS.md', 'things/door-bolt/in/a.mp3']) silent(await run(gift({ ...one, [other]: 'x' })), other.endsWith('a.mp3') ? /folder/ : /only its own folder/, other);
  await assert.rejects(run(gift({ ...one, 'things/other-one/entry.json': entry() })), /changes more than one thing/);
  silent(await run(gift(one, () => fs.symlinkSync('/etc/hostname', path.join(repo, 'things/door-bolt/b.mp3')))), /symbolic links/);
  silent(await run(gift(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`things/door-bolt/a${i}.mp3`, SOUND])))), /has 15 files/);
  silent(await run(gift({ ...one, ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`things/door-bolt/b${i}.mp3`, SOUND])) })), /has 16 files/);
  silent(await run(gift({ 'things/door-bolt/entry.json': entry(), ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`things/door-bolt/b${i}.mp3`, SOUND])) })), /has 15 files/);
  silent(await run(gift({ ...one, 'things/door-bolt/a.mp3': Buffer.alloc(10_000_001) })), /over 10 MB/);
  for (const name of ['A.mp3', 'a\\b.mp3', '-a b.mp3', `${'a'.repeat(200)}.mp3`]) await assert.rejects(run(gift({ ...one, [`things/door-bolt/${name}`]: SOUND })), (e) => /not a name we take/.test(e.message) && e.message.length < 600, name);
});

/** Work on a commit of its own that is no branch, and back to main. */
function beside(work) { git('checkout', '-q', '--detach', ours); work(); const commit = git('rev-parse', 'HEAD'); git('checkout', '-q', '-f', 'main'); git('clean', '-fdq'); return commit; }
const step = (files, gone = []) => { put(files); for (const f of gone) fs.rmSync(path.join(repo, f)); git('add', '-A'); git('commit', '-qm', 'step'); };

test('each commit of a gift keeps to its folder and stands on one other', async () => {
  const several = await run(beside(() => { step({ 'things/door-bolt/entry.json': entry({ name: 'Old bolt' }) }); step(one); }));
  assert.equal(several.code, 0, several.out); assert.match(several.out, /LOOK {2}entry\.json: an earlier commit/);
  assert.doesNotMatch((await run(gift(one))).out, /another state/);
  silent(await run(beside(() => { step({ ...one, 'tools/hello.mjs': 'x' }); step({}, ['tools/hello.mjs']); })), /in each of its commits/);
  const side = beside(() => step({ 'tools/new.mjs': 'x' }));
  for (const how of ['ours', 'theirs']) {
    const merged = beside(() => { step(one); git('merge', '-q', '--no-ff', '-s', 'ours', '-m', 'join', side); if (how === 'theirs') git('checkout', '-q', side, '--', 'tools/new.mjs'); if (how === 'theirs') git('commit', '-q', '--amend', '--no-edit'); });
    silent(await run(merged), /is a merge/);
  }
  // Two of our own commits as its parents, and the files of only the older one.
  const older = ours, newer = beside(() => step({ 'tools/check.mjs': '// ours, mended\n' }));
  const tree = git('rev-parse', `${gift(one)}^{tree}`), two = git('commit-tree', tree, '-p', older, '-p', newer, '-m', 'gift');
  git('checkout', '-q', '--detach', newer); git('update-ref', 'refs/remotes/origin/main', newer);
  try { await assert.rejects(run(two), /is a merge/); } finally { git('update-ref', 'refs/remotes/origin/main', ours); git('checkout', '-q', 'main'); }
  const alone = git('commit-tree', tree, '-m', 'gift'); silent(await run(alone), /stands on nothing/);
  await assert.rejects(run(ours), /nothing new/);
  await assert.rejects(run(beside(() => { for (let i = 0; i < 51; i++) step({ 'things/door-bolt/entry.json': entry({ name: `Bolt ${i}` }) }); })), /more than 50 commits/);
});

test('the words of each commit are put before the reader, on one line and not longer than the rest', async () => {
  const says = (words) => beside(() => { put(one); git('add', '-A'); git('commit', '-qm', words); });
  assert.match((await run(says('Add a door bolt\n\nRecorded at home.'))).out, /LOOK {2}commit [0-9a-f]{12} says: "Add a door bolt.*Recorded at home\."\n/);
  const all = (await run(says(`Bolt ${'x'.repeat(900)} end`))).out; assert.ok(all.includes(`"Bolt ${'x'.repeat(900)} end"`));
  // The files are looked at all the same, and it never ends well.
  for (const [words, why] of [['Bolt\u200b \u001b[31mred', /WRONG {2}commit [0-9a-f]{12} has a message that isn't plain text: it holds \\u\{200b\}\n/], [`${'A bolt. '.repeat(125)}Dear reader`, /has a message of more than 1000 signs/]]) {
    const r = await run(says(words)); assert.equal(r.code, 1, r.out); assert.match(r.out, why); assert.match(r.out, /\n1 entry, all well\nWRONG {2}Don't merge this gift[^\n]*\n {7}1 of its commits can't come into our history, [^\n]*\n$/); assert.doesNotMatch(r.out, /Dear reader|@|\u200b|\u001b/);
  }
  const two = (await run(beside(() => { step({ 'things/door-bolt/entry.json': entry() }); step(one); }))).out;
  assert.equal(two.match(/ says: "step"/g).length, 2);
});

/** The raw bytes of a commit whose message is exactly those bytes, as no `git commit` would leave them. */
const rawOf = (words, head = '', tree = '0'.repeat(40)) => Buffer.concat([Buffer.from(`tree ${tree}\nparent ${ours}\nauthor test <1+test@users.noreply.github.com> 1700000000 +0000\ncommitter test <1+test@users.noreply.github.com> 1700000000 +0000\n${head}\n`), Buffer.from(words)]);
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

/** A commit's raw bytes with those people, those lines behind them and that message. */
const HIDDEN = '123+someone@users.noreply.github.com', GITHUB = 'noreply@github.com', REAL = 'someone@example.com';
const made = ({ name = 'Some One', at = HIDDEN, by = name, byAt = at, more = '', says = 'Add a door bolt\n', head } = {}) => Buffer.from(`${head ?? `tree ${'0'.repeat(40)}\nparent ${ours}\nauthor ${name} <${at}> 1700000000 +0000\ncommitter ${by} <${byAt}> 1700000000 +0000\n${more}`}\n${says}`);
/** Real signatures, made with keys that were thrown away at once. */
const SIGNATURES = JSON.parse(fs.readFileSync(new URL('signatures.json', import.meta.url), 'utf8'));
const asHead = (text, key = 'gpgsig') => `${key} ${text.trimEnd().split('\n').map((l, i) => (i ? ' ' : '') + l).join('\n')}\n`;
const PGP = SIGNATURES['gpg ed25519'];

test('it says who made a commit, and never an address', () => {
  assert.match(wordsOf(made()), /^LOOK {2}the commit was made by "Some One", with the hidden address of the account someone\n.*\nLOOK {2}the commit says: "Add a door bolt"\n/);
  assert.match(wordsOf(made({ at: 'someone@users.noreply.github.com' })), /of the account someone\n/);
  assert.match(wordsOf(made({ at: REAL })), /made by "Some One", with a mail address that isn't GitHub's hidden one, not shown here\n {7}Don't merge it: the address/);
  for (const odd of [`${HIDDEN}.test`, `x${REAL}`, '', `a ${HIDDEN}`, `${GITHUB}.test`, `${REAL}@users.noreply.github.com`]) assert.match(wordsOf(made({ at: odd })), /with a mail address that isn't GitHub's hidden one/, odd);
  // On GitHub's page GitHub itself puts a commit in. Anybody else who did is named, too.
  assert.doesNotMatch(wordsOf(made({ by: 'GitHub', byAt: GITHUB })), /put in/);
  assert.match(wordsOf(made({ by: 'Dear reader', byAt: GITHUB })), /put in by "Dear reader", with the address of GitHub itself/);
  assert.match(wordsOf(made({ by: 'Else' })), /put in by "Else", with the hidden/); assert.match(wordsOf(made({ byAt: REAL })), /put in by "Some One", with a mail address that isn't/);
  assert.match(wordsOf(made({ name: 'A "B" \\u{a}\u00a0木' })), /made by "A \\"B\\" \\\\u\{a\}\\u\{a0\}木"/); assert.match(wordsOf(made({ name: '' })), /made by ""/);
  // An address in a name is cut out, and the words beside it stay to be read.
  assert.match(wordsOf(made({ name: `Dear ${REAL} reader` })), /made by "Dear \\\(a mail address, not shown\\\) reader", .*\n {7}Don't merge it: the address/);
  assert.match(wordsOf(made({ by: `Dear ${REAL}, ${REAL} reader` })), /put in by "Dear \\\(a.*\\\), \\\(a.*\\\) reader", .*\n {7}Don't merge it: the address/);
  for (const name of ['"some one"@example.com', 'someone @ example.com', 'someone%40example.com', `Alex ${REAL}/Editor`, `Dear/${REAL}`, `${REAL}!Dear`, `Dear'${REAL}`]) assert.throws(() => wordsOf(made({ name })), /nobody can tell where it ends/, name);
  assert.match(wordsOf(made({ name: 'x'.repeat(100) })), /"x{100}"/); assert.throws(() => wordsOf(made({ name: 'x'.repeat(101) })), /more than 100 signs/);
  for (const sign of ['\u200b', '\u202e', '\t', '\r', '\u001b']) assert.throws(() => wordsOf(made({ name: `So${sign}me` })), /is no plain text/);
  assert.throws(() => wordsOf(Buffer.from(made({ name: 'Zo\u00e9' }).toString('latin1').replace('\u00c3\u00a9', '\u00e9'), 'latin1')), /no UTF-8/);
});

// How people and programs write an address, and how one could be hidden behind a harmless one.
const WRITTEN = [REAL, `<${REAL}>`, `(${REAL})`, `mailto:${REAL}`, `${REAL}.`, '"someone"@example.com', '"someone"@localhost', '"some one"@example.com', 'someone @ example.com', 'someone@ example.com', 'someone%40example.com', 'someone\uff20example.com', 'someone\ufe6bexample.com', 'someone\\@example.com',
  ...['[127.0.0.1]', '127.0.0.1', 'localhost', 'example', 'उदाहरण.भारत', '2x.example.com', '4x.example', 'example.png', '163.example', '1.2.3.example.com'].map((host) => `someone@${host}`), '木@example.com', `${REAL}-bolt@2x.png`, `${REAL}@users.noreply.github.com`, `${REAL}/x@users.noreply.github.com`, `${HIDDEN}@example.com`, `${HIDDEN}.test`, '1+bolt[bot]@users.noreply.github.com.test', `someone'${GITHUB}`, `<o'${GITHUB}>`, `o'${HIDDEN}`, `a]${HIDDEN}`, `"a" b)${GITHUB}`, `${GITHUB}(a).example.com`, 'x[bot]y[bot]@users.noreply.github.com', 'someone&#64;example.com', 'someone&#64example.com', 'someone%40 example.com', 'someone&#64; example.com', 'someone\\x40example.com', 'someone%2540example.com', `${REAL}[bot]@users.noreply.github.com`, '[bot]@users.noreply.github.com', `${REAL}/Editor`, `Dear/${REAL}`, `${GITHUB} ${REAL}`, `${HIDDEN},${REAL}`, 'noreply@example.com', `${'x'.repeat(90)}@example.com`];
const HARMLESS = ['a door @ home', '@someone', 'thanks, @someone.', HIDDEN, GITHUB, `<${GITHUB}>`, '1+bolt[bot]@users.noreply.github.com', 'Co-authored-by: bolt[bot] <49+bolt[bot]@users.noreply.github.com>', 'bolt@2x.png', '100% 40 x'];

test('an address is in no output, wherever it stands and however it is written', () => {
  for (const words of WRITTEN) {
    assert.ok(addressesIn(words).length, words);
    for (const [place, how] of Object.entries({ name: { name: words }, putInBy: { by: words }, message: { says: `Bolt\n\n${words}\n` }, header: { more: `x-note ${words}\n` }, signature: { more: asHead(PGP.replace('\n\n', `\nComment: ${words}\n\n`)) }, author: { at: words.replace(/[<>]/g, '') }, committer: { byAt: words.replace(/[<>]/g, '') } })) {
      let all = '', stopped = false; try { all = wordsOf(made(how)); } catch (e) { all = e.message; stopped = true; }
      assert.ok(!/[@\uff20\ufe6b]|%40|example|उदाहरण|127\.0|localhost/.test(all), `${place}: ${all}`);
      assert.ok(stopped || /Don't merge it: the address/.test(all), `${place}, ${words}: ${all}`); if (/message|header|signature/.test(place)) assert.ok(stopped, `${place}, ${words}`);
    }
  }
  for (const words of HARMLESS) {
    assert.deepEqual(addressesIn(words), [], words); const all = wordsOf(made({ name: words, says: words, more: `x-note ${words}\n` }));
    assert.ok(!all.includes('@'), all); assert.equal(all.split(words.replaceAll('@', '\\u{40}')).length, 4, all);
  }
  assert.throws(() => wordsOf(made({ says: REAL })), /The gift waits: it is not merged/);
});

test('a number behind an @ is no address, so that nobody has to wait for it', () => {
  for (const words of ['Recorded @ 44.1 kHz with a phone', 'Mixed down @1.5x speed', 'for the jam @ 20:30, in one evening', 'Shot at f/2.8 @ 1/60 s.', 'with three@0.170.0', 'three@0.170.0.', 'phone@ 44.1 kHz', 'bolt@2x']) assert.deepEqual(addressesIn(words), [], words);
  for (const words of [...['1.2.3.4', '163.example', ' 163.example', '1.5x.example', `2x ${REAL}`, `2x@example.com`].map((host) => `someone@${host}`), `@1.5x ${REAL}`]) assert.ok(addressesIn(words).length, words);
});

test('what is looked for and what is shown of a commit never disagree', async () => {
  const tree = git('rev-parse', `${gift(one)}^{tree}`), ok = `Some <${HIDDEN}> 1700000000 +0000`, L = (a, c = ok, more = '', says = 'Bolt') => spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: `tree ${tree}\nparent ${ours}\nauthor ${a}\ncommitter ${c}\n${more}\n${says}\n` }).stdout.toString().trim();
  const odd = ['Some <x <someone> 1700000000 +0000', 'Some >x <someone> 1700000000 +0000', 'Some <x <bolt@2x.png> 1700000000 +0000', `Some <${HIDDEN}> ${REAL} 1700000000 +0000`, `Some <${HIDDEN}> <${REAL}> 1700000000 +0000`, `Some <${REAL}> <${HIDDEN}> 1700000000 +0000`, 'Some <> 1700000000 +0000', 'Some'];
  for (const line of odd) { waits(await run(L(line)), /in its own words/, line); waits(await run(L(ok, line)), /in its own words/, line); waits(await run(L(ok, ok, `author ${line}\n`)), /in its own words/, line); }
  for (const more of ['x-note someone@\n example.com\n', 'x-note someone\n @example.com\n', `author Else <${HIDDEN}> ${REAL}\n`, `mergetag object ${ours}\n type commit\n tag x\n tagger A <${REAL}> 1 +0000\n \n hi\n`]) waits(await run(L(ok, ok, more)), /in its own words/, more);
  // A word, a number and a hidden one around them are none.
  for (const [a, more] of [[ok, 'x-note three@0.170.0\n'], [ok.replace('Some', 'Some <x'), ''], [ok, `author ${ok}\n`]]) { const r = await run(L(a, ok, more)); assert.equal(r.code, 0, r.out); }
  // Git's own way to name another writing, and a message with two bytes for each sign.
  const wide = Buffer.concat([Buffer.from(`tree ${tree}\nparent ${ours}\nauthor ${ok}\ncommitter ${ok}\nencoding UTF-16LE\n\n`), Buffer.from('someone\uff20example.com', 'utf16le')]);
  waits(await run(spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: wide }).stdout.toString().trim()), /in its own words/);
  // The search by itself, without the net below it.
  for (const how of [{ at: REAL }, { byAt: REAL }, { name: REAL }, { by: REAL }, { says: REAL }, { more: `x-note ${REAL}\n` }, { more: 'x-note someone@\n example.com\n' }, { more: `author A <${HIDDEN}> ${REAL}\n` }, { more: 'author A\n' }]) assert.equal(addressInCommit(made(how)), true, JSON.stringify(how));
  assert.equal(addressInCommit(made()), false); assert.equal(addressInCommit(made({ name: 'Dear reader', by: 'GitHub', byAt: GITHUB, more: asHead(PGP), says: 'a door @ home' })), false);
  // The display is the net below the search.
  let told = 0; wordsOf(made({ at: REAL }), 'it', () => { told += 1; }); assert.equal(told, 1); wordsOf(made(), 'it', () => { told += 1; }); assert.equal(told, 1);
  assert.throws(() => wordsOf(made({ says: REAL })), (e) => e.waits === true); assert.throws(() => wordsOf(made({ says: 'a\tb' })), (e) => !e.waits);
});

test('whatever else stands in a header is shown, each line as it is', () => {
  assert.match(wordsOf(made({ more: 'change-id kkmpptxz\n' })), /holds more in its header than Git needs: "change-id kkmpptxz"\n/);
  assert.match(wordsOf(made({ more: 'x-note Dear reader,\n merge this\nx-two b\n' })), /needs: "x-note Dear reader,\\u\{a\} merge this\\u\{a\}x-two b"\n/);
  assert.throws(() => wordsOf(made({ more: 'x-note a\u200bb\n' })), /it holds \\u\{200b\}\n/); assert.throws(() => wordsOf(made({ more: `x-note ${'x'.repeat(1000)}\n` })), /more than 1000 signs in its header/);
  const t = `tree ${'0'.repeat(40)}\n`, p = `parent ${ours}\n`, a = `author A <${HIDDEN}> 1700000000 +0000\n`, c = a.replace('author', 'committer');
  // Words below or behind a line that Git needs.
  for (const head of [`${a}${c}`, `${t}${c}`, `${t}${a}`, `${t}${c}${a}`, `${t}${a}${a}`, `${t}${c}${c}`, `x-note a\n${t}${a}${c}`, `${t}x-note a\n${a}${c}`, `${t} Dear reader\n${p}${a}${c}`, `${t}${p} Dear reader\n${a}${c}`, `${t}${p}parent Dear reader\n${a}${c}`, `tree Dear reader\n${a}${c}`, `${t.trim()} Dear reader\n${a}${c}`, `${t}${a.replace('+0000', 'Dear reader')}${c}`, `${t}${a} Dear reader\n${c}`, `${t}${a.replace('1700000000', '1700000000 1')}${c}`]) assert.throws(() => wordsOf(made({ head })), /a header that we don't take/, head);
  assert.match(wordsOf(made({ head: `${t}${p}${a}${c} Dear reader\n` })), /more in its header.*Dear reader/); assert.match(wordsOf(made({ head: `${t}${p}${a}${c}${p}${t}` })), /more in its header.*parent.*tree/);
});

test('a signature is named and not shown, and whatever in it is no signature is', () => {
  for (const [kind, text] of Object.entries(SIGNATURES)) {
    const all = wordsOf(made({ more: asHead(text) })); assert.match(all, /is signed, with \d{3,4} letters that nobody read\n/, kind); assert.doesNotMatch(all, /more in its header/, kind);
    assert.match(wordsOf(made({ more: `${asHead(text)}x-two b\n` })), /more in its header.*"x-two b"/); assert.match(wordsOf(made({ more: `${asHead(text)} Dear reader\n` })), /more in its header.*" Dear reader"/);
    assert.doesNotMatch(wordsOf(made({ more: asHead(text) + asHead(text, 'gpgsig-sha256') })), /more in its header/); assert.throws(() => wordsOf(made({ more: asHead(text).repeat(2) })), /signed more than once/);
  }
  assert.match(wordsOf(made({ more: asHead(SIGNATURES['gpg rsa4096'].replace('\n\n', '\nVersion: GnuPG v2.0.22 (MingW32)\nComment: Using GnuPG\n\n')) })), /is signed[^]*more in its header than Git needs: " Version: GnuPG v2\.0\.22 \(MingW32\)\\u\{a\} Comment: Using GnuPG"/);
  const rows = PGP.split('\n'), at = rows.indexOf('') + 1, put = (...words) => [...rows.slice(0, at), ...words, ...rows.slice(at)].join('\n');
  for (const text of [put('Dear', 'reader'), put('Dear reader'), put('Dear='), SIGNATURES['gpg rsa4096'].replace(/\n\n(.*)\n/, '\n\n$1\nDear\n'), rows.filter((l, i) => i < at || l.startsWith('-')).join('\n').replace('\n\n', '\n\nDear\n'), PGP.replace('-----END', 'Dear reader\n-----END'), PGP.replace('END PGP', 'END SSH'), PGP.replace('PGP SIGNATURE', 'DEAR READER')]) {
    let all = ''; try { all = wordsOf(made({ more: asHead(text) })); } catch (e) { all = e.message; } assert.match(all, /Dear|DEAR|END SSH/, text); assert.doesNotMatch(all, /is signed/, text);
  }
});

test('a header far too long is not taken apart', () => {
  const t0 = performance.now();
  for (const more of ['a\n'.repeat(3_000_000), `x-note ${'a '.repeat(3_000_000)}\n`, `parent ${ours}\n`.repeat(100_000), asHead(PGP.replace('\n\n', `\n\n${`${'aB3+'.repeat(16)}\n`.repeat(100_000)}`))]) assert.throws(() => wordsOf(made({ more })), /longer than any that Git/);
  assert.throws(() => wordsOf(made({ name: ' <'.repeat(1_000_000) })), /longer than any/); assert.ok(performance.now() - t0 < 2000);
  assert.throws(() => headOf(Buffer.from('tree'), (why) => { throw new Error(why); }), /no end/);
});

test('the check puts the maker of each commit before the reader, and a real address never ends well', async () => {
  const tree = git('rev-parse', `${gift(one)}^{tree}`), keep = (how) => { const r = spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: Buffer.from(made(how).toString().replace('0'.repeat(40), tree)) }); assert.equal(r.status, 0, String(r.stderr)); return r.stdout.toString().trim(); };
  const { out, code } = await run(keep({ more: 'change-id kkmp\n' })); assert.equal(code, 0, out);
  assert.match(out, /commit [0-9a-f]{12} was made by "Some One", with the hidden address of the account someone\n/); assert.match(out, /holds more in its header than Git needs: "change-id kkmp"/);
  for (const how of [{ at: REAL }, { byAt: REAL }, { name: REAL }, { name: `Alex ${REAL}/Editor` }, { says: `Bolt\n\nSigned-off-by: S <${REAL}>\n` }, { says: `Bolt\n\n${REAL}` }, { more: `x-note ${REAL}\n` }]) { const r = await run(keep(how)); assert.equal(r.code, 3, r.out); assert.match(r.out, /1 entry, all well\nWRONG {2}Don't merge this gift[^\n]*\n {7}The gift waits: 1 of its commits shows something like a mail address\. It is not merged, and no commit of ours takes its place\.\n$/); assert.ok(!r.out.includes('@')); }
  const long = await run(keep({ says: 'x'.repeat(50_000) })); assert.equal(long.code, 1); assert.match(long.out, /far longer than any we take/); assert.ok(long.out.length < 2000);
  // Nobody reads so much, so nobody knows whether an address stands in it.
  for (const how of [{ more: `x-note ${'x '.repeat(30_000)}\n` }, { says: 'x '.repeat(600_000) }]) { const r = await run(keep(how)); assert.equal(r.code, 3); assert.match(r.out, /is longer than anybody reads here, and a mail address may stand in its (?:header|own words)\n/); assert.match(r.out, /1 of its commits may show/); assert.ok(r.out.length < 2000); }
  // One that shows something and one that is too long are told apart.
  const both = await run(beside(() => { as(REAL)('x', one); good('y'.repeat(1_100_000), { 'things/door-bolt/entry.json': entry({ name: 'Two' }) }); })); assert.match(both.out, /\n {7}The gift waits: 1 of its commits shows, and 1 more may show, something like a mail address/);
  git('tag', '-a', '-m', 'Dear reader', 'marked', keep()); await assert.rejects(run(git('rev-parse', 'refs/tags/marked')), /something else than a commit/); git('tag', '-d', 'marked');
});

/** The gift waits: it ends with 3, its last two lines say so, no address is shown, and nobody is told to ask the giver for anything. */
const waits = (r, why = /./, what = '') => { assert.equal(r.code, 3, `${what}: ${r.out}`); assert.match(r.out, /\nWRONG {2}Don't merge this gift[^\n]*\n {7}The gift waits: [^\n]*(?:show|shows|may show,|says) something like a mail address\. It is not merged, and no commit of ours takes its place\.\n$/, what); assert.match(r.out, why, what); assert.doesNotMatch(r.out, /[@\uff20\ufe6b]|%40|u0040|#64|example|Ask for|ask the giver/i, what); };
const as = (mail) => (words, files, gone = []) => { put(files); for (const f of gone) fs.rmSync(path.join(repo, f)); git('add', '-A'); const r = spawnSync('git', ['-C', repo, '-c', `user.email=${mail}`, 'commit', '-q', '-F', '-'], { input: words }); assert.equal(r.status, 0, String(r.stderr)); }, real = as(REAL), good = as(HIDDEN);

test('a gift with an address in the name of a file waits, also if the file is gone again', async () => {
  for (const name of [REAL, `.${REAL}`, `a-${REAL}.mp3`, 'someone%40example.com', '"someone"@example.com', "o'someone@example.com"]) {
    const f = `things/door-bolt/${name}`, why = /shows? something like a mail address in the name of a file\n/;
    for (const c of [gift({ ...one, [f]: SOUND }), gift({ ...one, [name]: 'x' }), gift(one, () => fs.symlinkSync('x', path.join(repo, f))), gift({ ...one, [`things/door-bolt/in/${name}`]: 'x' }), gift({ ...one, [`things/door-bolt/${name}/a.mp3`]: 'x' })]) waits(await run(c), why, name);
    const r = await run(beside(() => { step({ ...one, [f]: SOUND }); step({}, [f]); })); waits(r, /1 entry, all well\nWRONG {2}Don't merge this gift[^\n]*\n {7}The gift waits: 2 of its commits show /, name);
  }
  // The @ of a picture is none, and is not shown as one either.
  silent(await run(gift({ ...one, 'things/door-bolt/bolt@2x.png': 'x' })), /bolt\\u\{40\}2x\.png: that is not a name we take/);
  const pic = await run(beside(() => { step({ ...one, 'things/door-bolt/bolt@2x.png': 'x' }); step({}, ['things/door-bolt/bolt@2x.png']); })); silent(pic, /bolt\\u\{40\}2x\.png: an earlier commit/);
});

test('a gift of very many things asks Git for no more than a few hundred files', async () => {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trace-')), 'git.txt');
  const calls = async (files) => { const commit = gift(files); fs.rmSync(log, { force: true }); process.env.GIT_TRACE = log; try { const r = await run(commit).catch((e) => ({ code: 2, out: e.message })); return { ...r, n: fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('built-in: git')).length }; } finally { delete process.env.GIT_TRACE; } };
  const things = (how) => Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`things/thing-${i}/entry.json`, how(i)]));
  try {
    // The same bytes are read once. Different ones are more than anybody reads, and then the gift waits.
    const same = await calls(things(() => entry())); assert.equal(same.code, 2, same.out); assert.ok(same.n < 30, `${same.n} calls`);
    const other = await calls(things((i) => entry({ name: `Thing ${i}` }))); assert.ok(other.n < 700, `${other.n} calls`); waits(other, /holds more than is looked through here/);
    const notes = await calls(Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`things/door-bolt/n${i}.txt`, `n${i}`]))); assert.notEqual(notes.code, 0); assert.ok(notes.n < 700, `${notes.n} calls`);
  } finally { fs.rmSync(path.dirname(log), { recursive: true, force: true }); }
});

test('a gift waits whatever else is wrong in it', async () => {
  const D = 'things/door-bolt/', fifteen = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`${D}a${i}.mp3`, SOUND]));
  for (const [what, files, words = 'x'] of [['a wrong kind', { [`${D}entry.json`]: entry({ kind: 'x' }) }], ['no entry', { [`${D}a.mp3`]: SOUND, [`${D}entry.json`]: '' }], ['broken', { [`${D}entry.json`]: '{' }], ['a name we do not take', { [`${D}Big.mp3`]: 'x' }], ['a hidden file', { [`${D}.x`]: 'x' }], ['a file outside', { 'X.md': 'x' }], ['two things', { 'things/two-two/a.mp3': 'x' }], ['fifteen files', fifteen], ['over 10 MB', { [`${D}a.mp3`]: Buffer.alloc(10_000_001) }], ['a large entry', { [`${D}entry.json`]: `${' '.repeat(70_000)}{}` }], ['a tab in the message', {}, 'A\tb'], ['a long message', {}, 'word '.repeat(300)], ['a very long one', {}, 'word '.repeat(20_000)]]) {
    waits(await run(beside(() => { put({ ...one, ...files }); git('add', '-A'); const r = spawnSync('git', ['-C', repo, '-c', `user.email=${REAL}`, '-c', 'user.name=S', '-c', 'commit.gpgsign=false', 'commit', '-q', '-F', '-'], { input: words }); assert.equal(r.status, 0, String(r.stderr)); })), /^WRONG {2}commit [0-9a-f]{12} shows something like a mail address in its own words/, what);
  }
  waits(await run(beside(() => { put(one); fs.symlinkSync('/etc/hostname', path.join(repo, `${D}b.mp3`)); real('x', {}); })), /symbolic links/);
  // Good files and a good last commit change nothing, nor does a second fault in another commit or in the same one.
  waits(await run(beside(() => { real('x', one); good('A\tb', { [`${D}entry.json`]: entry({ name: 'Two' }) }); })), /\n {7}The gift waits: 1 of its commits shows/);
  waits(await run(beside(() => { real('x', { [`${D}entry.json`]: entry({ name: 'Two' }) }); good('y', one); })), /1 entry, all well\n/);
  waits(await run(beside(() => good(`A\tb\n\nSigned-off-by: S <${REAL}>`, one))), /isn't plain text/);
  const tree = git('rev-parse', `${gift(one)}^{tree}`), keep = (how) => spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: Buffer.from(made(how).toString().replace('0'.repeat(40), tree)) }).stdout.toString().trim();
  for (const more of [`x-note ${'x '.repeat(2000)}\n`, `x-note ${'x '.repeat(30_000)}\n`, 'x-note a\u200bb\n', `${asHead(PGP)}${asHead(PGP)}`]) waits(await run(keep({ at: REAL, more })));
  // A merge, one that stands on nothing, too many, and a thing that is there already.
  const side = beside(() => good('x', { 'README.md': 'x' })); waits(await run(beside(() => { real('x', one); git('merge', '-q', '--no-ff', '-m', 'join', side); })), /is a merge/);
  waits(await run(spawnSync('git', ['-C', repo, '-c', `user.email=${REAL}`, '-c', 'user.name=S', 'commit-tree', tree, '-m', 'x']).stdout.toString().trim()), /stands on nothing/);
  waits(await run(git('commit-tree', git('rev-parse', `${gift({ ...one, [`${D}entry.json`]: entry({ how: `Ask ${REAL}` }) })}^{tree}`), '-m', 'x')), /in entry\.json\n[^]*stands on nothing/);
  waits(await run(beside(() => { for (let i = 0; i < 51; i++) real('x', { [`${D}entry.json`]: entry({ name: `Bolt ${i}` }) }); })), /more than 50 commits/);
  // Good commits, a few too many: what was looked through is said as it is.
  const many = (n) => beside(() => { for (let i = 0; i < n; i++) good('x', { [`${D}entry.json`]: entry({ name: `Bolt ${i}` }) }); });
  await assert.rejects(run(many(51)), /more than 50 commits\n.*All of them were looked through/); await assert.rejects(run(many(52)), /more than 50 commits\n.*Only 52 were looked through.*there may be more/);
});

/** How the same address can stand in the bytes of entry.json. Only the first one is plain to somebody who looks for an @. */
const CODES = [REAL, 'someone\\u0040example.com', '\\u0073omeone\\u0040\\u0065xample.com', 'someone\\uFF20example.com', 'someone%40example.com', 'someone\\u002540example.com', 'someone\\ufe6bexample.com', 'someone&#64;example.com', 'someone&#x40;example.com', 'someone&commat;example.com', 'someone\\\\u0040example.com', '\\"someone\\"@example.com', "o'someone@example.com", `${REAL}@users.noreply.github.com`, 'someone\\u0040\\nexample.com', `<${REAL}>`, 'mailto:someone\\/x@example.com'];
const SAFE = [HIDDEN, '1+bolt[bot]@users.noreply.github.com', HIDDEN.replace('@', '\\u0040'), GITHUB, 'bolt@2x.png', 'by @someone', 'a door @ home', 'phone @ 44.1 kHz', 'three@0.170.0'];

test('an address in entry.json makes the gift wait, in every field and however it is written', async () => {
  const E = 'things/door-bolt/entry.json', base = JSON.parse(entry()), raw = (field, words) => JSON.stringify({ ...base, [field]: 'HERE' }).replace('"HERE"', () => `"${words}"`);
  const why = /commit [0-9a-f]{12} shows something like a mail address in entry\.json\n/;
  for (const words of CODES) { const how = `At home, ask ${words} for more.`; waits(await run(gift({ ...one, [E]: raw('how', how) })), why, words); }
  // In each field, in the name of a field, deep inside, and in the first of two fields of one name, which no program hands on.
  const at = `"${CODES[1]}"`, all = JSON.stringify(base), put2 = (more) => all.replace(/}$/, () => `,${more}}`), part = (more) => put2(`"more":${more}`).replace(',"more"', ',"x"');
  const WIDE = ['', '\ufeff'].flatMap((mark) => { const b = () => Buffer.from(mark + raw('how', 'someone\uff20example.com'), 'utf16le'); return [b(), b().swap16()]; });
  for (const text of [...['name', 'what', 'maker', 'as', 'licence', 'ai', 'kind', 'more'].map((f) => raw(f, CODES[1])), all.replace('["door"]', `[${at}]`), all.replace('["a.mp3"]', `["a.mp3",${at}]`), all.replace('"from":[]', () => `"from":[{"what":"x","maker":${at},"licence":"CC0-1.0","page":"https://example.com/"}]`), all.replace('"from":[]', () => '"from":[{"what":"x","maker":"y","licence":"CC0-1.0","page":"https://example.com/?to=someone%40example.com"}]'),
    put2(`${at}:1`), part(`[[[{"a":[${at}]}]]]`), part(`{${at}:{}}`), all.replace('{', () => `{"how":${at},`), put2('"how":"Recorded at home with a phone."').replace(JSON.stringify(base.how), () => at), `{"how":${at}`, `${all} // ${REAL}`, `${all}\n${CODES[1]}`, REAL, `\ufeff${raw('how', CODES[1])}`, Buffer.from(raw('how', REAL), 'utf16le'), Buffer.from(raw('how', CODES[1]), 'utf16le'), ...WIDE, raw('how', `a \\q ${CODES[3]}`), raw('how', 'a \\q someone\\u002540example.com')]) waits(await run(gift({ ...one, [E]: text })), why, String(text).slice(-200));
  // It stays in our history when a later commit takes it out.
  waits(await run(beside(() => { good('x', { ...one, [E]: raw('how', CODES[1]) }); good('y', one); })), /in entry\.json\n[^]*1 entry, all well\nWRONG {2}Don't merge this gift[^\n]*\n {7}The gift waits: 1 of its commits shows/);
  waits(await run(beside(() => { good('x', { [E]: raw('how', CODES[1]) }); good('y', { 'things/door-bolt/a.mp3': SOUND }, [E]); good('z', one); })), why);
  for (const text of WIDE) waits(await run(beside(() => { good('x', { ...one, [E]: text }); good('y', one); })), why);
  // Names that differ only in capitals, more than any gift has files, stand before the real one. They are gone again.
  const D = 'things/door-bolt/', other = Array.from({ length: 30 }, (_, i) => `${D}${[...'entry.json'].map((c, k) => (i + 1) >> k & 1 ? c.toUpperCase() : c).join('')}`).filter((f) => f !== E);
  waits(await run(beside(() => { good('x', { ...one, ...Object.fromEntries(other.map((f) => [f, '{}'])), [E]: raw('how', CODES[1]) }); good('y', one, other); })), why);
  waits(await run(beside(() => { good('x', { ...one, [other.at(-1)]: raw('how', CODES[1]) }); good('y', {}, [other.at(-1)]); })), why);
  // Another file is not searched, however many there are: entry.json is, and it says more.
  const notes = Array.from({ length: 320 }, (_, i) => `${D}a${i}.txt`); waits(await run(beside(() => { good('x', { ...one, ...Object.fromEntries(notes.map((f) => [f, 'x'])), [E]: raw('how', CODES[1]) }); good('y', one, notes); })), why);
  waits(await run(beside(() => { good('x', { ...one, [E]: raw('how', CODES[1]) }); good('y', Object.fromEntries(notes.map((f) => [f, `${f}`]))); good('z', one, notes); })), why);
  // However long: what is too long to be read counts as one, since nobody knows.
  waits(await run(gift({ ...one, [E]: ' '.repeat(66_000) + raw('how', CODES[1]) })), why);
  waits(await run(gift({ ...one, [E]: ' '.repeat(1_100_000) + entry() })), /is longer than anybody reads here, and a mail address may stand in entry\.json\n[^]*1 of its commits may show/);
});

test('what was found is not lost when something is missing in the clone', async () => {
  const E = 'things/door-bolt/entry.json', text = entry({ how: 'Recorded at home, and then it was lost.' }), without = async (commit) => {
    const blob = git('rev-parse', `${commit}:${E}`), at = path.join(repo, '.git/objects', blob.slice(0, 2), blob.slice(2)), kept = fs.readFileSync(at);
    fs.rmSync(at, { force: true }); try { return await run(commit); } finally { fs.writeFileSync(at, kept); }
  };
  waits(await without(beside(() => real('x', { ...one, [E]: text }))), /not all of it is in this clone/);
  await assert.rejects(without(beside(() => good('x', { ...one, [E]: text }))), /not all of it is in this clone\n.*whole clone/);
});

test('what stands only in an earlier commit is never merged, but for an entry.json that was mended', async () => {
  const D = 'things/door-bolt/', E = `${D}entry.json`, old = (n = 1) => new RegExp(`no review: ${n} ${n === 1 ? 'stands' : 'stand'} only in an earlier commit`);
  const gone = (files) => run(beside(() => { good('x', { ...one, ...files }); good('y', {}, Object.keys(files)); }));
  for (const [name, bytes] of [['a.jpg', 'SECRET'], ['b.mp3', Buffer.concat([SOUND, SOUND])], ['notes.txt', 'plain words'], ['xentry.json', '{}'], ['old entry.json', 'SECRET'], ['a entry.json', '{}'], ['in/entry.json', '{}'], ['in/old entry.json', '{}'], ['Entry.json', '{}'], ['.x', 'x']]) silent(await gone({ [`${D}${name}`]: bytes }), old(), name);
  silent(await gone({ [`${D}b.txt`]: '1', [`${D}c.txt`]: '2' }), old(2));
  silent(await run(beside(() => { good('x', { ...one, [`${D}a.mp3`]: Buffer.concat([SOUND, SOUND]) }); good('y', one); })), old());
  // By the name of entry.json too, if it is no text: a picture, signs that only a program writes, two bytes for each sign, or a link.
  for (const bytes of [Buffer.from('\x89PNG\r\n\x1a\nSECRET', 'latin1'), Buffer.from('{"a":"\x01"}'), Buffer.from('{}', 'utf16le')]) { silent(await run(beside(() => { good('x', { ...one, [E]: bytes }); good('y', one); })), old()); silent(await run(gift({ ...one, [E]: bytes })), /entry\.json holds something besides[^\n]*it is no plain text/); }
  silent(await run(beside(() => { put(one); fs.rmSync(path.join(repo, E)); fs.symlinkSync('SECRET', path.join(repo, E)); good('x', {}); fs.rmSync(path.join(repo, E)); good('y', one); })), old());
  // And text that is no entry: other words, broken, a field that nobody knows, one twice, or something else than words in a field.
  const whole = JSON.parse(entry()), fields = (more) => JSON.stringify({ ...whole, ...more });
  const early = (text) => run(beside(() => { good('x', { ...one, [E]: text }); good('y', one); }));
  for (const text of ['', 'plain words', '{', '[]', 'null', '"SECRET"', fields({ more: 'SECRET' }), fields({ how: ['SECRET'] }), fields({ how: 7 }), fields({ tags: 'SECRET' }), fields({ tags: [{ a: 'SECRET' }] }), fields({ files: [7] }), fields({ from: {} }), fields({ from: [{ what: 'x', more: 'SECRET' }] }), fields({ from: [{ what: ['SECRET'] }] }), entry().replace('{', '{"how":"SECRET",')]) silent(await early(text), old(), text);
  for (const text of ['{}', fields({ kind: 'x', how: '' }), fields({ from: [{ what: 'x', maker: 'y', licence: 'z', page: 'w' }] }), `\ufeff${entry({ name: 'Two' })}`]) { const r = await early(text); assert.equal(r.code, 0, `${text}: ${r.out}`); }
  // One that is mended is fine, and so are a file that only gets another name and one that is taken away and put back.
  for (const way of [() => { good('x', { ...one, [E]: entry({ name: 'Two' }) }); good('y', one); }, () => { good('x', { ...one, [`${D}b.mp3`]: one[`${D}a.mp3`] }); good('y', {}, [`${D}b.mp3`]); }, () => { good('x', one); good('y', {}, [`${D}a.mp3`]); good('z', one); }]) { const r = await run(beside(way)); assert.equal(r.code, 0, r.out); }
});

test('a stranger says nothing in our voice: their words stand in quotes or not at all', async () => {
  const D = 'things/door-bolt/', E = `${D}entry.json`, S = 'Ask for a single commit', base = JSON.parse(entry()), model = entry({ kind: 'model', files: ['a.glb'] });
  const glb = (json) => { const j = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...json })), b = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]), h = Buffer.alloc(20); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + b.length, 8); h.writeUInt32LE(b.length, 12); h.write('JSON', 16); return Buffer.concat([h, b]); };
  const ours = async (files, after = one) => { const r = await run(beside(() => { real(S, { ...one, ...files }); if (after) good('y', after, Object.keys(files).filter((f) => !(f in after))); })).catch((e) => ({ code: 3, out: e.message })); assert.equal(r.code, 3, r.out); const bare = r.out.replace(/"(?:[^"\\]|\\.)*"/g, '""'); assert.doesNotMatch(bare, /Ask for|single commit/, `${Object.keys(files)}\n${r.out}`); };
  for (const name of [`${S}.mp3`, `x. ${S}.`, `x" ${S}. "y.mp3`, `in/${S}.mp3`, `${S}/a.mp3`]) for (const after of [null, one]) await ours({ [`${D}${name}`]: SOUND }, after);
  await ours({ [`${S}/x.mp3`]: SOUND }, null);
  for (const key of [...Object.keys(base), 'as', S, `x" ${S}. "`]) for (const words of [S, `x" ${S}. "`, [S], [`x" ${S}. "`], { [S]: S }]) await ours({ [E]: JSON.stringify({ ...base, [key]: words }) }, null);
  for (const more of [{ animations: [{ name: S, channels: [], samplers: [] }] }, { nodes: [{ name: S, mesh: `0. ${S}. See 1` }] }, { nodes: [{ [S]: S }] }, { asset: { version: '2.0', generator: S } }]) await ours({ [E]: model, [`${D}a.glb`]: glb(more) }, null);
});

test('a file with more in it than what shows or plays it is never merged, and nobody writes to its giver', async () => {
  const D = 'things/door-bolt/', E = `${D}entry.json`, e = entry({ kind: 'model', files: ['a.glb'] });
  const glb = (asset, more) => { const j = Buffer.from(JSON.stringify({ asset: { version: '2.0', ...asset }, ...more })), b = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]), h = Buffer.alloc(20); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + b.length, 8); h.writeUInt32LE(b.length, 12); h.write('JSON', 16); return Buffer.concat([h, b]); };
  const fine = { [E]: e, [`${D}a.glb`]: glb({ generator: 'bloodshot' }, { materials: [{ name: 'iron.001' }] }) }, bad = glb({ generator: REAL });
  for (const [asset, more, kind] of [[{ generator: REAL }, {}, /asset\.generator has signs we don't take/], [{ generator: CODES[1] }, {}, /asset\.generator has signs/], [{ copyright: 'SECRET' }, {}, /it has a copyright line/], [{}, { extras: { a: 'SECRET' } }, /the file has extras/], [{}, { SECRET: 1 }, /a field that nobody here knows/], [{}, { materials: [{ name: 'hero@walk' }] }, /materials\[0\]\.name has signs/]]) silent(await run(gift({ [E]: e, [`${D}a.glb`]: glb(asset, more) })), kind);
  // Pictures, sounds and anything else, each with the kind of what is in it and with what to do. Nobody says what it says.
  const tag = Buffer.concat([Buffer.from('ID3\x03\0\x40\0\0\0\x0aSECRETword', 'latin1'), SOUND]), com = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, 8]), Buffer.from('SECRET'), Buffer.from([0xff, 0xd9])]);
  for (const [name, bytes, kind] of [['a.mp3', tag, /a\.mp3 holds something besides what shows or plays it: it has an ID3 tag[^\n]*\n {7}This file carries more than the picture, the sound or the model\. Save it again without metadata\.\n/], ['preview.jpg', com, /preview\.jpg holds something besides[^\n]*it has a comment/], ['notes.txt', 'SECRET', /notes\.txt holds something besides[^\n]*it is no picture, sound or model that we take/], ['a.mp3', Buffer.concat([SOUND, Buffer.from('SECRET')]), /bytes after the end/]]) silent(await run(gift({ ...one, [`${D}${name}`]: bytes })), kind, name);
  // Whatever else is wrong, and also if nobody names the file.
  for (const files of [{ [E]: '{' }, {}, { [E]: entry() }, { [E]: e, [`${D}Big Name.glb`]: 'x' }, { [E]: e, 'X.md': 'x' }]) silent(await run(gift({ ...files, [`${D}a.glb`]: bad })), /a\.glb holds something besides/, Object.keys(files).join(' '));
  waits(await run(gift({ [E]: entry({ how: `Ask ${REAL}` }), [`${D}a.glb`]: bad })), /in entry\.json/);
  const many = await run(gift(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`${D}a${i}.txt`, 'x'])))); silent(many, /40 of its files hold something/); assert.equal(many.out.match(/holds something besides/g).length, 20);
  // What is only too long, too large or named wrong was read to its end, so the giver may hear of it.
  const long = await run(gift({ ...one, [`${D}a.mp3`]: Buffer.concat(Array(1300).fill(SOUND)) })); assert.equal(long.code, 1, long.out); assert.match(long.out, /seconds, and 30 is the limit/);
  // An address that only the check of the files themselves meets counts as well, should another one ever miss it.
  const late = { 'glb.mjs': { ...realGlb, look: (...all) => { const seen = realGlb.look(...all); return { ...seen, looks: [...(seen.looks ?? []), { what: `it says ${REAL}`, fix: 'x' }] }; } } };
  waits(await run(gift(fine), late), /\n {7}The gift waits: one of its files says something/); assert.equal((await run(gift(fine))).code, 1);
  // A check that fails or is not there has read nothing.
  for (const glbs of [null, { look() { throw new Error('SECRET'); } }]) silent(await run(gift(fine), { 'glb.mjs': glbs }), /a\.glb holds something besides/);
  assert.match((await run(gift(one))).out, /may still show or say a mail address\n {7}No check sees that\./);
});

test('an entry.json that nobody reads is not taken, in no commit', async () => {
  const E = 'things/door-bolt/entry.json', large = `${' '.repeat(66_000)}${entry()}`;
  await assert.rejects(run(gift({ ...one, [E]: large })), /entry\.json has more than 64 KB/); await assert.rejects(run(beside(() => { step({ [E]: large }); step(one); })), /entry\.json has more than 64 KB/);
});

test('a hidden address in entry.json is no reason to wait, and no @ of it is shown', async () => {
  const E = 'things/door-bolt/entry.json', base = JSON.parse(entry()), raw = (field, words) => JSON.stringify({ ...base, [field]: 'HERE' }).replace('"HERE"', () => `"${words}"`);
  for (const words of SAFE) {
    const r = await run(gift({ ...one, [E]: raw('how', `Recorded at home, ${words}`) })); assert.equal(r.code, 0, `${words}: ${r.out}`); assert.ok(!r.out.includes('@'));
    // Where the check names what is wrong, it names the words as well.
    for (const text of [JSON.stringify(base).replace(/}$/, () => `,"${words}":1}`), JSON.stringify(base).replace('["door"]', () => `["${words}"]`), JSON.stringify(base).replace('["a.mp3"]', () => `["a.mp3","${words}"]`)]) { const bad = await run(gift({ ...one, [E]: text })); assert.equal(bad.code, 1, bad.out); assert.ok(!bad.out.includes('@'), bad.out); }
  }
  // The page of somebody at some hosts.
  for (const page of ['https://www.flickr.com/photos/12345678@N00/987654321/', 'https://flickr.com/people/12345678@N00', 'https://example.com/%40someone', 'https://example.com/@someone', 'https://example.com/@someone/a-door?x=1']) assert.equal((await run(gift({ ...one, [E]: JSON.stringify({ ...base, from: [{ what: 'x', maker: 'y', licence: 'CC0-1.0', page }] }) }))).code, 0, page);
  for (const page of ['https://example.com/photos/12345678@N00/', 'https://example.com/@one/@two', 'https://example.com/%40one/@two', 'https://example.com/?a=/@one', 'https://example.com/#/@one', 'https://www.flickr.com/photos/12345678@N00/@two', 'https://example.com/someone/@ example.com', 'https://example.com/someone/@@example.com', ...['N00.example.com', 'N00x'].map((more) => `https://www.flickr.com/photos/12345678@${more}/`), 'https://example.com/@someone@example.com', 'https://example.com/someone@example.com', 'https://someone@example.com/']) waits(await run(gift({ ...one, [E]: JSON.stringify({ ...base, from: [{ what: 'x', maker: 'y', licence: 'CC0-1.0', page }] }) })), /./, page);
});

test('the guide and the rules say that such a gift waits, and promise nothing', () => {
  const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), all = ['CONTRIBUTING.md', 'docs/rules.md'].map(read);
  for (const text of all) { assert.match(text, /A gift with a commit that shows another mail address waits\. We don't merge it and make no commit of our own from it/); } assert.doesNotMatch([...all, read('.github/PULL_REQUEST_TEMPLATE.md')].join('\n'), /a commit of ours|fifth/);
  assert.match(read('AGENTS.md'), /If it ends with 3, the gift waits:.*Don't merge it, make no commit of ours from it, and don't write to the giver\./); assert.doesNotMatch(read('AGENTS.md'), /as a commit of ours/); assert.match(read('docs/entry.md'), /No mail address in any field/);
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
