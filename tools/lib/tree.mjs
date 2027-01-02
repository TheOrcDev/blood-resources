// Whether a commit holds just the files that somebody read. Both checks ask it: that of a gift, and that of givers at their own computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git as gitOf } from '../index.mjs';

/** Git without the network: where something is missing it stops, and fetches nothing. */
const git = (repo, args) => gitOf(repo, args, { GIT_NO_LAZY_FETCH: '1' });

/**
 * Whether the commit is main's own one with these files put in, as Git itself writes it, to the last bit. So nothing else is in it that a list
 * of changes doesn't name: a folder with nothing in it, a name twice, or an odd mode. All that is written lands in a place of its own.
 */
export function isWhole(repo, parent, commit, id, files) {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'tree-')), objects = path.join(place, 'objects');
  try {
    fs.mkdirSync(objects);
    const ask = (...a) => gitOf(repo, a, { GIT_NO_LAZY_FETCH: '1', GIT_INDEX_FILE: path.join(place, 'index'), GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: ours }).toString('utf8').trim();
    const ours = git(repo, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']).toString('utf8').trim();
    ask('read-tree', parent);
    try { ask('update-index', '--add', ...[...files].flatMap(([name, blob]) => ['--cacheinfo', `100644,${blob},things/${id}/${name}`])); } catch { return false; }
    return ask('write-tree', '--missing-ok') === git(repo, ['rev-parse', `${commit}^{tree}`]).toString('utf8').trim();
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
}
