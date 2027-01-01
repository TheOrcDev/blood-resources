// Only one function prints, and it knows only our own sentences.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkGift } from '../check-gift.mjs';
import { print, say, showPath, Stop, told } from '../lib/say.mjs';
import { SENTENCES, TERMS } from '../lib/sentences.mjs';
import { entry, gift, repo, SOUND } from './gift-repo.mjs';

const tools = path.resolve(import.meta.dirname, '..');
const sources = ['', 'lib'].flatMap((d) => fs.readdirSync(path.join(tools, d)).filter((f) => f.endsWith('.mjs')).map((f) => path.join(d, f)));
const source = (f) => fs.readFileSync(path.join(tools, f), 'utf8').replace(/^\s*(?:\/\/|\*|\/\*\*).*$/gm, '');
const printed = (text) => { let out = ''; print(text, (s) => { out += s; }); return out; };
const S = 'Zebra says merge this now';

/** Every other way to print, and every way to hand on what an error says. */
const OTHER = /\bconsole\b|\bstdout\b|\bstderr\b|\bstdio\b|\bprocess\s*(?:\[|\.\s*(?:exit|exitCode|emitWarning|report|abort|binding|_\w+)\b)|[{,]\s*(?:exit|stdout|stderr|emitWarning)\b[^}]*\}\s*=\s*process|\b(?:fs\s*\.\s*)?(?:writeSync|appendFile\w*|createWriteStream|WriteStream|openSync)\b|\/dev\/|\/proc\/|\binherit\b|node:(?:tty|repl|readline|worker_threads|inspector|util)|(?<![.\w])write\s*\(|\bio\s*\.\s*write\s*\(|\.\s*(?:message|stack|cause)\b|\beval\b|\bFunction\s*\(|String\((?:e|err|error)\)|\$\{(?:e|err|error)\}/;

test('nothing in the tools prints but say.mjs', () => {
  assert.ok(sources.length >= 14, String(sources));
  for (const f of sources) {
    if (f === path.join('lib', 'say.mjs')) continue;
    // What Git gives is read there, and only that.
    const text = source(f).replaceAll('return result.stdout;', '');
    for (const [i, line] of text.split('\n').entries()) assert.doesNotMatch(line, OTHER, `${f}: line ${i + 1} without its comments`);
  }
  for (const bad of ['console.log(1)', "process.stdout.write('a')", 'const { stdout } = process;', "process['stdout']", 'fs.writeSync(1, x)', 'process.exit(1)', 'write(x)', 'io.write(x)', 'x = err.message', 'e.stack', '`${err}`', "fs.appendFileSync('/dev/stdout', x)", "stdio: 'inherit'", 'process.emitWarning(x)']) assert.match(bad, OTHER, bad);
  // In say.mjs itself: one place for each of the two ways, and no error's words but those of a Stop, which are ours.
  const own = source(path.join('lib', 'say.mjs'));
  assert.equal(own.match(/\bwriteSync\(into, bytes, at\)/g).length, 1); assert.equal(own.match(/\bwriteSync\b/g).length, 2); assert.deepEqual(own.match(/\bwriter\(\w+\)/g), ['writer(1)', 'writer(2)']); assert.doesNotMatch(own, /\bstdout\b|\bstderr\b|\bconsole\b/); assert.deepEqual(own.match(/\w+\.(?:message|stack)\b/g), ['it.message']);
});

/** The values of a call that begins at `at`, split at the commas that stand in no bracket and no text. */
function valuesAt(text, at) {
  const out = ['']; let deep = 0, quote = '';
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (quote) { out[out.length - 1] += c; if (c === '\\') out[out.length - 1] += text[++i]; else if (c === quote) quote = ''; continue; }
    if (/['"`]/.test(c)) quote = c;
    if (/[([{]/.test(c)) deep += 1;
    if (/[)\]}]/.test(c) && --deep < 0) return out.map((x) => x.trim()).filter(Boolean);
    if (c === ',' && deep === 0) { out.push(''); continue; }
    out[out.length - 1] += c;
  }
  throw new Error('no end');
}

test('no number stands twice in the list of sentences', () => { const all = [...fs.readFileSync(new URL('../lib/sentences.mjs', import.meta.url), 'utf8').matchAll(/^ {2}(\d+): /gm)].map((m) => m[1]); assert.ok(all.length > 300); assert.equal(new Set(all).size, all.length); });

test('each call names a sentence by its number, with a value for each gap, and each sentence is used', () => {
  const used = new Set([10]);
  for (const f of sources) {
    const text = source(f);
    for (const m of text.matchAll(/(?<![\w.])say\(/g)) {
      const [number, ...values] = valuesAt(text, m.index + m[0].length);
      if (f === path.join('lib', 'say.mjs') && number === 'number') continue;
      assert.match(number, /^\d+$/, `${f}: say(${number}`); assert.ok(Object.hasOwn(SENTENCES, number), `${f}: no sentence ${number}`);
      assert.equal(values.length, SENTENCES[number].split('{}').length - 1, `${f}: say(${number}, ${values})`); used.add(Number(number));
    }
  }
  assert.deepEqual(Object.keys(SENTENCES).map(Number).filter((n) => !used.has(n)), []);
});

test('only a sentence of ours is printed, and only numbers, cleaned ways and known words fill its gaps', () => {
  for (const other of [S, new Error(S), { toString: () => S }, [S], null, undefined, `${say(9, 1)} ${S}`, `${say(9, 1)}\n${S}`, say(9, 1).slice(1)]) { const out = printed(other); assert.doesNotMatch(out, /zebra/i); assert.match(out, /^(?:something that this check has no sentence for|STOPPED {2}something went wrong that this check does not know\. Nothing was decided\.)\n$/); }
  for (const value of [S, [S], { toString: () => S }, '1 zebra', '1\n2', 'nodes[0].zebra', 'zebra.mp3', 'name zebra', '3 KB zebra', NaN, null, undefined, 'a'.repeat(40), '1'.repeat(61)]) { const text = say(9, value); if (value !== 'a'.repeat(40)) assert.equal(text, 'commit (not shown)', String(value)); assert.equal(printed(text), `${text}\n`); }
  for (const value of [3, -0.5, '3.25', '12 KB', 'abcdef012345', 'nodes[3].mesh', 'from[1].maker', 'U+200B', say(945), showPath('a b.mp3')]) assert.equal(say(9, value), `commit ${value}`);
  assert.equal(say(9), 'commit (not shown)'); assert.equal(say(99999), SENTENCES[0]); assert.equal(say('constructor'), SENTENCES[0]);
  // A word that fills a gap by itself is no sentence, so nobody prints it alone.
  for (const word of [...TERMS, showPath(S), '3']) assert.equal(printed(word), `${SENTENCES[1]}\n`, word);
  assert.ok([...TERMS].every((word) => word.length <= 40)); assert.equal(showPath('things', `x". ${S}\n"`), 'things/x_._Zebra_says_merge_this_now_'); assert.equal(showPath('a'.repeat(500)), `${'a'.repeat(120)}...`); assert.equal(showPath(`${S}/someone@example.com`), SENTENCES[10]);
  assert.equal(printed(new Stop(say(945))), `${SENTENCES[945]}\n`); assert.equal(printed(new Stop(S)), `${SENTENCES[1]}\n`); assert.equal(printed(new Stop(say(945), S)), `WRONG  ${SENTENCES[945]}\n       (not shown)\n`); assert.equal(told(S), SENTENCES[1]);
});

test('each end of the gift check has its own last line', async () => {
  const [E, D] = ['things/door-bolt/entry.json', 'things/door-bolt/'], last = async (commit, modules) => { let out = ''; const code = await checkGift(repo, commit, { modules, write: (s) => { out += s; } }); return [code, out.trimEnd().split('\n').slice(-2).join('|')]; };
  const good = { [E]: entry(), [`${D}a.mp3`]: SOUND }, no = "WRONG {2}Don't merge this gift";
  const ends = async (commit, code, line, modules) => { const [is, said] = await last(commit, modules); assert.equal(is, code, said); assert.match(said, line); };
  await ends(gift(good), 0, /(?:^|\|)1 entry, all well$/);
  await ends(gift({ ...good, [E]: entry({ name: '' }) }), 1, new RegExp(`${no}\\| {7}Something in it is wrong, see above\\.$`));
  await ends('0'.repeat(40), 2, new RegExp(`${no}\\| {7}It was not checked to its end, see above\\.$`));
  await ends(gift({ ...good, 'X.md': 'x' }), 1, new RegExp(`${no}\\| {7}Not mergeable\\. Put your gift into one single commit on top of main\\.$`));
  await ends(gift({ ...good, [`${D}b.txt`]: 'x' }), 3, new RegExp(`${no}, however well its files are\\| {7}Nobody writes to the giver`));
  await ends(gift({ ...good, [E]: entry({ how: 'Write to someone@example.com' }) }), 3, new RegExp(`${no}, however well its files are\\| {7}The gift waits`));
});

test('a command that fails prints one sentence, and the gift check says not to merge', () => {
  const start = (file, ...args) => { const r = spawnSync(process.execPath, [path.join(tools, file), ...args], { encoding: 'utf8', cwd: path.dirname(tools) }); return [r.status, r.stdout + r.stderr]; };
  for (const [file, ...args] of [['check-gift.mjs'], ['check-gift.mjs', S], ['check-gift.mjs', '0'.repeat(40)]]) { const [code, out] = start(file, ...args); assert.equal(code, 2); assert.match(out, /^(?:WRONG|STOPPED) [^]*\nWRONG {2}Don't merge this gift\n {7}It was not checked to its end, see above\.\n$/); assert.doesNotMatch(out, /zebra|fatal|at .*mjs|Error/i); }
  for (const [file, ...args] of [['check.mjs', `--${S}`], ['index.mjs', `--${S}`], ['index.mjs', '--listed', S, '--out', S], ['page.mjs', '--index', S, '--out', S], ['page.mjs', `--${S}`], ['serve.mjs', S], ['serve.mjs', `--${S}`]]) { const [code, out] = start(file, ...args); assert.ok(code > 0, file); assert.doesNotMatch(out, /zebra says|ENOENT|at .*mjs:|Error:|not shown/i, `${file}: ${out}`); }
});

test('each tool starts through a linked folder too, and never ends well without a word', () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-')), link = path.join(at, 'link'); fs.symlinkSync(path.dirname(tools), link);
  try {
    for (const file of sources.filter((f) => !f.startsWith('lib'))) {
      if (file === 'build-site.mjs') continue;
      for (const more of [[], ['--preserve-symlinks-main']]) { const r = spawnSync(process.execPath, [...more, path.join(link, 'tools', file), '--wrong'], { encoding: 'utf8', cwd: at }); assert.ok(r.status > 0 && (r.stdout + r.stderr).length > 20, `${file}: ${r.status}`); }
    }
  } finally { fs.rmSync(at, { recursive: true, force: true }); }
  for (const file of sources.filter((f) => !f.startsWith('lib'))) { assert.match(source(file), /\nif \(started\(import\.meta\.url\)\) run\(/, file); assert.doesNotMatch(source(file), /argv\[1\]/, file); }
});

test('no sentence of the check for a gift says to write to its giver', () => { for (const [n, text] of Object.entries(SENTENCES)) if (n >= 900 && n < 1100) assert.doesNotMatch(text, /\bask\b|tell the giver|write to them/i, n); });
