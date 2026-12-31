import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clean, exitCode, listThings, read } from './lib/entry.mjs';
import { show } from './lib/words.mjs';

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

function parseArgs(argv) {
  let json = false;
  let doClean = false;
  const paths = [];
  for (const a of argv) {
    if (a === '--json') json = true;
    else if (a === '--clean') doClean = true;
    else if (a.startsWith('-')) {
      return { error: `unknown flag ${show(a)}` };
    } else paths.push(a);
  }
  return { json, doClean, paths };
}

function printProblem(write, tag, where, what, fix) {
  write(`${tag}  ${show(where)}: ${show(what)}\n`);
  if (fix) write(`       ${show(fix)}\n`);
}

function printClean(write, reports) {
  for (const r of reports) {
    if (r.unchecked) continue;
    const bits = [];
    if (r.removed && r.removed.length) bits.push('took out ' + r.removed.map(show).join(', '));
    if (r.left && r.left.length) bits.push('left ' + r.left.map(show).join(', '));
    if (r.what && !bits.length) bits.push(r.what);
    if (!bits.length) bits.push('nothing to take out');
    write(`CLEAN  ${show(r.where)}: ${show(bits.join('; '))}\n`);
  }
}

function printResult(write, result) {
  for (const p of result.problems) {
    printProblem(write, 'WRONG', p.where, p.what, p.fix);
  }
  for (const look of result.looks) {
    printProblem(write, 'LOOK', look.where, look.what, look.fix);
  }
  for (const u of result.unchecked) {
    write(`NOT CHECKED ${show(u.name)}: ${show(u.what)}\n`);
  }
}

export function formatResult(result) {
  let out = '';
  printResult((s) => {
    out += s;
  }, result);
  return out;
}

function jsonFor(result) {
  return {
    entry: result.entry,
    files: result.files,
    problems: result.problems,
  };
}

function noun(n, one, many) {
  return n === 1 ? one : many;
}

function summary(nEntries, nWrong, nUnchecked) {
  const head = `${nEntries} ${noun(nEntries, 'entry', 'entries')}`;
  if (nWrong === 0 && nUnchecked === 0) return `${head}, all well`;
  const parts = [head];
  if (nWrong) parts.push(`${nWrong} ${noun(nWrong, 'thing', 'things')} wrong`);
  if (nUnchecked) parts.push(`${nUnchecked} ${noun(nUnchecked, 'thing', 'things')} not checked`);
  return parts.join(', ');
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const write = io.write || ((s) => process.stdout.write(s));
  const cwd = io.cwd || process.cwd();
  const parsed = parseArgs(argv);
  if (parsed.error) {
    write(parsed.error + '\n');
    return 2;
  }

  let folders = parsed.paths;
  if (folders.length === 0) {
    folders = listThings(join(cwd, 'things')).map((p) => join('things', basename(p)));
  }

  const results = [];
  let nWrong = 0;
  let nUnchecked = 0;
  let code = 0;

  for (const folder of folders) {
    if (parsed.doClean) {
      const reports = await clean(folder, { cwd });
      if (!parsed.json) printClean(write, reports);
      if (reports.some((r) => r.unchecked)) code = 2;
    }
    const result = await read(folder, { cwd });
    results.push(result);
    nWrong += result.problems.length;
    nUnchecked += result.unchecked.length;
    const one = exitCode(result);
    if (one === 2 || (one === 1 && code !== 2)) code = one;
    if (!parsed.json) printResult(write, result);
  }

  if (parsed.json) {
    const body = results.length === 1 ? jsonFor(results[0]) : results.map(jsonFor);
    write(JSON.stringify(body, null, 2) + '\n');
  } else {
    write(summary(results.length, nWrong, nUnchecked) + '\n');
  }

  return code;
}

if (isMain()) {
  process.exitCode = await main();
}
