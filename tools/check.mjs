import { lstatSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clean, exitCode, listThings, read, strays } from './lib/entry.mjs';
import { show, showPath, showShort, showWords } from './lib/words.mjs';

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
      return { error: 'unknown flag. There are --clean and --json' };
    } else paths.push(a);
  }
  return { json, doClean, paths };
}

function printProblem(write, tag, where, what, fix) {
  write(`${tag}  "${showShort(where)}": ${showShort(what)}\n`);
  if (fix) write(`       ${showShort(fix)}\n`);
}

function firstOf(list) {
  const some = list.slice(0, 20).map((x) => showWords(typeof x === 'string' ? x : `${x.what} (${x.why})`));
  return some.join(', ') + (list.length > some.length ? ` and ${list.length - some.length} more` : '');
}

function printClean(write, reports) {
  for (const r of reports) {
    if (r.unchecked) continue;
    const bits = [];
    if (r.removed && r.removed.length) bits.push('took out ' + firstOf(r.removed));
    if (r.left && r.left.length) bits.push('left ' + firstOf(r.left));
    if (r.what && !bits.length) bits.push(r.what);
    if (!bits.length) bits.push('nothing to take out');
    write(`CLEAN  "${showShort(r.where)}": ${bits.join('; ')}\n`);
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
    write(`NOT CHECKED "${showPath(u.name)}": ${show(u.what)}\n`);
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
    // An entry that is refused is nobody's to use, and may be as long and as deep as somebody liked.
    entry: result.problems.length ? null : result.entry,
    files: result.problems.length ? [] : result.files,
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
  const things = join(cwd, 'things');
  const st = lstatSync(things, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) {
    write('things/ is a link. Nothing was checked. Put the real folder there.\n');
    return 2;
  }
  const results = [];
  if (folders.length === 0) {
    folders = listThings(things).map((p) => join('things', basename(p)));
    if (folders.length === 0) {
      write('There is no entry in things/. Nothing was checked. Run this where things/ is, or name a folder.\n');
      return 2;
    }
    // What lies beside the entries is read by people and agents too, so it is no "all well" to pass over it.
    const beside = strays(things);
    if (beside.length) {
      const problems = beside.slice(0, 50).map((name) => ({ where: `things/${showPath(name)}`, what: 'it is no folder of an entry', fix: 'Take it out. Right in things/ only README.md stands beside the folders.' }));
      results.push({ entry: null, files: [], problems, looks: [], unchecked: [] });
    }
  }

  let nWrong = 0;
  let nUnchecked = 0;
  let code = 0;
  for (const beside of results) {
    nWrong += beside.problems.length;
    code = 1;
    if (!parsed.json) printResult(write, beside);
  }

  for (const folder of folders) {
    const failed = [];
    if (parsed.doClean) {
      const reports = await clean(folder, { cwd, modules: io.modules });
      failed.push(...reports.filter((r) => r.failed));
      if (!parsed.json) printClean(write, reports);
      if (reports.some((r) => r.unchecked)) code = 2;
    }
    const result = await read(folder, { cwd, modules: io.modules });
    for (const r of failed) result.problems.push({ where: r.where, what: r.failed, fix: 'Look whether the file may be changed, and run it again.' });
    results.push(result);
    // The gift check has to know it: such a gift waits.
    if (result.address) io.address?.();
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
    write(summary(folders.length, nWrong, nUnchecked) + '\n');
  }

  return code;
}

if (isMain()) {
  try {
    process.exitCode = await main();
  } catch (err) {
    // What the system says may hold the path of a file, so only its code is named.
    console.error(`STOPPED  something went wrong${/^E[A-Z]{2,20}$/.test(err?.code) ? ` (${err.code})` : ''}. Nothing was decided.`);
    process.exitCode = 2;
  }
}
