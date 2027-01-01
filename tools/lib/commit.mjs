// What a commit says about itself before its message: who made it, and whatever else somebody wrote there. All of it comes into our history with a gift.
import { readings } from './json.mjs';
import { addressesIn, GITHUB, hiddenLogin, notPlain, signs } from './words.mjs';

const MOST_NAME = 100;
/** More than any header needs, a long signature with its certificates too. */
export const MOST_HEADER = 32 * 1024;
const PERSON = /^(?:author|committer) (?:([^\n]*) )?<([^<>\n]*)> \d{1,12} [+-]\d{4}$/;
const BEGIN = /^gpgsig(?:-sha256)? -----BEGIN (PGP SIGNATURE|SSH SIGNATURE|SIGNED MESSAGE)-----$/;

/** One person of a commit. `mail` is for comparing only and never goes into a message. `login` is the account of GitHub's hidden address. */
function person(line, odd) {
  const m = PERSON.exec(line);
  if (!m) odd('a line about its maker is not as Git writes it');
  const name = m[1] ?? '';
  if (notPlain(name)) odd('the name of its maker is no plain text');
  if (signs(name) > MOST_NAME) odd(`the name of its maker has more than ${MOST_NAME} signs`);
  const found = addressesIn(name);
  if (found.some((a) => !a.whole)) odd('the name of its maker holds something like a mail address, and nobody can tell where it ends', true);
  return { name, mail: m[2], github: m[2] === GITHUB, login: hiddenLogin(m[2]), addresses: found };
}

/** The signature that begins at `lines[at]`: where it ends, how many letters it has, and the lines in it that are words. Null if it is not built like one. */
function signatureAt(lines, at) {
  const kind = BEGIN.exec(lines[at])?.[1];
  if (!kind) return null;
  const words = [];
  let i = at + 1;
  // Words may stand before an empty line: "Version: ..", "Comment: ..".
  while (/^ [A-Za-z]{1,20}: /.test(lines[i] ?? '')) words.push(lines[i++]);
  if (lines[i] === ' ') i++;
  else if (words.length) return null;
  const rows = [];
  while (/^ [A-Za-z0-9+/]{1,76}={0,2}$/.test(lines[i] ?? '')) rows.push(lines[i++].slice(1));
  if (/^ =[A-Za-z0-9+/]{4}$/.test(lines[i] ?? '')) i++;
  if (lines[i] !== ` -----END ${kind}-----`) return null;
  i++;
  while (lines[i] === ' ') i++;
  // Rows are as long as each other but for the last, and there are more than a few letters.
  const long = rows[0]?.length ?? 0;
  if (rows.length < 2 || long < 60 || rows.slice(1, -1).some((r) => r.length !== long) || rows.at(-1).length > long || rows.slice(0, -1).some((r) => r.includes('='))) return null;
  return { end: i, letters: rows.join('').length, words };
}

/** Reads the header in the raw bytes of a commit. `odd(why, address)` has to throw; `address` is true if it is for a mail address. `more` are the lines that Git itself doesn't need, each as it stands there. */
export function headOf(raw, odd) {
  const gap = raw.subarray(0, MOST_HEADER + 2).indexOf('\n\n');
  if (gap < 0) odd('it is longer than any that Git or GitHub makes, or has no end');
  let all = '';
  try { all = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw.subarray(0, gap)); } catch { odd('its bytes are no UTF-8'); }
  const lines = all.split('\n');
  let i = 0;
  // Each of these is one whole line. One that goes on in the next line, which begins with a space, ends up among the others and is shown.
  if (!/^tree [0-9a-f]{40}$/.test(lines[i++])) odd('it does not begin as Git begins it');
  while (/^parent [0-9a-f]{40}$/.test(lines[i] ?? '')) i++;
  const author = person(lines[i++] ?? '', odd);
  if (!lines[i - 1].startsWith('author ')) odd('it does not say who made it where Git says it');
  const committer = person(lines[i++] ?? '', odd);
  if (!lines[i - 1].startsWith('committer ')) odd('it does not say who put it in where Git says it');
  const more = [];
  const signed = {};
  while (i < lines.length) {
    const s = signatureAt(lines, i);
    if (!s) { more.push(lines[i++]); continue; }
    const key = lines[i].split(' ')[0];
    if (signed[key]) odd('it is signed more than once');
    signed[key] = s.letters;
    more.push(...s.words);
    i = s.end;
  }
  return { author, committer, other: committer.name !== author.name || committer.mail !== author.mail, more: more.join('\n'), signed: Object.values(signed).reduce((a, b) => a + b, 0) };
}

/** Whether the header in the raw bytes of a commit is short enough to be read. Else nothing takes it apart. */
export const headerFits = (raw) => raw.length <= MOST_HEADER || raw.subarray(0, MOST_HEADER + 2).includes('\n\n');

/**
 * Whether anything in the raw bytes of a commit is something like a mail address that isn't GitHub's hidden one. It takes every commit whose
 * header fits, also one that is refused for something else. Its makers have to show a hidden address, so any other one counts, whatever it is.
 */
export function addressInCommit(raw) {
  const gap = raw.subarray(0, MOST_HEADER + 2).indexOf('\n\n');
  const end = gap < 0 ? Math.min(raw.length, MOST_HEADER) : gap;
  const holds = (words) => addressesIn(words).length > 0;
  const rest = [];
  for (const line of raw.subarray(0, end).toString('utf8').replaceAll('\0', '').split('\n')) {
    if (!/^(?:author|committer)(?: |$)/.test(line)) { rest.push(line); continue; }
    // The address is what stands in the last <..>, as in PERSON. All around it are words.
    const m = /^([^]*)<([^<>]*)>([^]*)$/.exec(line);
    if (!m || (m[2] !== GITHUB && !hiddenLogin(m[2]))) return true;
    rest.push(m[1], m[3]);
  }
  // Joined, since a line of the header may go on in the next one.
  return holds(rest.join('\n')) || readings(raw.subarray(end)).some(holds);
}
