import { lstatSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { clean, exitCode, listThings, read, strays } from './lib/entry.mjs';
import { ownCommits } from './lib/own.mjs';
import { print, run, say, showPath, started, told } from './lib/say.mjs';

function parseArgs(argv) {
  const paths = argv.filter((a) => a !== '--clean' && a !== '--ready');
  return { bad: paths.some((a) => a.startsWith('-')), doClean: argv.includes('--clean'), ready: argv.includes('--ready'), paths };
}

const comma = (all) => all.reduce((a, b) => say(4, a, b));

function firstOf(list) {
  const some = comma(list.slice(0, 20).map((x) => (typeof x === 'string' ? told(x) : say(860, told(x.what), told(x.why)))));
  return list.length > 20 ? say(861, some, list.length - 20) : some;
}

function printClean(write, reports) {
  for (const r of reports) {
    if (r.unchecked) continue;
    const bits = [];
    if (r.removed && r.removed.length) bits.push(say(857, firstOf(r.removed)));
    if (r.left && r.left.length) bits.push(say(858, firstOf(r.left)));
    if (r.what && !bits.length) bits.push(told(r.what));
    if (!bits.length) bits.push(say(859));
    print(say(856, showPath(r.where), bits.reduce((a, b) => say(3, a, b))), write);
  }
}

function printResult(write, result) {
  for (const p of result.problems) print(p.fix ? say(852, showPath(p.where), told(p.what), told(p.fix)) : say(851, showPath(p.where), told(p.what)), write);
  for (const l of result.looks) print(l.fix ? say(854, showPath(l.where), told(l.what), told(l.fix)) : say(853, showPath(l.where), told(l.what)), write);
  for (const u of result.unchecked) print(say(855, showPath(u.name), told(u.what)), write);
}

export function formatResult(result) {
  let out = '';
  printResult((s) => {
    out += s;
  }, result);
  return out;
}

function summary(nEntries, nWrong, nUnchecked) {
  const head = nEntries === 1 ? say(867, nEntries) : say(868, nEntries);
  if (nWrong === 0 && nUnchecked === 0) return say(869, head);
  const parts = [head];
  if (nWrong) parts.push(nWrong === 1 ? say(870, nWrong) : say(871, nWrong));
  if (nUnchecked) parts.push(nUnchecked === 1 ? say(872, nUnchecked) : say(873, nUnchecked));
  return comma(parts);
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const write = io.write;
  const cwd = io.cwd || process.cwd();
  const parsed = parseArgs(argv);
  if (parsed.bad) {
    print(say(850), write);
    return 2;
  }
  if (parsed.ready && (parsed.paths.length !== 1 || !io.own)) {
    print(say(899), write);
    return 2;
  }

  let folders = parsed.paths;
  const things = join(cwd, 'things');
  const st = lstatSync(things, { throwIfNoEntry: false });
  if (st?.isSymbolicLink()) {
    print(say(862), write);
    return 2;
  }
  const results = [];
  if (folders.length === 0) {
    folders = listThings(things).map((p) => join('things', basename(p)));
    if (folders.length === 0) {
      print(say(863), write);
      return 2;
    }
    // What lies beside the entries is read by people and agents too, so it is no "all well" to pass over it.
    const beside = strays(things);
    if (beside.length) {
      const problems = beside.slice(0, 50).map((name) => ({ where: showPath('things', name), what: say(864), fix: say(865) }));
      results.push({ entry: null, files: [], problems, looks: [], unchecked: [] });
    }
  }

  let nWrong = 0;
  let nUnchecked = 0;
  let code = 0;
  for (const beside of results) {
    nWrong += beside.problems.length;
    code = 1;
    printResult(write, beside);
  }

  for (const folder of folders) {
    const failed = [];
    if (parsed.doClean) {
      const reports = await clean(folder, { cwd, modules: io.modules });
      failed.push(...reports.filter((r) => r.failed));
      printClean(write, reports);
      if (reports.some((r) => r.unchecked)) code = 2;
    }
    const result = await read(folder, { cwd, modules: io.modules });
    for (const r of failed) result.problems.push({ where: r.where, what: r.failed, fix: say(866) });
    results.push(result);
    // The gift check has to know it: such a gift waits.
    if (result.address) io.address?.();
    nWrong += result.problems.length;
    nUnchecked += result.unchecked.length;
    const one = exitCode(result);
    if (one === 2 || (one === 1 && code !== 2)) code = one;
    printResult(write, result);
  }

  // Only for a giver at their own computer. The check of a gift runs in an empty place and reads the commit itself.
  if (io.own && parsed.paths.length === 1) {
    const { wrong, looks } = ownCommits(resolve(cwd, parsed.paths[0]), code === 0, parsed.ready);
    for (const sentence of [...wrong, ...looks]) print(sentence, write);
    nWrong += wrong.length;
    if (wrong.length && code === 0) code = 1;
  }

  print(summary(folders.length, nWrong, nUnchecked), write);

  return code;
}

if (started(import.meta.url)) run(() => main(process.argv.slice(2), { own: true }), 2);
