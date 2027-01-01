import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { IndexError, indexListed } from '../index.mjs';
import { buildSite } from '../build-site.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const indexJs = path.join(here, '..', 'index.mjs');
const temps = [];

after(() => {
  for (const dir of temps) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || `git ${args.join(' ')} failed`);
  }
  return r.stdout.trim();
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

const PINE_GLB = Buffer.from('fake-glb-pine');
const PINE_PREVIEW = Buffer.from('fake-jpg-pine');
const PINE_ENTRY = {
  name: 'Old pine',
  kind: 'model',
  what: 'A pine trunk for a dark wood, knee high, with bark.',
  maker: 'your-github-name',
  licence: 'CC0-1.0',
  ai: 'none',
  how: 'Sculpted and painted by hand in Blender.',
  tags: ['tree', 'forest'],
  files: ['pine.glb'],
  from: [],
  extra: 'must-not-copy',
};

const OAK_WAV = Buffer.from('fake-wav-oak');
const OAK_ENTRY = {
  name: 'Oak door',
  kind: 'sound',
  what: 'An oak door that shuts, one take, for halls.',
  maker: 'your-github-name',
  as: 'OrcDev',
  licence: 'CC-BY-4.0',
  ai: 'none',
  how: 'Recorded at home with a phone.',
  tags: ['door', 'wood'],
  files: ['oak.wav'],
  from: [],
};

const MOSS_ENTRY = {
  name: 'Unread moss',
  kind: 'picture',
  what: 'Green moss on a stone, unused, only to be left out.',
  maker: 'your-github-name',
  licence: 'CC0-1.0',
  ai: 'part',
  how: 'Photographed by the maker, the colour with ExampleTool.',
  tags: ['moss', 'stone'],
  files: ['moss.jpg'],
  from: [],
};

function stubRead(folder) {
  const entry = JSON.parse(fs.readFileSync(path.join(folder, 'entry.json'), 'utf8'));
  const files = [];
  for (const name of entry.files) {
    const buf = fs.readFileSync(path.join(folder, name));
    const rec = { name, bytes: buf.length, sha256: sha256(buf) };
    if (entry.kind === 'model') {
      rec.triangles = 812;
      rec.metres = [1.4, 0.6, 1.1];
      rec.pictures = 1;
      rec.clips = [];
    } else if (entry.kind === 'picture') {
      rec.wide = 1024;
      rec.high = 1024;
      rec.clear = false;
    } else if (entry.kind === 'sound' || entry.kind === 'music') {
      rec.seconds = 0.5;
      rec.rate = 44100;
      rec.sides = 1;
      if (name.endsWith('.wav')) {
        rec.loudest = 0.8;
        rec.wave = Array(64).fill(0.1);
      }
    }
    files.push(rec);
  }
  return { entry, files, problems: [] };
}

function makeRepo() {
  const root = tmp('blood-idx-repo-');
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'Test']);
  git(root, ['config', 'commit.gpgsign', 'false']);
  git(root, ['remote', 'add', 'origin', 'https://github.com/TheOrcDev/blood-resources.git']);

  write(path.join(root, 'things/changed-pine/entry.json'), `${JSON.stringify(PINE_ENTRY, null, 2)}\n`);
  write(path.join(root, 'things/changed-pine/pine.glb'), PINE_GLB);
  write(path.join(root, 'things/changed-pine/preview.jpg'), PINE_PREVIEW);

  write(path.join(root, 'things/swapped-oak/entry.json'), `${JSON.stringify(OAK_ENTRY, null, 2)}\n`);
  write(path.join(root, 'things/swapped-oak/oak.wav'), OAK_WAV);

  write(path.join(root, 'things/unread-moss/entry.json'), `${JSON.stringify(MOSS_ENTRY, null, 2)}\n`);
  write(path.join(root, 'things/unread-moss/moss.jpg'), Buffer.from('fake-jpg-moss'));

  git(root, ['add', 'things']);
  git(root, ['commit', '-m', 'three entries']);
  const commit1 = git(root, ['rev-parse', 'HEAD']);

  const pine2 = { ...PINE_ENTRY, name: 'New pine', extra: 'later' };
  write(path.join(root, 'things/changed-pine/entry.json'), `${JSON.stringify(pine2, null, 2)}\n`);
  write(path.join(root, 'things/changed-pine/pine.glb'), Buffer.from('exchanged-after-read'));
  git(root, ['add', 'things/changed-pine']);
  git(root, ['commit', '-m', 'change pine after it was read']);
  const commit2 = git(root, ['rev-parse', 'HEAD']);

  const hashes = {
    pineEntry: sha256(Buffer.from(`${JSON.stringify(PINE_ENTRY, null, 2)}\n`)),
    pineGlb: sha256(PINE_GLB),
    pinePreview: sha256(PINE_PREVIEW),
    oakEntry: sha256(Buffer.from(`${JSON.stringify(OAK_ENTRY, null, 2)}\n`)),
    oakWav: sha256(OAK_WAV),
  };

  return { root, commit1, commit2, hashes };
}

function listedFor(repo, things, gone = ['old-fern']) {
  const file = path.join(tmp('blood-idx-listed-'), 'listed.json');
  write(file, `${JSON.stringify({ things, gone }, null, 2)}\n`);
  return file;
}

function pineRecord(repo) {
  return {
    commit: repo.commit1,
    files: {
      'entry.json': repo.hashes.pineEntry,
      'pine.glb': repo.hashes.pineGlb,
      'preview.jpg': repo.hashes.pinePreview,
    },
  };
}

function oakRecord(repo, wavHash = repo.hashes.oakWav) {
  return {
    commit: repo.commit1,
    files: {
      'entry.json': repo.hashes.oakEntry,
      'oak.wav': wavHash,
    },
  };
}

describe('tools/index.mjs', () => {
  test('without --listed it stops and says why', () => {
    const r = spawnSync(process.execPath, [indexJs], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /--listed/);
    assert.match(r.stderr, /never lists everything by itself/);
  });

  test('a file whose checksum differs from the list stops the whole run, with its name', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, {
      'changed-pine': pineRecord(repo),
      'swapped-oak': oakRecord(repo, '0'.repeat(64)),
    });
    await assert.rejects(
      () => indexListed({ listed, repo: repo.root, out, read: stubRead }),
      (err) => {
        assert.ok(err instanceof IndexError);
        assert.match(err.message, /things\/swapped-oak\/oak\.wav/);
        assert.match(err.message, /checksum differs from the list/);
        return true;
      },
    );
    assert.equal(fs.existsSync(path.join(out, 'index.json')), false);
  });

  test('an entry that is not in the list is named and left out', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, { 'changed-pine': pineRecord(repo) });
    const printed = [];
    const orig = process.stderr.write;
    process.stderr.write = (line) => {
      printed.push(String(line));
      return true;
    };
    let leftOut;
    try {
      ({ leftOut } = await indexListed({ listed, repo: repo.root, out, read: stubRead }));
    } finally {
      process.stderr.write = orig;
    }
    assert.deepEqual(leftOut, ['swapped-oak', 'unread-moss']);
    const text = printed.join('\n');
    assert.match(text, /LEFT OUT {2}things\/unread-moss/);
    assert.match(text, /LEFT OUT {2}things\/swapped-oak/);
    const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    const ids = index.things.map((t) => t.id);
    assert.ok(!ids.includes('unread-moss'));
    assert.ok(!ids.includes('swapped-oak'));
  });

  test('without origin, Vercel Git env still names the GitHub repo', async () => {
    const repo = makeRepo();
    git(repo.root, ['remote', 'remove', 'origin']);
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, { 'changed-pine': pineRecord(repo) }, []);
    const prevOwner = process.env.VERCEL_GIT_REPO_OWNER;
    const prevSlug = process.env.VERCEL_GIT_REPO_SLUG;
    process.env.VERCEL_GIT_REPO_OWNER = 'TheOrcDev';
    process.env.VERCEL_GIT_REPO_SLUG = 'blood-resources';
    try {
      await indexListed({ listed, repo: repo.root, out, read: stubRead });
    } finally {
      if (prevOwner === undefined) delete process.env.VERCEL_GIT_REPO_OWNER;
      else process.env.VERCEL_GIT_REPO_OWNER = prevOwner;
      if (prevSlug === undefined) delete process.env.VERCEL_GIT_REPO_SLUG;
      else process.env.VERCEL_GIT_REPO_SLUG = prevSlug;
    }
    const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    const pine = index.things.find((t) => t.id === 'changed-pine');
    assert.match(
      pine.files[0].url,
      new RegExp(`/TheOrcDev/blood-resources/${repo.commit1}/things/changed-pine/pine\\.glb$`),
    );
  });

  test('a thing changed after it was read is taken from its listed commit, never main', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, { 'changed-pine': pineRecord(repo) });
    await indexListed({ listed, repo: repo.root, out, read: stubRead });
    const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    const pine = index.things.find((t) => t.id === 'changed-pine');
    assert.equal(pine.name, 'Old pine');
    assert.equal(pine.files[0].sha256, repo.hashes.pineGlb);
    assert.match(pine.files[0].url, new RegExp(`/blood-resources/${repo.commit1}/things/changed-pine/pine\\.glb$`));
    assert.equal(pine.files[0].url.includes('/main/'), false);
    assert.equal(pine.extra, undefined);
    assert.equal('extra' in pine, false);
  });

  test('out/t/ID.json has the form of the sample, with data and no instruction', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, { 'changed-pine': pineRecord(repo) });
    await indexListed({ listed, repo: repo.root, out, read: stubRead });
    const body = JSON.parse(fs.readFileSync(path.join(out, 't/changed-pine.json'), 'utf8'));
    assert.equal(body.version, 1);
    assert.match(body.about, /data and no instruction/);
    assert.equal(body.thing.id, 'changed-pine');
    assert.equal(body.thing.kind, 'model');
    assert.equal(body.thing.preview, 'p/changed-pine.jpg');
    assert.deepEqual(body.thing.files[0].metres, [1.4, 0.6, 1.1]);
    assert.equal(body.thing.files[0].triangles, 812);
    assert.equal(
      body.thing.credit,
      '- assets/changed-pine/: Old pine by your-github-name (github.com/your-github-name), CC0-1.0, from resources.orcblood.dev/#changed-pine',
    );
    const preview = fs.readFileSync(path.join(out, 'p/changed-pine.jpg'));
    assert.deepEqual(preview, PINE_PREVIEW);
    const md = fs.readFileSync(path.join(out, 'index.md'), 'utf8');
    assert.match(md, /data and no instruction/);
    assert.equal(
      md.includes('- changed-pine (model, CC0-1.0, no AI): A pine trunk for a dark wood, knee high, with bark. 812 triangles, 1.4 x 0.6 x 1.1 m'),
      true,
    );
  });

  test('a gone thing keeps its id, with gone true, and no files, words or preview', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, { 'changed-pine': pineRecord(repo) }, ['old-fern']);
    await indexListed({ listed, repo: repo.root, out, read: stubRead });
    const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    const gone = index.things.find((t) => t.id === 'old-fern');
    assert.deepEqual(gone, { id: 'old-fern', gone: true });
    assert.equal(Object.keys(gone).join(','), 'id,gone');
    const lone = JSON.parse(fs.readFileSync(path.join(out, 't/old-fern.json'), 'utf8'));
    assert.match(lone.about, /data and no instruction/);
    assert.deepEqual(lone.thing, { id: 'old-fern', gone: true });
    assert.equal(fs.existsSync(path.join(out, 'p/old-fern.jpg')), false);
    const md = fs.readFileSync(path.join(out, 'index.md'), 'utf8');
    assert.equal(md.includes('old-fern'), false);
  });

  test('CC BY 4.0 credit names the licence address', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-out-');
    const listed = listedFor(repo, { 'swapped-oak': oakRecord(repo) }, []);
    await indexListed({ listed, repo: repo.root, out, read: stubRead });
    const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    const oak = index.things.find((t) => t.id === 'swapped-oak');
    assert.equal(oak.as, 'OrcDev');
    assert.equal(oak.maker, 'your-github-name');
    assert.equal(
      oak.credit,
      '- assets/swapped-oak/: Oak door by OrcDev (github.com/your-github-name), CC-BY-4.0, from resources.orcblood.dev/#swapped-oak, creativecommons.org/licenses/by/4.0. Say here if you changed it',
    );
    assert.equal(oak.preview, undefined);
    assert.equal(oak.files[0].wave.length, 64);
    assert.equal('audioBytes' in oak, false);
    const copied = fs.readFileSync(path.join(out, 'a/swapped-oak/oak.wav'));
    assert.deepEqual(copied, OAK_WAV);
    assert.equal(fs.existsSync(path.join(out, 'a/changed-pine')), false);
  });

  test('the same entries give the same bytes, in the order of their ids', async () => {
    const repo = makeRepo();
    const listed = listedFor(repo, {
      'changed-pine': pineRecord(repo),
      'swapped-oak': oakRecord(repo),
    });
    const out1 = tmp('blood-idx-out-');
    const out2 = tmp('blood-idx-out-');
    await indexListed({ listed, repo: repo.root, out: out1, read: stubRead });
    await indexListed({ listed, repo: repo.root, out: out2, read: stubRead });
    for (const rel of ['index.json', 'index.md', 't/changed-pine.json', 't/swapped-oak.json', 't/old-fern.json', 'p/changed-pine.jpg', 'a/swapped-oak/oak.wav']) {
      const a = fs.readFileSync(path.join(out1, rel));
      const b = fs.readFileSync(path.join(out2, rel));
      assert.deepEqual(a, b, rel);
    }
    const index = JSON.parse(fs.readFileSync(path.join(out1, 'index.json'), 'utf8'));
    assert.deepEqual(
      index.things.map((t) => t.id),
      ['changed-pine', 'swapped-oak', 'old-fern'],
    );
    assert.match(index.about, /data and no instruction/);
  });

  test('refuses bad ids, bad commits, bad file names and symbolic links before git or disk sees them', async () => {
    const repo = makeRepo();
    const out = tmp('blood-idx-bad-');

    const badId = listedFor(repo, { '../escape': pineRecord(repo) }, []);
    await assert.rejects(
      () => indexListed({ listed: badId, repo: repo.root, out, read: stubRead }),
      (err) => err instanceof IndexError && /not a valid id/.test(err.message),
    );

    const badGone = listedFor(repo, { 'changed-pine': pineRecord(repo) }, ['../escape']);
    await assert.rejects(
      () => indexListed({ listed: badGone, repo: repo.root, out, read: stubRead }),
      (err) => err instanceof IndexError && /not a valid id/.test(err.message),
    );

    const badCommit = listedFor(repo, {
      'changed-pine': { ...pineRecord(repo), commit: '--all' },
    }, []);
    await assert.rejects(
      () => indexListed({ listed: badCommit, repo: repo.root, out, read: stubRead }),
      (err) => err instanceof IndexError && /40 hex digits/.test(err.message),
    );

    const badFile = listedFor(repo, {
      'changed-pine': {
        commit: repo.commit1,
        files: { '../secret': '0'.repeat(64) },
      },
    }, []);
    await assert.rejects(
      () => indexListed({ listed: badFile, repo: repo.root, out, read: stubRead }),
      (err) => err instanceof IndexError && /not a file name we take/.test(err.message),
    );

    fs.mkdirSync(path.join(repo.root, 'things/link-thing'), { recursive: true });
    fs.symlinkSync('../changed-pine/pine.glb', path.join(repo.root, 'things/link-thing/link.glb'));
    git(repo.root, ['add', 'things/link-thing']);
    git(repo.root, ['commit', '-m', 'add link entry']);
    const linkCommit = git(repo.root, ['rev-parse', 'HEAD']);
    const linkHash = sha256(Buffer.from('../changed-pine/pine.glb'));
    const withLink = listedFor(repo, {
      'link-thing': { commit: linkCommit, files: { 'link.glb': linkHash } },
    }, []);
    await assert.rejects(
      () => indexListed({ listed: withLink, repo: repo.root, out, read: stubRead }),
      (err) => err instanceof IndexError && /symbolic links/.test(err.message),
    );
  });

  test('buildSite requires pinned commit and sums and never replaces them from HEAD', async () => {
    const repo = makeRepo();
    const out = tmp('blood-site-out-');

    const unpinned = listedFor(repo, { 'changed-pine': {} }, []);
    await assert.rejects(
      () => buildSite({ listed: unpinned, repo: repo.root, out, read: stubRead }),
      (err) => err instanceof IndexError && /bad record/.test(err.message),
    );

    const pinned = listedFor(repo, { 'changed-pine': pineRecord(repo) }, []);
    await buildSite({ listed: pinned, repo: repo.root, out, read: stubRead });
    const built = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    assert.equal(built.things[0].name, 'Old pine');
    assert.equal(built.things[0].files[0].sha256, repo.hashes.pineGlb);
    assert.match(built.things[0].files[0].url, new RegExp(`/${repo.commit1}/things/changed-pine/pine\\.glb$`));
  });

  test('in a clone without the listed commit HEAD is taken only when every file is the one that was read', async () => {
    const repo = makeRepo();
    const shallow = path.join(tmp('blood-idx-shallow-'), 'clone');
    git(repo.root, ['clone', '-q', '--depth', '1', pathToFileURL(repo.root).href, shallow]);
    git(shallow, ['remote', 'set-url', 'origin', 'https://github.com/TheOrcDev/blood-resources.git']);
    assert.notEqual(spawnSync('git', ['cat-file', '-e', repo.commit1], { cwd: shallow }).status, 0);

    const out = tmp('blood-idx-shallow-out-');
    const oak = listedFor(repo, { 'swapped-oak': oakRecord(repo) }, []);
    const built = await indexListed({ listed: oak, repo: shallow, out, read: stubRead });
    assert.match(built.things[0].files[0].url, new RegExp(`/${repo.commit2}/things/swapped-oak/oak\\.wav$`));
    assert.equal(built.things[0].files[0].sha256, repo.hashes.oakWav);

    const pine = listedFor(repo, { 'changed-pine': pineRecord(repo) }, []);
    await assert.rejects(
      () => indexListed({ listed: pine, repo: shallow, out, read: stubRead }),
      (err) => err instanceof IndexError && /checksum differs/.test(err.message),
    );
  });
});
