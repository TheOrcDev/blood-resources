// A repo with a main and gifts beside it, for the tests of check-gift.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { checkGift } from '../check-gift.mjs';
import { GITHUB_KEY, inFront, inHeader, signedWords } from '../lib/github-signature.mjs';

export const at = fs.mkdtempSync(path.join(os.tmpdir(), 'gift-test-')), repo = path.join(at, 'repo');
after(() => fs.rmSync(at, { recursive: true, force: true }));
export const git = (...a) => { const r = spawnSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=1+test@users.noreply.github.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
export const put = (files) => { for (const [f, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), b); } };
spawnSync('git', ['init', '-q', '-b', 'main', repo]);
// A computer where Git knows no name runs these tests too.
for (const [key, value] of [['user.name', 'test'], ['user.email', '1+test@users.noreply.github.com']]) git('config', key, value);
put({ 'tools/check.mjs': '// ours\n', 'things/README.md': 'Things\n' });
git('add', '-A'); git('commit', '-qm', 'main');
export const ours = git('rev-parse', 'HEAD');
git('update-ref', 'refs/remotes/origin/main', ours);

export const entry = (more = {}) => JSON.stringify({ name: 'Door bolt', kind: 'sound', what: 'A door bolt that slides shut, for old doors.', maker: 'someone', licence: 'CC0-1.0', ai: 'none', how: 'Recorded at home with a phone.', tags: ['door'], files: ['a.mp3'], from: [], ...more });
export const FRAME = Buffer.alloc(96); FRAME.set([0xff, 0xfb, 0x14, 0xc0]);
export const SOUND = Buffer.concat(Array(20).fill(FRAME));
/** A commit beside main with those files, while the folder itself stays on main. */
export function gift(files, more = () => {}) {
  git('checkout', '-q', '--detach', ours); put(files); more(); git('add', '-A'); git('commit', '-qm', 'gift');
  const commit = git('rev-parse', 'HEAD'); git('checkout', '-q', '-f', 'main'); git('clean', '-fdq'); return commit;
}
export const one = { 'things/door-bolt/entry.json': entry(), 'things/door-bolt/a.mp3': SOUND };
/** What the check prints and its code. 2 is thrown: it was not checked to its end, and the last line says so. */
export const run = async (commit, modules, key) => { let out = ''; const code = await checkGift(repo, commit, { modules, key, write: (s) => { out += s; } }); if (code === 2) { assert.match(out, /\nWRONG {2}Don't merge this gift\n {7}It was not checked to its end, see above\.\n$/); throw new Error(out); } if (code) assert.match(out, /(?:^|\n)WRONG {2}Don't merge this gift[^\n]*\n {7}[^\n]*\n$/); else assert.match(out, /\n1 entry, all well\n$/); if (!modules) assert.doesNotMatch(out, /\(not shown\)|no sentence for/); return { out, code }; };

/** Work on a commit of its own that is no branch, and back to main. */
export function beside(work) { git('checkout', '-q', '--detach', ours); work(); const commit = git('rev-parse', 'HEAD'); git('checkout', '-q', '-f', 'main'); git('clean', '-fdq'); return commit; }
export const step = (files, gone = []) => { put(files); for (const f of gone) fs.rmSync(path.join(repo, f)); git('add', '-A'); git('commit', '-qm', 'step'); };

/** A commit's raw bytes with those people, those lines behind them and that message. */
export const HIDDEN = '123+someone@users.noreply.github.com', GITHUB = 'noreply@github.com', REAL = 'someone@example.com';
export const made = ({ name = 'Some One', at = HIDDEN, by = name, byAt = at, more = '', says = 'Add a door bolt\n', head } = {}) => Buffer.from(`${head ?? `tree ${'0'.repeat(40)}\nparent ${ours}\nauthor ${name} <${at}> 1700000000 +0000\ncommitter ${by} <${byAt}> 1700000000 +0000\n${more}`}\n${says}`);
/** Real signatures, made with keys that were thrown away at once. */
export const SIGNATURES = JSON.parse(fs.readFileSync(new URL('signatures.json', import.meta.url), 'utf8'));
export const asHead = (text, key = 'gpgsig') => `${key} ${text.trimEnd().split('\n').map((l, i) => (i ? ' ' : '') + l).join('\n')}\n`;
export const PGP = SIGNATURES['gpg ed25519'];

/** A key as GitHub has one, made for this run, and a commit's raw bytes signed with it in the same way. `turn` may change the signature before it goes into the header. */
const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 4096 }), { n, e } = pair.publicKey.export({ format: 'jwk' });
export const KEY = { ...GITHUB_KEY, n, e };
export function signedAs(raw, { privateKey = pair.privateKey, id = KEY.id, turn = (bytes) => bytes } = {}) {
  const time = Buffer.from([107, 56, 14, 70]), front = inFront({ id }, time, Buffer.alloc(2)), words = signedWords(raw, front), two = crypto.createHash('sha256').update(words).digest().subarray(0, 2);
  const bytes = turn(Buffer.concat([inFront({ id }, time, two), crypto.sign('sha256', words, privateKey)])), gap = raw.indexOf('\n\n') + 1;
  return Buffer.concat([raw.subarray(0, gap), Buffer.from(inHeader(bytes)), raw.subarray(gap)]);
}
/** A commit that GitHub made when it merged, as everybody can fetch it. */
export const BY_GITHUB = Buffer.from(JSON.parse(fs.readFileSync(new URL('github-commit.json', import.meta.url), 'utf8')).raw);
