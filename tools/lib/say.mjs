// The one way out. All that the tools print goes through `print`, and `print` knows only what `say` made: a sentence of ours by its number,
// with numbers and cleaned ways to files in it. So no word of a stranger, of a library or of an error can stand in the output.
import { realpathSync, writeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SENTENCES, TERMS } from './sentences.mjs';
import { nameHoldsAddress } from './words.mjs';

const made = new Set(), ways = new Set();
const NUMBER = /^(?:-?\d+(?:\.\d+)?(?: (?:bytes|KB|MB))?|[0-9a-f]{12}|[0-9a-f]{40}|[0-9A-F]{2}|U\+[0-9A-F]{4,6})$/;
const ATTRIBUTE = /^(?:TEXCOORD|COLOR|JOINTS|WEIGHTS)_\d{1,2}$/;

/** Whether `value` may stand in a sentence: a number, a sentence, a cleaned way to a file, or words that we know, such as `nodes[3].mesh`. */
function fits(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'string') return false;
  if (value === '' || made.has(value) || ways.has(value) || TERMS.has(value) || value.length <= 60 && NUMBER.test(value)) return true;
  return value.length <= 400 && value.split(/[.[\]]+/).every((part) => part === '' || TERMS.has(part) || ATTRIBUTE.test(part) || /^\d{1,7}$/.test(part));
}

/** Our sentence with that number, and the values in its gaps. Any other value is left out, and the sentence says so. */
export function say(number, ...values) {
  const parts = (Object.hasOwn(SENTENCES, number) ? SENTENCES[number] : SENTENCES[0]).split('{}');
  const text = parts.map((part, i) => part + (i === parts.length - 1 ? '' : fits(values[i]) ? values[i] : '(not shown)')).join('');
  made.add(text);
  return text;
}

/**
 * The way to a file, made of its names: letters, digits, point, dash and underscore, an underscore for any other sign, and at most 120 signs
 * of each name. So nobody says more with it than a name can. One with something like a mail address in it isn't shown at all.
 */
export function showPath(...names) {
  const way = names.map(String).map((name) => {
    if (ways.has(name)) return name;
    if (nameHoldsAddress(name)) return SENTENCES[10];
    const clean = name.slice(0, 400).replace(/[^\w./-]+/g, '_');
    return clean.length > 120 || name.length > 400 ? `${clean.slice(0, 120)}...` : clean;
  }).join('/');
  ways.add(way);
  return way;
}

/** A mistake that ends the work, in sentences of ours: what is wrong, and what to do about it. */
export class Stop extends Error {
  constructor(what, fix) {
    super(fix ? say(2, what, fix) : told(what));
    this.what = what;
    this.fix = fix;
  }
}

/** A sentence as it is if we made it. Anything else, also what an error says, becomes one that we have for it. */
export function told(it) {
  if (it instanceof Stop) return told(it.message);
  if (it instanceof Error) return say(0);
  return made.has(it) ? it : say(1);
}

/** Writes all of `text` before it goes on, so that a pipe nobody reads or a full disk is known at once. Node's own way reports that later, to nobody. */
const writer = (into) => (text) => {
  const bytes = Buffer.from(text);
  for (let at = 0; at < bytes.length;) {
    try { at += writeSync(into, bytes, at); } catch (e) {
      // The reader is slower than we are: wait a moment.
      if (e.code !== 'EAGAIN') throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
};
const toReader = writer(1);
export const toErrors = writer(2);

/** Prints one sentence of ours, and nothing else. */
export function print(sentence, write = toReader) {
  write(`${told(sentence)}\n`);
}

/** Whether the file at `url` is the command that was started, also by a way through a link. Node knows a file only by its real place. */
export function started(url) {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url)); } catch { return false; }
}

/** Runs a command. What it gives is the exit code; if it throws, one sentence says so and the code is `broken`. */
export function run(command, broken) {
  return Promise.resolve().then(() => command()).then((code) => { if (Number.isInteger(code)) process.exitCode = code; }, (error) => { process.exitCode = broken; try { print(error, toErrors); } catch { /* Nobody can read it. The code says it. */ } });
}
