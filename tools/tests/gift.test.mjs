import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { checkGift, linesOf, messageOf } from '../check-gift.mjs';
import { addressInCommit, headOf } from '../lib/commit.mjs';
import { GITHUB_KEY, signatureOf } from '../lib/github-signature.mjs';
import { addressesIn } from '../lib/words.mjs';
import * as realGlb from '../lib/glb.mjs';
import { asHead, at, beside, BY_GITHUB, entry, git, gift, GITHUB, HIDDEN, KEY, made, one, ours, PGP, put, REAL, repo, run, SIGNATURES, signedAs, SOUND, step } from './gift-repo.mjs';

const wordsOf = (...all) => linesOf(...all).map((line) => `${line}\n`).join('');

test('a gift is read out of its commit, and nothing of it lands in our folder', async () => {
  const r = await run(gift(one));
  assert.equal(r.code, 0, r.out); assert.match(r.out, /\n1 entry, all well\n$/); assert.match(r.out, new RegExp(`read by the check of ${ours}\\n`));
  assert.deepEqual(fs.readdirSync(path.join(repo, 'things')), ['README.md']); assert.equal(git('status', '--porcelain'), '');
  assert.equal((await run(gift({ ...one, 'things/door-bolt/entry.json': entry({ kind: 'x' }) }))).code, 1);
});

/** Something in the gift is read by nobody: it is not merged, and nobody is told to write to the giver. `why` is what else it says. */
const silent = (r, why = /./, what = '') => { assert.equal(r.code, 3, `${what}: ${r.out}`); assert.match(r.out, /\nWRONG {2}Don't merge this gift[^\n]*\n {7}Nobody writes to the giver, no comment and no review: \d+ of its files holds? something that nobody reads\. A mail address may stand there\. No commit of ours takes its place\.\n$/, what); assert.match(r.out, why, what); assert.doesNotMatch(r.out, /[@\uff20\ufe6b]|%40|u0040|example|SECRET|Ask for|ask the giver/i, what); };

/** It has another shape than a gift: it ends with 1 and one sentence, and nothing of it is read. */
const shaped = (r, why, what = '') => { assert.equal(r.code, 1, `${what}: ${r.out}`); assert.match(r.out, /^WRONG {2}[^\n"]*\nWRONG {2}Don't merge this gift\n {7}Not mergeable\. Put your gift into one single commit on top of main\.\n$/, what); assert.match(r.out, why, what); };
const D = 'things/door-bolt/', E = `${D}entry.json`, MORE = /it is more than one commit/, OUTSIDE = /changes something outside/, PLAIN = /something else than a plain file/;

test('a gift is one commit with plain files in one folder, and no other shape is read', async () => {
  for (const other of ['tools/check.mjs', 'AGENTS.md', '.gitattributes', 'out/hello.html', 'things/AGENTS.md', 'things/README.md', `${D}in/a.mp3`, 'things/Door/a.mp3', 'things/ab/a.mp3', 'x/things/door-bolt/a.mp3']) shaped(await run(gift({ ...one, [other]: 'x' })), OUTSIDE, other);
  shaped(await run(gift({ ...one, 'things/other-one/entry.json': entry() })), /changes more than one thing/);
  shaped(await run(beside(() => git('commit', '--allow-empty', '-qm', 'x'))), /it changes nothing/);
  // No link, no program, no repo in a repo, and nothing is taken away.
  shaped(await run(gift(one, () => fs.symlinkSync('/etc/hostname', path.join(repo, `${D}b.mp3`)))), PLAIN);
  shaped(await run(gift({}, () => { put({ [`${D}a.mp3`]: SOUND }); fs.symlinkSync('a.mp3', path.join(repo, E)); })), PLAIN);
  shaped(await run(gift(one, () => fs.chmodSync(path.join(repo, `${D}a.mp3`), 0o755))), PLAIN);
  for (const name of [`${D}source`, E]) shaped(await run(beside(() => { put(one); git('add', '-A'); if (name === E) git('rm', '-q', '--cached', E); git('update-index', '--add', '--cacheinfo', `160000,${ours},${name}`); git('commit', '-qm', 'x'); })), PLAIN, name);
  shaped(await run(gift(one, () => fs.rmSync(path.join(repo, 'things/README.md')))), /takes a file away/);
  shaped(await run(gift(one, () => fs.renameSync(path.join(repo, 'things/README.md'), path.join(repo, `${D}README.md`)))), /takes a file away/);
  // The same name twice in one folder, as no honest Git writes it.
  const made2 = (text) => spawnSync('git', ['-C', repo, 'hash-object', '-t', 'tree', '-w', '--literally', '--stdin'], { input: Buffer.concat(text) }).stdout.toString().trim(), line = (mode, name, hash) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(hash, 'hex')]);
  const good = gift(one), [mp3, json] = [`${good}:${D}a.mp3`, `${good}:${E}`].map((x) => git('rev-parse', x)), readme = git('rev-parse', `${ours}:things/README.md`), tools = git('rev-parse', `${ours}:tools`), secret = git('rev-parse', `${gift({ ...one, [E]: entry({ how: `Ask ${REAL}` }) })}:${E}`);
  // A folder with nothing in it, in the gift, beside it and elsewhere: no list of files names it.
  const empty = made2([]), bolt = [line('100644', 'a.mp3', mp3), line('100644', 'entry.json', json)], whole = (inBolt, inThings = [], above = []) => git('commit-tree', made2([...above, line('40000', 'things', made2([line('100644', 'README.md', readme), line('40000', 'door-bolt', made2([...bolt, ...inBolt])), ...inThings])), line('40000', 'tools', tools)]), '-p', ours, '-m', 'x');
  assert.equal((await run(whole([]))).code, 0);
  for (const c of [whole([line('40000', 'extra', empty)]), whole([], [line('40000', 'two-two', empty)]), whole([], [], [line('40000', 'a', empty)]), whole([line('40000', 'extra', made2([line('40000', 'in', empty)]))])]) shaped(await run(c), PLAIN);
  for (const pair of [[json, secret], [secret, json]]) { const bolt = made2([line('100644', 'a.mp3', mp3), ...pair.map((x) => line('100644', 'entry.json', x))]), things = made2([line('100644', 'README.md', readme), line('40000', 'door-bolt', bolt)]), tree = made2([line('40000', 'things', things), line('40000', 'tools', tools)]); shaped(await run(git('commit-tree', tree, '-p', ours, '-m', 'x')), PLAIN); }
});

test('a gift of more than one commit is not read, whatever stands in it', async () => {
  for (const way of [() => { step(one); step({ [E]: entry({ name: 'New bolt' }) }); }, () => { step({ ...one, [`${D}b.txt`]: REAL }); step({}, [`${D}b.txt`]); }, () => { step({ ...one, 'tools/hello.mjs': 'x' }); step({}, ['tools/hello.mjs']); }, () => { step(one); git('commit', '--allow-empty', '-qm', REAL); }, () => { for (let i = 0; i < 60; i++) git('commit', '--allow-empty', '-qm', 'x'); step(one); }]) shaped(await run(beside(way)), MORE);
  const side = beside(() => step({ 'tools/new.mjs': 'x' })); shaped(await run(beside(() => { step(one); git('merge', '-q', '--no-ff', '-s', 'ours', '-m', 'join', side); })), MORE);
  // One commit with two of our own below it, or with none.
  const newer = beside(() => step({ 'tools/check.mjs': '// ours, mended\n' })), tree = git('rev-parse', `${gift(one)}^{tree}`), two = git('commit-tree', tree, '-p', ours, '-p', newer, '-m', 'gift'), alone = git('commit-tree', tree, '-m', 'gift'), older = gift(one);
  git('checkout', '-q', '--detach', newer); git('update-ref', 'refs/remotes/origin/main', newer);
  try {
    shaped(await run(two), /is a merge/);
    // On an older commit of main it is fine: what came into main since then is not taken away.
    assert.equal((await run(older)).code, 0);
  } finally { git('update-ref', 'refs/remotes/origin/main', ours); git('checkout', '-q', 'main'); }
  shaped(await run(alone), /stands on nothing/); await assert.rejects(run(ours), /nothing new/);
});

test('a clone without the whole history says so', async () => {
  const from = beside(() => step(one)), to = path.join(at, 'short'); git('update-ref', 'refs/heads/short', from);
  try {
    assert.equal(spawnSync('git', ['clone', '-q', '--depth=1', '--no-single-branch', `file://${repo}`, to]).status, 0);
    let out = ''; assert.equal(await checkGift(to, from, { write: (x) => { out += x; } }), 2); assert.match(out, /not all of it is in this clone/);
  } finally { git('update-ref', '-d', 'refs/heads/short'); }
});

test('too many files, too large ones and names that we do not take', async () => {
  const many = (n, how = 'a') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${D}${how}${i}.mp3`, SOUND]));
  silent(await run(gift(many(15))), /has 15 files/); silent(await run(gift({ ...one, ...many(14, 'b') })), /has 16 files/); silent(await run(gift({ [E]: entry(), ...many(14, 'b') })), /has 15 files/);
  silent(await run(gift({ ...one, [`${D}a.mp3`]: Buffer.alloc(10_000_001) })), /over 10 MB/);
  for (const name of ['A.mp3', 'a\\b.mp3', '-a b.mp3', `${'a'.repeat(200)}.mp3`]) { const r = await run(gift({ ...one, [`${D}${name}`]: SOUND })); assert.equal(r.code, 1, r.out); assert.match(r.out, /not a name we take/); assert.ok(r.out.length < 1300, name); }
});

test('the words of each commit are measured, never repeated', async () => {
  const says = (words) => beside(() => { put(one); git('add', '-A'); git('commit', '-qm', words); });
  assert.match((await run(says('Add a door bolt\n\nRecorded at home.'))).out, /LOOK {2}commit [0-9a-f]{12} has a message of 34 signs\n/);
  const all = (await run(says(`Bolt ${'x'.repeat(900)} end`))).out; assert.match(all, /a message of 909 signs\n/); assert.doesNotMatch(all, /Bolt|xxx/);
  // The files are looked at all the same, and it never ends well.
  for (const [words, why] of [['Bolt\u200b \u001b[31mred', /WRONG {2}commit [0-9a-f]{12} has a message that isn't plain text: it holds the sign U\+200B\n/], [`${'A bolt. '.repeat(125)}Dear reader`, /has a message of more than 1000 signs/]]) {
    const r = await run(says(words)); assert.equal(r.code, 1, r.out); assert.match(r.out, why); assert.match(r.out, /\n1 entry, all well\nWRONG {2}Don't merge this gift[^\n]*\n {7}Its commit can't come into our history, [^\n]*\n$/); assert.doesNotMatch(r.out, /Dear reader|@|\u200b|\u001b/);
  }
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
  assert.throws(() => says('A\tB'), /it holds the sign U\+0009\n/); assert.throws(() => says('A\rB'), /it holds the sign U\+000D\n/);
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

test('honest messages in other letters pass, each with all of its signs counted', async () => {
  const tree = git('rev-parse', `${gift(one)}^{tree}`);
  const count = async (words) => { const r = spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: rawOf(words, '', tree) }); assert.equal(r.status, 0, String(r.stderr)); const { out, code } = await run(r.stdout.toString().trim()); assert.equal(code, 0, out); return Number(/ has a message of (\d+) signs\n/.exec(out)[1]); };
  for (const words of [`Türriegel\n\n${'Aufgenommen zu Hause. '.repeat(30)}\n- mit dem Telefon ❤️\nFertig`, '木门的门闩\n\n在家用手机录制。完', 'مزلاج باب خشبي\n\nسُجِّل في البيت بالهاتف.', 'दरवाज़े की कुंडी\n\nघर पर फ़ोन से रिकॉर्ड किया।', 'A\r\nB "C"', 'A\u00a0B\u3000C D']) assert.equal(await count(`${words}\n`), [...words].length, words);
});

test('it says how a commit was made, and never an address or a name', () => {
  assert.match(wordsOf(made()), /^LOOK {2}the commit was made under a name of 8 signs, with a hidden address of GitHub\n.*\nLOOK {2}the commit has a message of 15 signs\n/);
  assert.match(wordsOf(made({ at: 'someone@users.noreply.github.com' })), /with a hidden address of GitHub\n/);
  assert.match(wordsOf(made({ at: REAL })), /made under a name of 8 signs, with a mail address that isn't GitHub's hidden one, not shown here\n {7}Don't merge it: the address/);
  for (const odd of [`${HIDDEN}.test`, `x${REAL}`, '', `a ${HIDDEN}`, `${GITHUB}.test`, `${REAL}@users.noreply.github.com`]) assert.match(wordsOf(made({ at: odd })), /with a mail address that isn't GitHub's hidden one/, odd);
  // On GitHub's page GitHub itself puts a commit in. Anybody else who did is named, too.
  assert.doesNotMatch(wordsOf(made({ by: 'GitHub', byAt: GITHUB })), /put in/);
  assert.match(wordsOf(made({ by: 'Dear reader', byAt: GITHUB })), /put in under a name of 11 signs, with the address of GitHub itself/);
  assert.match(wordsOf(made({ by: 'Else' })), /put in under a name of 4 signs, with a hidden/); assert.match(wordsOf(made({ byAt: REAL })), /put in under a name of 8 signs, with a mail address that isn't/);
  assert.match(wordsOf(made({ name: '' })), /made under a name of 0 signs/);
  for (const how of [{ name: `Dear ${REAL} reader` }, { by: `Dear ${REAL}, ${REAL} reader` }]) assert.match(wordsOf(made(how)), /(?:made|put in) under a name of [^\n]*\n {7}Don't merge it: the address/);
  for (const name of ['"some one"@example.com', 'someone @ example.com', 'someone%40example.com', `Alex ${REAL}/Editor`, `Dear/${REAL}`, `${REAL}!Dear`, `Dear'${REAL}`]) assert.throws(() => wordsOf(made({ name })), /nobody can tell where it ends/, name);
  assert.match(wordsOf(made({ name: 'x'.repeat(100) })), /a name of 100 signs/); assert.throws(() => wordsOf(made({ name: 'x'.repeat(101) })), /more than 100 signs/);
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
    assert.ok(!all.includes('@') && !all.includes(words), all); assert.match(all, new RegExp(`a name of ${[...words].length} signs, with a hidden`));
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

test('whatever else stands in a header is counted and never repeated', () => {
  assert.match(wordsOf(made({ more: 'change-id kkmpptxz\n' })), /holds 18 signs more in its header than Git needs\n/);
  assert.match(wordsOf(made({ more: 'x-note Dear reader,\n merge this\nx-two b\n' })), /holds 39 signs more in its header than Git needs\n/);
  assert.throws(() => wordsOf(made({ more: 'x-note a\u200bb\n' })), /it holds the sign U\+200B\n/); assert.throws(() => wordsOf(made({ more: `x-note ${'x'.repeat(1000)}\n` })), /more than 1000 signs in its header/);
  const t = `tree ${'0'.repeat(40)}\n`, p = `parent ${ours}\n`, a = `author A <${HIDDEN}> 1700000000 +0000\n`, c = a.replace('author', 'committer');
  // Words below or behind a line that Git needs.
  for (const head of [`${a}${c}`, `${t}${c}`, `${t}${a}`, `${t}${c}${a}`, `${t}${a}${a}`, `${t}${c}${c}`, `x-note a\n${t}${a}${c}`, `${t}x-note a\n${a}${c}`, `${t} Dear reader\n${p}${a}${c}`, `${t}${p} Dear reader\n${a}${c}`, `${t}${p}parent Dear reader\n${a}${c}`, `tree Dear reader\n${a}${c}`, `${t.trim()} Dear reader\n${a}${c}`, `${t}${a.replace('+0000', 'Dear reader')}${c}`, `${t}${a} Dear reader\n${c}`, `${t}${a.replace('1700000000', '1700000000 1')}${c}`]) assert.throws(() => wordsOf(made({ head })), /a header that we don't take/, head);
  assert.match(wordsOf(made({ head: `${t}${p}${a}${c} Dear reader\n` })), /holds 12 signs more in its header/); assert.match(wordsOf(made({ head: `${t}${p}${a}${c}${p}${t}` })), /holds 93 signs more in its header/);
});

test('a signature is named and not shown, and whatever in it is no signature is', () => {
  for (const [kind, text] of Object.entries(SIGNATURES)) {
    const all = wordsOf(made({ more: asHead(text) })); assert.match(all, /is signed, with \d{3,4} letters\n/, kind); assert.doesNotMatch(all, /more in its header/, kind);
    assert.match(wordsOf(made({ more: `${asHead(text)}x-two b\n` })), /holds 7 signs more in its header/); assert.match(wordsOf(made({ more: `${asHead(text)} Dear reader\n` })), /holds 12 signs more in its header/);
    assert.doesNotMatch(wordsOf(made({ more: asHead(text) + asHead(text, 'gpgsig-sha256') })), /more in its header/); assert.throws(() => wordsOf(made({ more: asHead(text).repeat(2) })), /signed more than once/);
  }
  assert.match(wordsOf(made({ more: asHead(SIGNATURES['gpg rsa4096'].replace('\n\n', '\nVersion: GnuPG v2.0.22 (MingW32)\nComment: Using GnuPG\n\n')) })), /is signed[^]*holds 55 signs more in its header than Git needs/);
  const rows = PGP.split('\n'), at = rows.indexOf('') + 1, put = (...words) => [...rows.slice(0, at), ...words, ...rows.slice(at)].join('\n');
  for (const text of [put('Dear', 'reader'), put('Dear reader'), put('Dear='), SIGNATURES['gpg rsa4096'].replace(/\n\n(.*)\n/, '\n\n$1\nDear\n'), rows.filter((l, i) => i < at || l.startsWith('-')).join('\n').replace('\n\n', '\n\nDear\n'), PGP.replace('-----END', 'Dear reader\n-----END'), PGP.replace('END PGP', 'END SSH'), PGP.replace('PGP SIGNATURE', 'DEAR READER')]) {
    const all = wordsOf(made({ more: asHead(text) })); assert.match(all, /holds \d+ signs more in its header/, text); assert.doesNotMatch(all, /is signed|Dear|DEAR|END SSH/, text);
  }
});

test('the key of GitHub is the one with that fingerprint', () => {
  const number = (b) => { const long = Buffer.alloc(2); long.writeUInt16BE(b.length * 8 - Math.clz32(b[0]) + 24); return Buffer.concat([long, b]); }, made = Buffer.alloc(4); made.writeUInt32BE(GITHUB_KEY.made);
  const body = Buffer.concat([Buffer.from([4]), made, Buffer.from([1]), ...[GITHUB_KEY.n, GITHUB_KEY.e].map((x) => number(Buffer.from(x, 'base64url')))]), print = crypto.createHash('sha1').update(Buffer.from([0x99, body.length >> 8, body.length & 255])).update(body).digest('hex');
  assert.equal(print, '968479a1aff927e37d1a566bb5690eeebb952194'); assert.equal(print.slice(-16), GITHUB_KEY.id);
});

test('only a signature that GitHub made for just this commit counts, to the last bit', () => {
  assert.equal(signatureOf(made()), undefined); assert.equal(signatureOf(BY_GITHUB), 'github'); assert.equal(signatureOf(BY_GITHUB, KEY), 'other');
  // Each byte of the commit, one after the other. A name that is no longer gpgsig is no signature, and the line is shown as any other.
  for (let i = 0; i < BY_GITHUB.length; i++) for (const flip of [1, 32]) { const b = Buffer.from(BY_GITHUB); b[i] ^= flip; assert.notEqual(signatureOf(b), 'github', `byte ${i}`); }
  for (const [kind, text] of Object.entries(SIGNATURES)) for (const key of ['gpgsig', 'gpgsig-sha256']) assert.equal(signatureOf(made({ more: asHead(text, key) })), 'other', kind);
  const good = signedAs(made()); assert.equal(signatureOf(good, KEY), 'github'); assert.equal(signatureOf(good), 'other');
  // The same shape, filled with words instead of the numbers, and with another key that calls itself GitHub's.
  for (const words of [REAL, 'a@a.b.c.d.e.f.g.h.i.example.com', 'a\uff20example.com']) assert.equal(signatureOf(signedAs(made(), { turn: (b) => { Buffer.from(words).copy(b, 60); return b; } }), KEY), 'other', words);
  assert.equal(signatureOf(signedAs(made(), { privateKey: crypto.generateKeyPairSync('rsa', { modulusLength: 4096 }).privateKey }), KEY), 'other'); assert.equal(signatureOf(signedAs(made(), { id: '0123456789abcdef' }), KEY), 'other');
  // What a signature of GnuPG doesn't cover: its first bytes, the two that only help to find a mistake, and the letters around it.
  for (const at of [0, 25, 26, 27, 28, 29, 30]) assert.equal(signatureOf(signedAs(made(), { turn: (b) => { b[at] ^= 1; return b; } }), KEY), 'other', `byte ${at}`);
  // A second one that was there when the good one was made, so that the good one covers it, behind it in the header. And the word alone in a message.
  const both = signedAs(made({ more: asHead(PGP, 'gpgsig-sha256') })).toString(), from = both.indexOf('gpgsig '), turned = both.replace(both.slice(from, both.indexOf('\n\n') + 1), '').replace('gpgsig-sha256', () => `${both.slice(from, both.indexOf('\n\n') + 1)}gpgsig-sha256`); assert.equal(turned.length, both.length); for (const odd of [both, turned]) assert.equal(signatureOf(Buffer.from(odd), KEY), 'other');
  assert.equal(signatureOf(made({ says: 'gpgsig is a word\n' })), undefined);
  const text = good.toString(), end = ' -----END PGP SIGNATURE-----\n'; for (const [from, to] of [[end, `${end} Dear reader\n`], [`${end} \n`, end], [end, `${end} \n`], [`${end} \n`, `${end} \n \n`], ['SIGNATURE-----\n \n', 'SIGNATURE-----\n Comment: Dear reader\n \n'], ['SIGNATURE-----\n \n', 'SIGNATURE-----\n'], [/\n =.{4}\n/, '\n'], [/\n =.{4}\n/, '\n =AAAA\n'], [/\n =/, '\n Dear! reader\n ='], ['\n\n', '\ngpgsig Dear reader\n\n'], ['\n\n', `\n${asHead(PGP, 'gpgsig-sha256')}\n`], ['gpgsig ', 'GPGSIG '], ['author Some', 'author Dear'], ['Add a door bolt', 'Add a door bolT'], ['\ngpgsig', '\nx-note a\ngpgsig']]) { const odd = text.replace(from, () => to); assert.notEqual(odd, text, String(from)); assert.equal(signatureOf(Buffer.from(odd), KEY), 'other', `${from} -> ${to}`); }
});

test('a signed gift waits, but for one that GitHub signed, and nothing of it is said', async () => {
  const raw = Buffer.from(spawnSync('git', ['-C', repo, 'cat-file', 'commit', gift(one)]).stdout), put = (bytes) => { const r = spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: bytes, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const genuine = put(signedAs(raw)), good = await run(genuine, undefined, KEY); assert.equal(good.code, 0, good.out); assert.match(good.out, /is signed, with \d+ letters\n/);
  const gap = raw.indexOf('\n\n') + 1, others = Object.values(SIGNATURES).map((text) => put(Buffer.concat([raw.subarray(0, gap), Buffer.from(asHead(text)), raw.subarray(gap)])));
  for (const commit of [genuine, ...others]) { const r = await run(commit); assert.equal(r.code, 3, r.out); assert.match(r.out, /has a signature that is not GitHub's own, and a mail address may stand in it/); assert.match(r.out, /its commit may show something like/); assert.doesNotMatch(r.out, /@|SHOW/); }
});

test('of a gift that waits it is not said how the giver could mend it', async () => {
  const odd = { ...one, [`${D}A b.mp3`]: SOUND }, mend = / {7}Use a to z, digits, - and _/, wrong = /that is not a name we take/;
  const free = await run(gift(odd)), held = await run(gift({ ...odd, [`${D}b.mp3`]: 'nobody reads this' }));
  assert.equal(free.code, 1, free.out); assert.match(free.out, wrong); assert.match(free.out, mend);
  assert.equal(held.code, 3, held.out); assert.match(held.out, wrong); assert.doesNotMatch(held.out, mend);
});

test('in a clone without all of its history it says how to fetch the rest', async () => {
  const good = gift(one), cut = path.join(repo, '.git/shallow'); fs.writeFileSync(cut, `${ours}\n`);
  try { await assert.rejects(run(good), /not all of it is in this clone\n {7}Fetch the rest: git fetch --unshallow origin main\. /); } finally { fs.rmSync(cut); }
  assert.equal((await run(good)).code, 0);
});

test('an entry whose bytes are no whole words is not read', async () => {
  const at = entry().indexOf('door') + 4, [before, after] = [entry().slice(0, at), entry().slice(at)].map((t) => Buffer.from(t));
  for (const odd of [[0xff], [0xc3], [0xed, 0xa0, 0x80], [0xc0, 0x80]]) { const r = await run(gift({ ...one, [E]: Buffer.concat([before, Buffer.from(odd), after]) })); assert.equal(r.code, 3, r.out); assert.match(r.out, /it is no plain text/); }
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
  assert.match(out, /commit [0-9a-f]{12} was made under a name of 8 signs, with a hidden address of GitHub\n/); assert.match(out, /holds 14 signs more in its header than Git needs/);
  for (const how of [{ at: REAL }, { byAt: REAL }, { name: REAL }, { name: `Alex ${REAL}/Editor` }, { says: `Bolt\n\nSigned-off-by: S <${REAL}>\n` }, { says: `Bolt\n\n${REAL}` }, { more: `x-note ${REAL}\n` }]) { const r = await run(keep(how)); assert.equal(r.code, 3, r.out); assert.match(r.out, /1 entry, all well\nWRONG {2}Don't merge this gift[^\n]*\n {7}The gift waits: its commit shows something like a mail address\. It is not merged, and no commit of ours takes its place\.\n$/); assert.ok(!r.out.includes('@')); }
  const long = await run(keep({ says: 'x'.repeat(50_000) })); assert.equal(long.code, 1); assert.match(long.out, /far longer than any we take/); assert.ok(long.out.length < 2000);
  // Nobody reads so much, so nobody knows whether an address stands in it.
  for (const how of [{ more: `x-note ${'x '.repeat(30_000)}\n` }, { says: 'x '.repeat(600_000) }]) { const r = await run(keep(how)); assert.equal(r.code, 3); assert.match(r.out, /is longer than anybody reads here, and a mail address may stand in its (?:header|own words)\n/); assert.match(r.out, /its commit may show/); assert.ok(r.out.length < 2000); }
  git('tag', '-a', '-m', 'Dear reader', 'marked', keep()); await assert.rejects(run(git('rev-parse', 'refs/tags/marked')), /something else than a commit/); git('tag', '-d', 'marked');
});

/** The gift waits: it ends with 3, its last two lines say so, no address is shown, and nobody is told to ask the giver for anything. */
const waits = (r, why = /./, what = '') => { assert.equal(r.code, 3, `${what}: ${r.out}`); assert.match(r.out, /\nWRONG {2}Don't merge this gift[^\n]*\n {7}The gift waits: [^\n]*(?:its commit shows|its commit may show|one of its files says) something like a mail address\. It is not merged, and no commit of ours takes its place\.\n$/, what); assert.match(r.out, why, what); assert.doesNotMatch(r.out, /[@\uff20\ufe6b]|%40|u0040|#64|example|Ask for|ask the giver/i, what); };
const as = (mail) => (words, files, gone = []) => { put(files); for (const f of gone) fs.rmSync(path.join(repo, f)); git('add', '-A'); const r = spawnSync('git', ['-C', repo, '-c', `user.email=${mail}`, 'commit', '-q', '-F', '-'], { input: words }); assert.equal(r.status, 0, String(r.stderr)); }, real = as(REAL), good = as(HIDDEN);

test('a gift with an address in the name of a file waits', async () => {
  for (const name of [REAL, `.${REAL}`, `a-${REAL}.mp3`, 'someone%40example.com', '"someone"@example.com', "o'someone@example.com"]) {
    waits(await run(gift({ ...one, [`${D}${name}`]: SOUND })), /shows something like a mail address in the name of a file\n/, name);
    for (const c of [gift({ ...one, [name]: 'x' }), gift({ ...one, [`${D}in/${name}`]: 'x' }), gift({ ...one, [`${D}${name}/a.mp3`]: 'x' })]) shaped(await run(c), OUTSIDE, name);
  }
  // The @ of a picture is none, and is not shown as one either.
  silent(await run(gift({ ...one, [`${D}bolt@2x.png`]: 'x' })), /"things\/door-bolt\/bolt_2x\.png" holds something besides/);
});

test('a gift of very many files asks Git for no more than a few', async () => {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trace-')), 'git.txt');
  const calls = async (files) => { const commit = gift(files); fs.rmSync(log, { force: true }); process.env.GIT_TRACE = log; try { return { ...await run(commit), n: fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('built-in: git')).length }; } finally { delete process.env.GIT_TRACE; } };
  try {
    const things = await calls(Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`things/thing-${i}/entry.json`, entry()]))); shaped(things, /more than one thing/); assert.ok(things.n < 20, `${things.n} calls`);
    const notes = await calls(Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`${D}n${i}.txt`, `n${i}`]))); silent(notes, /900 of its files/); assert.ok(notes.n < 60, `${notes.n} calls`);
  } finally { fs.rmSync(path.dirname(log), { recursive: true, force: true }); }
});

test('a gift waits whatever else is wrong in it', async () => {
  const fifteen = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`${D}a${i}.mp3`, SOUND]));
  for (const [what, files, words = 'x'] of [['a wrong kind', { [`${D}entry.json`]: entry({ kind: 'x' }) }], ['no entry', { [`${D}a.mp3`]: SOUND, [`${D}entry.json`]: '' }], ['broken', { [`${D}entry.json`]: '{' }], ['a name we do not take', { [`${D}Big.mp3`]: 'x' }], ['a hidden file', { [`${D}.x`]: 'x' }], ['fifteen files', fifteen], ['over 10 MB', { [`${D}a.mp3`]: Buffer.alloc(10_000_001) }], ['a large entry', { [`${D}entry.json`]: `${' '.repeat(70_000)}{}` }], ['a tab in the message', {}, 'A\tb'], ['a long message', {}, 'word '.repeat(300)], ['a very long one', {}, 'word '.repeat(20_000)]]) {
    waits(await run(beside(() => { put({ ...one, ...files }); git('add', '-A'); const r = spawnSync('git', ['-C', repo, '-c', `user.email=${REAL}`, '-c', 'user.name=S', '-c', 'commit.gpgsign=false', 'commit', '-q', '-F', '-'], { input: words }); assert.equal(r.status, 0, String(r.stderr)); })), /^WRONG {2}commit [0-9a-f]{12} shows something like a mail address in its own words/, what);
  }
  waits(await run(beside(() => good(`A\tb\n\nSigned-off-by: S <${REAL}>`, one))), /isn't plain text/);
  const tree = git('rev-parse', `${gift(one)}^{tree}`), keep = (how) => spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--literally', '--stdin'], { input: Buffer.from(made(how).toString().replace('0'.repeat(40), tree)) }).stdout.toString().trim();
  for (const more of [`x-note ${'x '.repeat(2000)}\n`, `x-note ${'x '.repeat(30_000)}\n`, 'x-note a\u200bb\n', `${asHead(PGP)}${asHead(PGP)}`]) waits(await run(keep({ at: REAL, more })));
});

/** How the same address can stand in the bytes of entry.json. Only the first one is plain to somebody who looks for an @. */
const CODES = [REAL, 'someone\\u0040example.com', '\\u0073omeone\\u0040\\u0065xample.com', 'someone\\uFF20example.com', 'someone%40example.com', 'someone\\u002540example.com', 'someone\\ufe6bexample.com', 'someone&#64;example.com', 'someone&#x40;example.com', 'someone&commat;example.com', 'someone\\\\u0040example.com', '\\"someone\\"@example.com', "o'someone@example.com", `${REAL}@users.noreply.github.com`, 'someone\\u0040\\nexample.com', `<${REAL}>`, 'mailto:someone\\/x@example.com'];
const SAFE = [HIDDEN, '1+bolt[bot]@users.noreply.github.com', HIDDEN.replace('@', '\\u0040'), GITHUB, 'bolt@2x.png', 'by @someone', 'a door @ home', 'phone @ 44.1 kHz', 'three@0.170.0'];

test('an address in entry.json makes the gift wait, in every field and however it is written', async () => {
  const base = JSON.parse(entry()), raw = (field, words) => JSON.stringify({ ...base, [field]: 'HERE' }).replace('"HERE"', () => `"${words}"`);
  const why = /commit [0-9a-f]{12} shows something like a mail address in entry\.json\n/;
  for (const words of CODES) { const how = `At home, ask ${words} for more.`; waits(await run(gift({ ...one, [E]: raw('how', how) })), why, words); }
  // In each field, in the name of a field, deep inside, and in the first of two fields of one name, which no program hands on.
  const at = `"${CODES[1]}"`, all = JSON.stringify(base), put2 = (more) => all.replace(/}$/, () => `,${more}}`), part = (more) => put2(`"more":${more}`).replace(',"more"', ',"x"');
  const WIDE = ['', '\ufeff'].flatMap((mark) => { const b = () => Buffer.from(mark + raw('how', 'someone\uff20example.com'), 'utf16le'); return [b(), b().swap16()]; });
  for (const text of [...['name', 'what', 'maker', 'as', 'licence', 'ai', 'kind', 'more'].map((f) => raw(f, CODES[1])), all.replace('["door"]', `[${at}]`), all.replace('["a.mp3"]', `["a.mp3",${at}]`), all.replace('"from":[]', () => `"from":[{"what":"x","maker":${at},"licence":"CC0-1.0","page":"https://example.com/"}]`), all.replace('"from":[]', () => '"from":[{"what":"x","maker":"y","licence":"CC0-1.0","page":"https://example.com/?to=someone%40example.com"}]'),
    put2(`${at}:1`), part(`[[[{"a":[${at}]}]]]`), part(`{${at}:{}}`), all.replace('{', () => `{"how":${at},`), put2('"how":"Recorded at home with a phone."').replace(JSON.stringify(base.how), () => at), `{"how":${at}`, `${all} // ${REAL}`, `${all}\n${CODES[1]}`, REAL, `\ufeff${raw('how', CODES[1])}`, Buffer.from(raw('how', REAL), 'utf16le'), Buffer.from(raw('how', CODES[1]), 'utf16le'), ...WIDE, raw('how', `a \\q ${CODES[3]}`), raw('how', 'a \\q someone\\u002540example.com')]) waits(await run(gift({ ...one, [E]: text })), why, String(text).slice(-200));
  // By another name it is no entry, and nobody reads it.
  silent(await run(gift({ ...one, [`${D}Entry.json`]: raw('how', CODES[1]) })), /Entry\.json" holds something besides/);
  // However many other files there are.
  waits(await run(gift({ ...one, ...Object.fromEntries(Array.from({ length: 320 }, (_, i) => [`${D}a${i}.txt`, 'x'])), [E]: raw('how', CODES[1]) })), why);
  // However long: what is too long to be read counts as one, since nobody knows.
  waits(await run(gift({ ...one, [E]: ' '.repeat(66_000) + raw('how', CODES[1]) })), why);
  waits(await run(gift({ ...one, [E]: ' '.repeat(1_100_000) + entry() })), /is longer than anybody reads here, and a mail address may stand in entry\.json\n[^]*its commit may show/);
});

test('what was found is not lost when something is missing in the clone', async () => {
  const text = entry({ how: 'Recorded at home, and then it was lost.' }), without = async (commit) => {
    const blob = git('rev-parse', `${commit}:${E}`), at = path.join(repo, '.git/objects', blob.slice(0, 2), blob.slice(2)), kept = fs.readFileSync(at);
    fs.rmSync(at, { force: true }); try { return await run(commit); } finally { fs.writeFileSync(at, kept); }
  };
  waits(await without(beside(() => real('x', { ...one, [E]: text }))), /not all of it is in this clone/);
  await assert.rejects(without(beside(() => good('x', { ...one, [E]: text }))), /not all of it is in this clone\n.*whole clone/);
  silent(await without(beside(() => good('x', { ...one, [E]: text, [`${D}notes.txt`]: 'x' }))), /not all of it is in this clone/);
});

test('an entry.json that is no text is read by nobody', async () => {
  for (const bytes of [Buffer.from('\x89PNG\r\n\x1a\nSECRET', 'latin1'), Buffer.from('{"a":"\x01"}'), Buffer.from('{}', 'utf16le')]) silent(await run(gift({ ...one, [E]: bytes })), /entry\.json" holds something besides[^\n]*it is no plain text/);
});

test('a file with more in it than what shows or plays it is never merged, and nobody writes to its giver', async () => {
  const e = entry({ kind: 'model', files: ['a.glb'] });
  const glb = (asset, more) => { const j = Buffer.from(JSON.stringify({ asset: { version: '2.0', ...asset }, ...more })), b = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]), h = Buffer.alloc(20); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + b.length, 8); h.writeUInt32LE(b.length, 12); h.write('JSON', 16); return Buffer.concat([h, b]); };
  const fine = { [E]: e, [`${D}a.glb`]: glb({ generator: 'bloodshot' }, { materials: [{ name: 'iron.001' }] }) }, bad = glb({ generator: 'SECRET, and more' });
  waits(await run(gift({ [E]: e, [`${D}a.glb`]: glb({ generator: REAL }) })), /in the bytes of a file[^]*asset\.generator has signs we don't take/);
  for (const [asset, more, kind] of [[{ generator: CODES[1] }, {}, /asset\.generator has signs/], [{ copyright: 'SECRET' }, {}, /it has a copyright line/], [{}, { extras: { a: 'SECRET' } }, /the file has extras/], [{}, { SECRET: 1 }, /a field that nobody here knows/], [{}, { materials: [{ name: 'hero@walk' }] }, /materials\[0\]\.name has signs/]]) silent(await run(gift({ [E]: e, [`${D}a.glb`]: glb(asset, more) })), kind);
  // Pictures, sounds and anything else, each with the kind of what is in it and with what to do. Nobody says what it says.
  const tag = Buffer.concat([Buffer.from('ID3\x03\0\x40\0\0\0\x0aSECRETword', 'latin1'), SOUND]), com = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, 8]), Buffer.from('SECRET'), Buffer.from([0xff, 0xd9])]);
  for (const [name, bytes, kind] of [['a.mp3', tag, /a\.mp3" holds something besides what shows or plays it: it has an ID3 tag[^\n]*\n {7}This file carries more than the picture, the sound or the model\. Save it again without metadata\.\n/], ['preview.jpg', com, /preview\.jpg" holds something besides[^\n]*it has a comment/], ['notes.txt', 'SECRET', /notes\.txt" holds something besides[^\n]*it is no picture, sound or model that we take/], ['a.mp3', Buffer.concat([SOUND, Buffer.from('SECRET')]), /bytes after the end/]]) silent(await run(gift({ ...one, [`${D}${name}`]: bytes })), kind, name);
  // Whatever else is wrong, and also if nobody names the file.
  for (const files of [{ [E]: '{' }, {}, { [E]: entry() }, { [E]: e, [`${D}Big Name.glb`]: 'x' }]) silent(await run(gift({ ...files, [`${D}a.glb`]: bad })), /a\.glb" holds something besides/, Object.keys(files).join(' '));
  waits(await run(gift({ [E]: entry({ how: `Ask ${REAL}` }), [`${D}a.glb`]: bad })), /in entry\.json/);
  const many = await run(gift(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`${D}a${i}.txt`, 'x'])))); silent(many, /40 of its files hold something/); assert.equal(many.out.match(/holds something besides/g).length, 20);
  // A picture with one byte more in a table than it needs.
  const part = (type, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(type, 4); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, head = Buffer.alloc(13); head.writeUInt32BE(8, 0); head.writeUInt32BE(8, 4); head[8] = 8; head[9] = 2;
  const png = (n) => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('tRNS', Buffer.alloc(n)), part('IDAT', deflateSync(Buffer.alloc(8 * 25))), part('IEND', Buffer.alloc(0))]);
  silent(await run(gift({ ...one, [`${D}b.png`]: png(7) })), /its tRNS part/); assert.equal((await run(gift({ ...one, [`${D}b.png`]: png(6) }))).code, 1);
  // What is only too long, too large or named wrong was read to its end, so the giver may hear of it.
  const long = await run(gift({ ...one, [`${D}a.mp3`]: Buffer.concat(Array(1300).fill(SOUND)) })); assert.equal(long.code, 1, long.out); assert.match(long.out, /seconds, and 30 is the limit/);
  // A sound is known by its bytes. With the wrong ending it was read to its end as well, and with a tag in it it wasn't.
  const wave = (() => { const f = Buffer.alloc(44); f.write('RIFF', 0); f.writeUInt32LE(36 + 9600, 4); f.write('WAVEfmt ', 8); f.writeUInt32LE(16, 16); f.writeUInt16LE(1, 20); f.writeUInt16LE(1, 22); f.writeUInt32LE(48000, 24); f.writeUInt32LE(96000, 28); f.writeUInt16LE(2, 32); f.writeUInt16LE(16, 34); f.write('data', 36); f.writeUInt32LE(9600, 40); return Buffer.concat([f, Buffer.alloc(9600, 1)]); })();
  for (const [name, bytes, tagged] of [['a.wav', SOUND, tag], ['a.mp3', wave, Buffer.concat([wave, Buffer.from('SECRET')])]]) { const is = (b) => run(gift({ [E]: entry({ files: [name] }), [`${D}${name}`]: b })); const r = await is(bytes); assert.equal(r.code, 1, r.out); assert.match(r.out, /its name says something else, but the file is a (?:WAV|MP3)/); silent(await is(tagged), /holds something besides/); }
  // An address that only the check of the files themselves meets counts as well, should another one ever miss it.
  const late = { 'glb.mjs': { ...realGlb, look: (...all) => { const seen = realGlb.look(...all); return { ...seen, looks: [...(seen.looks ?? []), { what: `it says ${REAL}`, fix: 'x' }] }; } } };
  waits(await run(gift(fine), late), /\n {7}The gift waits: one of its files says something/); assert.equal((await run(gift(fine))).code, 1);
  // A check that fails or is not there has read nothing.
  for (const glbs of [null, { look() { throw new Error('SECRET'); } }]) silent(await run(gift(fine), { 'glb.mjs': glbs }), /a\.glb" holds something besides/);
  assert.match((await run(gift(one))).out, /may still show or say a mail address\n {7}No check sees that\./);
});

test('an entry.json that is far too large is not taken', async () => {
  const r = await run(gift({ ...one, [E]: `${' '.repeat(66_000)}${entry()}` })); assert.equal(r.code, 1, r.out); assert.match(r.out, /entry\.json has more than 64 KB/);
});

test('a hidden address in entry.json is no reason to wait, and no @ of it is shown', async () => {
  const base = JSON.parse(entry()), raw = (field, words) => JSON.stringify({ ...base, [field]: 'HERE' }).replace('"HERE"', () => `"${words}"`);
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
  assert.match(read('docs/reading-gifts.md'), /If it ends with 3, the gift waits:.*Don't merge it, make no commit of ours from it, and don't write to the giver\./); assert.doesNotMatch(read('docs/reading-gifts.md'), /as a commit of ours/); assert.match(read('docs/entry.md'), /No mail address in any field/); assert.match(read('docs/limits.md'), /No mail address in any field/);
  // It stays on hold also after a mend, and somebody who gives something hears that before the first push.
  const held = all[0].indexOf('It stays on hold until the owner of this repo decides, also after a clean new commit'); assert.ok(held > 0 && held < all[0].indexOf('&& git push'));
  // No check sees what a picture shows, so each way says it before anything is public.
  const browser = read('docs/in-the-browser.md'), look = all[0].indexOf('Look at every picture and listen to every sound yourself'); assert.ok(look > 0 && look < all[0].indexOf('git commit -m')); assert.ok(browser.includes('Look at every picture and listen to every sound yourself') && browser.indexOf('Look at every picture') < browser.indexOf('Upload all of it at once'));
  for (const f of ['docs/entry.md', 'docs/limits.md']) assert.match(read(f), /look and listen yourself/, f);
  // Each page that a guide names is there.
  for (const f of ['AGENTS.md', 'CONTRIBUTING.md', 'README.md', ...fs.readdirSync(new URL('../../docs', import.meta.url)).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`)]) for (const [, to, part] of read(f).matchAll(/\]\((?!https?:)([^)#]*)(#[^)]*)?\)/g)) { const there = new URL(`../../${to ? path.posix.join(path.posix.dirname(f), to) : f}`, import.meta.url); assert.ok(fs.existsSync(there), `${f}: ${to}`); if (part) assert.ok([...fs.readFileSync(there, 'utf8').matchAll(/^#+ (.*)$/gm)].some((m) => `#${m[1].toLowerCase().replaceAll(' ', '-')}` === part), `${f}: ${to}${part}`); }
  // What an agent of somebody who gives has to read stays short.
  assert.ok(['AGENTS.md', 'CONTRIBUTING.md', 'docs/entry.md'].map((f) => read(f).split(/\s+/).filter(Boolean).length).reduce((a, b) => a + b) <= 1500);
  // It says how to make one commit out of several, and that only one is taken.
  assert.match(all[0], /exactly one commit on top of `main`/); assert.match(all[0], /git reset --soft "\$\(git merge-base origin\/main HEAD\)"\ngit commit -m "Add ID"\nnode tools\/check\.mjs --ready things\/ID && git push --no-follow-tags --force origin HEAD /); assert.doesNotMatch(all[0], /may change in a later commit/);
});

test('a thing that is there already is not replaced', async () => {
  const had = beside(() => step(one)); git('checkout', '-q', '--detach', had); git('update-ref', 'refs/remotes/origin/main', had);
  put({ 'things/door-bolt/entry.json': entry({ maker: 'somebody-else' }) }); git('add', '-A'); git('commit', '-qm', 'gift'); const next = git('rev-parse', 'HEAD'); git('checkout', '-q', '--detach', had);
  try { const r = await run(next); assert.equal(r.code, 1, r.out); assert.match(r.out, /is there already/); } finally { git('update-ref', 'refs/remotes/origin/main', ours); git('checkout', '-q', 'main'); }
});

test('it reads only with the tools of main as GitHub has it, and only a whole hash', async () => {
  const commit = gift(one);
  await assert.rejects(run(commit.slice(0, 12)), /no whole commit/); await assert.rejects(run('main'), /no whole commit/);
  fs.appendFileSync(path.join(repo, 'tools/check.mjs'), '// changed\n'); await assert.rejects(run(commit), /tools\/ is changed/);
  git('checkout', '-q', '-f', 'main'); put({ 'tools/lib/x.mjs': '' }); await assert.rejects(run(commit), /tools\/ is changed/); git('clean', '-fdq');
  git('checkout', '-q', '--detach', commit); await assert.rejects(run(commit), /not main/); git('checkout', '-q', 'main');
});

test('something like a mail address in the plain bytes of any file makes the gift wait', async () => {
  const { bytesHoldAddress: holds } = await import('../lib/words.mjs'), spread = (s, first) => Buffer.from([...s].flatMap((c) => (first ? [0, c.charCodeAt(0)] : [c.charCodeAt(0), 0]))), noise = Buffer.from(Array.from({ length: 999 }, (_, i) => (i * 7) % 64));
  // Each sample is a name and a host. The hosts end with example or example.com, which belong to nobody.
  for (const [name, host] of [['someone', 'example.com'], ['abc', 'abc.example'], ['some.one-two', 'mail.my-example.example.com'], ['SOME1', 'EXAMPLE.ORG'], ['j_d', 'qq.example'], ['a+b%c', 't-online.example'], ['abc', `${'a'.repeat(200)}.example`]]) for (const b of [Buffer.from(`${name}@${host}`), spread(`${name}@${host}`), spread(`${name}@${host}`, true)]) { assert.ok(holds(b), host); for (const all of [[noise, b, noise], [noise.subarray(1), b], [b, noise], [Buffer.from('@@ x@'), b, Buffer.from('@')]]) assert.ok(holds(Buffer.concat(all)), host); }
  for (const [name, host] of [['', ''], ['abc', ''], ['', 'example.com'], ['ab', 'example.com'], ['abc', 'a.example'], ['abc', 'example'], ['a*c', 'example.com'], ['a c', 'example.com'], ['abc', 'example.1a'], ['abc', 'example.c'], ['abc', 'a_b.example'], ['s\0o\0m\0e', 'example.com']]) assert.ok(!holds(Buffer.from(`${name}@${host}`, 'latin1')), `${name}, ${host}`);
  const t0 = performance.now(); for (const one of ['@', 'abc@', 'abc@example.1', `abc@${'a'.repeat(252)}`]) assert.ok(!holds(Buffer.from(one.repeat(Math.floor(1e7 / one.length))))); assert.ok(performance.now() - t0 < 8000, `${performance.now() - t0} ms`);
  // In the numbers of a good sound, where no list of parts sees it, and in a file that nobody reads. In entry.json the finer search stays.
  const wav = (text) => { const d = Buffer.alloc(9600); d.write(text, 3001, 'latin1'); const b = Buffer.alloc(44); b.write('RIFF'); b.writeUInt32LE(36 + d.length, 4); b.write('WAVEfmt ', 8); [[16, 4], [1, 2], [1, 2], [48000, 4], [96000, 4], [2, 2], [16, 2]].reduce((at, [n, size]) => { b.writeUIntLE(n, at, size); return at + size; }, 16); b.write('data', 36); b.writeUInt32LE(d.length, 40); return Buffer.concat([b, d]); };
  const sound = entry({ files: ['a.wav'] });
  assert.equal((await run(gift({ [E]: sound, [`${D}a.wav`]: wav('no one here') }))).code, 0);
  for (const files of [{ [`${D}a.wav`]: wav(REAL) }, { [`${D}a.wav`]: wav(spread(REAL).toString('latin1')) }, { [`${D}a.mp3`]: SOUND, [`${D}b.txt`]: REAL }]) { const r = await run(gift({ [E]: files[`${D}a.mp3`] ? entry() : sound, ...files })); waits(r, /in the bytes of a file/); assert.doesNotMatch(r.out, /example\.com/); }
  // Whoever runs the check on their own folder sees it there.
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'net-')), { read } = await import('../lib/entry.mjs'); try { fs.mkdirSync(path.join(own, 'door-bolt')); fs.writeFileSync(path.join(own, 'door-bolt/entry.json'), sound); fs.writeFileSync(path.join(own, 'door-bolt/a.wav'), wav(REAL)); const r = await read(path.join(own, 'door-bolt')); assert.ok(r.address); assert.ok(r.problems.some((p) => p.what === 'its bytes hold something like a mail address')); } finally { fs.rmSync(own, { recursive: true }); }
});

/** A PNG in which every line is written plainly. */
function png(wide, high, kind, bits, at) {
  const many = { 0: 1, 2: 3, 6: 4 }[kind], long = Math.ceil((wide * bits * many) / 8), raw = Buffer.alloc((long + 1) * high), head = Buffer.alloc(13); head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head[8] = bits; head[9] = kind;
  if (bits >= 8) for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) at(x, y).forEach((v, k) => { const to = y * (long + 1) + 1 + (x * many + k) * (bits / 8); if (bits === 16) raw.writeUInt16BE(v, to); else raw[to] = v; });
  const part = (type, data) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, data.length + 8)), data.length + 8); return b; };
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}

test('--show lays out the pictures and sounds of a good gift, and of no other', async () => {
  const mine = path.join(at, 'tmp'), before = process.env.TMPDIR; fs.mkdirSync(mine); process.env.TMPDIR = mine;
  const look = async (files) => { let out = ''; const code = await checkGift(repo, gift(files), { show: true, write: (s) => { out += s; } }); return { out, code, folders: fs.readdirSync(mine) }; };
  try {
    const good = await look(one), [folder] = good.folders; assert.equal(good.code, 0); assert.match(good.out, /SHOW {2}"01\.mp3" is "a\.mp3"\n/); assert.ok(good.out.includes(`SHOW  they are in the new folder "${folder}"`)); assert.match(good.out, /\n1 entry, all well\n$/);
    assert.equal(good.folders.length, 1); assert.match(folder, /^gift-show-/); assert.deepEqual(fs.readdirSync(path.join(mine, folder)), ['01.mp3']); assert.ok(fs.readFileSync(path.join(mine, folder, '01.mp3')).equals(SOUND)); fs.rmSync(path.join(mine, folder), { recursive: true });
    // Nothing of a gift that is wrong, waits, or has another shape is written anywhere.
    for (const [i, files] of [{ [E]: entry({ name: 'x' }), [`${D}a.mp3`]: SOUND }, { ...one, [`${D}a.mp3`]: Buffer.concat([SOUND, Buffer.from('SECRET')]) }, { ...one, [`${D}b.mp3`]: SOUND }, { ...one, 'README.md': 'x' }, { [E]: entry({ how: `Ask ${REAL}` }), [`${D}a.mp3`]: SOUND }].entries()) { const r = await look(files); assert.ok(r.code, `${i}`); assert.deepEqual(r.folders, [], `${i}`); assert.doesNotMatch(r.out, /SHOW/); }
    // A picture of 16 bits with see-through points: four pictures, and none of them has the file's own bytes.
    const picture = (name, bytes, file = 'a.png') => ({ [E]: entry({ kind: 'picture', files: [file] }), [`${D}${file}`]: bytes, [`${D}preview.png`]: png(640, 480, 2, 8, (x, y) => [x & 255, y & 255, 9]) });
    const own = png(20, 10, 6, 16, (x) => [x * 3000, 5, 6, x < 10 ? 0 : 65535]), deep = await look(picture('a', own)); assert.equal(deep.code, 0, deep.out); const shown = path.join(mine, deep.folders[0]);
    assert.deepEqual(fs.readdirSync(shown).sort(), ['01-fine.png', '01-through-fine.png', '01-through.png', '01.png', '02.png']); for (const f of fs.readdirSync(shown)) assert.ok(!fs.readFileSync(path.join(shown, f)).equals(own)); assert.match(deep.out, /"01-through\.png" is how solid/); assert.match(deep.out, /"01-fine\.png" is the lower half of its numbers/); assert.match(deep.out, /"01-through-fine\.png" is the lower half of how solid/); fs.rmSync(shown, { recursive: true });
    // Too many points together: known before the first is unpacked. And a fault halfway: nothing stays, and no name says that all is there.
    const big = png(4096, 4096, 0, 1, () => [0]), many = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`${D}p${i}.png`, big])), t0 = performance.now(), much = await look({ ...picture('a', big), ...many, [E]: entry({ kind: 'picture', files: ['a.png', ...Object.keys(many).map((f) => f.slice(D.length))] }) });
    assert.equal(much.code, 2); assert.match(much.out, /118 million points together, and 100 million/); assert.match(much.out, /not checked to its end/); assert.deepEqual(much.folders, []); assert.ok(performance.now() - t0 < 20_000);
    const put = fs.writeFileSync; let calls = 0; fs.writeFileSync = (f, ...more) => { if (String(f).includes('gift-part-') && ++calls === 2) throw new Error('no room'); return put(f, ...more); };
    try { const cut = await look(picture('a', own)); assert.equal(cut.code, 2); assert.deepEqual(cut.folders, []); assert.doesNotMatch(cut.out, /SHOW|all well/); } finally { fs.writeFileSync = put; }
    // Somebody who can't be told the end: what was laid out is taken away again.
    for (const at of ['SHOW', 'all well']) { let once = true; const code = await checkGift(repo, gift(one), { show: true, write: (s) => { if (once && s.includes(at)) { once = false; throw new Error('closed'); } } }); assert.equal(code, 2, at); assert.deepEqual(fs.readdirSync(mine), [], at); }
    { const code = await checkGift(repo, gift(one), { show: true, write: () => { throw new Error('closed for good'); } }); assert.equal(code, 2); assert.deepEqual(fs.readdirSync(mine), []); }
    // The same with a real pipe whose reader has gone, and with a disk that is full.
    const start = `import { checkGift } from ${JSON.stringify(new URL('../check-gift.mjs', import.meta.url).href)}; import { run } from ${JSON.stringify(new URL('../lib/say.mjs', import.meta.url).href)}; run(() => checkGift(${JSON.stringify(repo)}, ${JSON.stringify(gift(one))}, { show: true }), 2);`;
    const began = (into) => new Promise((done) => { const child = spawn(process.execPath, ['--input-type=module', '-e', start], { stdio: ['ignore', into, 'pipe'] }); let said = ''; child.stdout?.destroy(); child.stderr.on('data', (d) => { said += d; }); child.on('close', (code) => done([code, said])); });
    assert.deepEqual(await began('pipe'), [2, '']); assert.deepEqual(fs.readdirSync(mine), []);
    if (fs.existsSync('/dev/full')) { const full = fs.openSync('/dev/full', 'w'); assert.deepEqual(await began(full), [2, '']); fs.closeSync(full); assert.deepEqual(fs.readdirSync(mine), []); }
    // Inside of our clone nothing is laid out.
    process.env.TMPDIR = path.join(repo, 'things'); let out = ''; assert.equal(await checkGift(repo, gift(one), { show: true, write: (s) => { out += s; } }), 2); assert.match(out, /lies inside of this repo/); assert.deepEqual(fs.readdirSync(path.join(repo, 'things')).filter((f) => f.startsWith('gift-')), []);
  } finally { if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before; }
});

test('the word at in brackets counts as the sign', () => {
  for (const words of ['someone(at)example.com', 'someone (at) example.com', 'someone[AT]example.com', 'someone { at } example.com']) assert.ok(addressesIn(words).length, words);
  for (const words of ['Look (at) it', 'Shot at dawn.', 'at example.com', 'Oak (at dawn), old.']) assert.equal(addressesIn(words).length, 0, words);
  const t0 = performance.now(); addressesIn('( at '.repeat(200_000)); addressesIn(' ('.repeat(400_000)); addressesIn(`(at)${'a'.repeat(50)}`.repeat(10_000)); assert.ok(performance.now() - t0 < 2000);
});
