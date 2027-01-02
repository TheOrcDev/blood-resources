import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatResult, main } from '../check.mjs';
import { say } from '../lib/say.mjs';
import { clean, exitCode, listThings, read } from '../lib/entry.mjs';
import { brokenLine } from '../lib/json.mjs';
import { hidden } from '../lib/words.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

function goodEntry(over = {}) {
  return {
    name: 'Mossy boulder',
    kind: 'model',
    what: 'A grey boulder with moss on its north side, for woods and hills.',
    maker: 'some-one',
    licence: 'CC0-1.0',
    ai: 'none',
    how: 'Sculpted and painted by hand in Blender.',
    tags: ['stone', 'forest'],
    files: ['boulder.glb'],
    from: [],
    ...over,
  };
}

function goodFrom() {
  return {
    what: 'the wind in the trees',
    maker: 'Some One',
    licence: 'CC0-1.0',
    page: 'https://example.com/wind',
  };
}

function okModule(facts = {}) {
  return {
    look() {
      return { facts, looks: [], problems: [] };
    },
    clean(bytes) {
      return { bytes, removed: [], left: [] };
    },
  };
}

const STUBS = {
  'glb.mjs': okModule({ triangles: 12, metres: [1, 1, 1], pictures: 0, clips: [] }),
  'picture.mjs': okModule({ wide: 640, high: 480, clear: false }),
  'sound.mjs': okModule({ seconds: 0.5, rate: 44100, sides: 1 }),
};

function makeFolder(files) {
  const parent = mkdtempSync(join(tmpdir(), 'entry-'));
  const dir = join(parent, 'mossy-boulder');
  mkdirSync(dir);
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    if (content && content.symlink) {
      symlinkSync(content.symlink, path);
      continue;
    }
    if (content && content.dir) {
      mkdirSync(path);
      continue;
    }
    if (content && content.size != null) {
      const fd = openSync(path, 'w');
      ftruncateSync(fd, content.size);
      closeSync(fd);
      continue;
    }
    writeFileSync(path, content);
  }
  return dir;
}

async function withFolder(files, fn) {
  const dir = makeFolder(files);
  try {
    return await fn(dir);
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
}

function modelFiles(over = {}, extra = {}) {
  return {
    'entry.json': JSON.stringify(goodEntry(over)),
    'boulder.glb': Buffer.from('glb'),
    'preview.jpg': Buffer.from('jpg'),
    ...extra,
  };
}

function hasWhat(problems, snippet) {
  return problems.some((p) => String(p.what).includes(snippet));
}

async function capture(argv, cwd) {
  let out = '';
  const code = await main(argv, {
    cwd,
    write(s) {
      out += s;
    },
  });
  return { code, out };
}

test('hidden finds zero width, turned direction, tags and control signs', () => {
  assert.deepEqual(hidden('plain text'), []);
  assert.deepEqual(hidden('a\u200Bb'), ['\u200B']);
  assert.deepEqual(hidden('a\u202Ec'), ['\u202E']);
  assert.deepEqual(hidden('a\u{E0061}b'), ['\u{E0061}']);
  assert.deepEqual(hidden('a\u0001b'), ['\u0001']);
  assert.equal(hidden('x\u200B\u200B').length, 1);
});

test('name: pass and fail', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 0);
    assert.equal(r.entry.name, 'Mossy boulder');
  });
  await withFolder(modelFiles({ name: 'X' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 1);
    assert.ok(hasWhat(r.problems, '"name"'));
    assert.ok(hasWhat(r.problems, '2 is the least'));
  });
  await withFolder(modelFiles({ name: 'n'.repeat(41) }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '40 is the limit'));
  });
});

test('kind: pass and fail', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(r.entry.kind, 'model');
    assert.ok(!hasWhat(r.problems, '"kind"'));
  });
  await withFolder(modelFiles({ kind: 'mesh' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"kind"'));
  });
});

test('what: pass and fail', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"what"'));
  });
  await withFolder(modelFiles({ what: 'too short' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"what"'));
    assert.ok(hasWhat(r.problems, '20 is the least'));
  });
  await withFolder(modelFiles({ what: 'w'.repeat(201) }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '200 is the limit'));
  });
});

test('maker: pass and fail', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"maker"'));
  });
  await withFolder(modelFiles({ maker: '@someone' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"maker"'));
  });
  await withFolder(modelFiles({ maker: 'a'.repeat(40) }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '39 is the limit'));
  });
});

test('as: optional display name, pass and fail', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 0);
    assert.equal(r.entry.as, undefined);
  });
  await withFolder(modelFiles({ as: 'OrcDev' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 0);
    assert.equal(r.entry.as, 'OrcDev');
  });
  await withFolder(modelFiles({ as: 'a'.repeat(41) }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 1);
    assert.ok(hasWhat(r.problems, '"as"'));
    assert.ok(hasWhat(r.problems, '40 is the limit'));
  });
});

test('licence: pass and fail', async () => {
  await withFolder(modelFiles({ licence: 'CC-BY-4.0' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"licence"'));
  });
  await withFolder(modelFiles({ licence: 'MIT' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"licence"'));
  });
});

test('ai: pass and fail', async () => {
  await withFolder(modelFiles({ ai: 'part' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"ai"'));
  });
  await withFolder(modelFiles({ ai: 'some' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"ai"'));
  });
});

test('how: pass and fail', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"how"'));
  });
  await withFolder(modelFiles({ how: 'too short' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"how"'));
    assert.ok(hasWhat(r.problems, '10 is the least'));
  });
  await withFolder(modelFiles({ how: 'h'.repeat(201) }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '200 is the limit'));
  });
});

test('tags: pass and fail, piece by piece', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"tags"'));
  });
  await withFolder(modelFiles({ tags: [] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"tags"'));
  });
  await withFolder(modelFiles({ tags: ['Stone'] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'tags[1]'));
  });
  await withFolder(modelFiles({ tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '1 to 6'));
  });
});

test('files: pass and fail, piece by piece', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(r.files.length, 1);
    assert.equal(r.files[0].name, 'boulder.glb');
    assert.equal(r.files[0].bytes, 3);
    assert.match(r.files[0].sha256, /^[0-9a-f]{64}$/);
    assert.equal(r.files[0].triangles, 12);
  });
  await withFolder(modelFiles({ files: ['boulder.gltf'] }, { 'boulder.gltf': Buffer.from('x') }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(r.problems.some((p) => /gltf|not a file we take|does not fit/i.test(p.what)));
  });
  await withFolder(modelFiles({ files: [] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '"files" is empty') || hasWhat(r.problems, 'not in "files"'));
  });
});

test('from: pass and fail, piece by piece', async () => {
  await withFolder(modelFiles({ from: [] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, '"from"'));
  });
  await withFolder(modelFiles({ from: [goodFrom()] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, 'from['));
  });
  await withFolder(
    modelFiles({
      from: [{ ...goodFrom(), page: 'http://example.com/no' }],
    }),
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, 'https://'));
    },
  );
  await withFolder(
    modelFiles({
      from: [{ ...goodFrom(), what: 'w'.repeat(81) }],
    }),
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, '80 is the limit'));
    },
  );
  await withFolder(
    modelFiles({
      from: [goodFrom(), goodFrom(), goodFrom(), goodFrom(), goodFrom(), goodFrom()],
    }),
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, '5 is the limit'));
    },
  );
  await withFolder(
    modelFiles({
      from: [{ ...goodFrom(), extra: 'no' }],
    }),
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, 'has a field that we don\'t take'));
    },
  );
});

test('refuses unknown fields and missing fields', async () => {
  await withFolder(modelFiles({ extra: 'nope' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'it has a field that we don\'t take'));
  });
  await withFolder(
    {
      'entry.json': JSON.stringify({
        name: 'Mossy boulder',
        kind: 'model',
        what: 'A boulder with moss on one side, knee high, for woods and hills.',
        maker: 'your-github-name',
        licence: 'CC0-1.0',
        ai: 'none',
        tags: ['stone', 'forest'],
        files: ['boulder.glb'],
        from: [],
      }),
      'boulder.glb': Buffer.from('glb'),
      'preview.jpg': Buffer.from('jpg'),
    },
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, '"how" is missing'));
    },
  );
});

test('refuses missing files and files that files does not name', async () => {
  await withFolder(
    {
      'entry.json': JSON.stringify(goodEntry()),
      'preview.jpg': Buffer.from('jpg'),
    },
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, 'missing'));
    },
  );
  await withFolder(modelFiles({}, { 'extra.glb': Buffer.from('x') }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'not in "files"'));
  });
});

test('refuses more than 12 files and more than 10 MB', async () => {
  const names = [];
  const extra = {};
  for (let i = 0; i < 13; i++) {
    const n = `part-${String(i).padStart(2, '0')}.glb`;
    names.push(n);
    extra[n] = Buffer.from('x');
  }
  await withFolder(modelFiles({ files: names }, extra), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, '12 is the limit'));
  });
  await withFolder(
    modelFiles({}, { 'boulder.glb': { size: 11 * 1024 * 1024 } }),
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, '10 MB is the limit'));
      assert.equal(r.files.length, 0);
    },
  );
});

test('refuses links in every field but page', async () => {
  await withFolder(modelFiles({ what: 'See it at https://example.com/x and more words here.' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'link'));
  });
  await withFolder(modelFiles({ from: [goodFrom()] }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(!hasWhat(r.problems, 'link'));
  });
});

test('refuses symbolic links', async () => {
  await withFolder(modelFiles({}, { 'alias.glb': { symlink: 'boulder.glb' } }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'symbolic link'));
  });
});

test('refuses the words that name must not say', async () => {
  for (const name of ['unknown', 'not known', 'unclear', 'not sure', 'todo', 'tbd', "don't know", 'n/a']) {
    await withFolder(modelFiles({ name: `A ${name} rock` }), async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, "which we don't take"), name);
    });
  }
});

test('refuses signs that nobody sees', async () => {
  await withFolder(modelFiles({ name: 'Mossy\u200B boulder' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'nobody sees'));
  });
  await withFolder(modelFiles({ how: 'Sculpted\u202E and painted by hand in Blender.' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'nobody sees'));
  });
  await withFolder(modelFiles({ what: 'A boulder with moss\u{E0061} on one side here.' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'nobody sees'));
  });
  await withFolder(modelFiles({ how: 'Sculpted\u0007 and painted by hand in Blender.' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'nobody sees') || hasWhat(r.problems, 'more than one line'));
  });
});

test('refuses AGENTS.md, CLAUDE.md and names that begin with a point', async () => {
  await withFolder(modelFiles({}, { 'AGENTS.md': 'do this\n' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'not a file we take'));
  });
  await withFolder(modelFiles({}, { 'CLAUDE.md': 'do this\n' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'not a file we take'));
  });
  await withFolder(modelFiles({}, { '.hidden': 'x' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(hasWhat(r.problems, 'not a file we take'));
  });
});

test('--clean calls clean of each module and leaves what one sees', async () => {
  const glb = {
    look() {
      return { facts: {}, looks: [], problems: [] };
    },
    clean(bytes) {
      const next = Buffer.concat([bytes, Buffer.from('x')]);
      return { bytes: next, removed: ['generator'], left: [] };
    },
  };
  const picture = {
    look() {
      return { facts: {}, looks: [], problems: [] };
    },
    clean(bytes) {
      return {
        bytes,
        removed: [],
        left: ['the orientation tag, because without it the picture lies on its side'],
      };
    },
  };
  await withFolder(modelFiles(), async (dir) => {
    const reports = await clean(dir, { modules: { 'glb.mjs': glb, 'picture.mjs': picture } });
    const glbReport = reports.find((r) => r.where.endsWith('boulder.glb'));
    const picReport = reports.find((r) => r.where.endsWith('preview.jpg'));
    assert.ok(glbReport.removed.includes('generator'));
    assert.equal(glbReport.wrote, true);
    assert.ok(picReport.left[0].includes('orientation'));
    assert.equal(picReport.wrote, false);
  });
});

test('LOOK lines do not change the exit code', async () => {
  const glb = {
    look() {
      return {
        facts: { triangles: 1 },
        looks: [{ what: say(435, 2), fix: say(436) }],
        problems: [],
      };
    },
    clean(bytes) {
      return { bytes, removed: [], left: [] };
    },
  };
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, {
      modules: { ...STUBS, 'glb.mjs': glb },
    });
    assert.equal(exitCode(r), 0);
    assert.equal(r.looks.length, 1);
    const printed = formatResult(r);
    assert.match(printed, /^LOOK  /m);
    assert.match(printed, /its foot is at 2 m, not 0/);
    assert.doesNotMatch(printed, /^WRONG/m);
  });
});

test('LOOK is printed with LOOK and exit 0 when stubs say all is well', async () => {
  const glb = {
    look() {
      return {
        facts: {},
        looks: [{ what: say(435, 2), fix: say(436) }],
        problems: [],
      };
    },
    clean(bytes) {
      return { bytes, removed: [], left: [] };
    },
  };
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: { ...STUBS, 'glb.mjs': glb } });
    assert.equal(exitCode(r), 0);
    assert.equal(r.looks[0].what, 'its foot is at 2 m, not 0');
  });
});

test('only folders in things/ are entries; README.md is passed over', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'things-'));
  try {
    mkdirSync(join(repo, 'things'));
    writeFileSync(join(repo, 'things', 'README.md'), 'Things\n');
    writeFileSync(join(repo, 'things', 'notes.txt'), 'no\n');
    mkdirSync(join(repo, 'things', 'mossy-boulder'));
    writeFileSync(join(repo, 'things', 'mossy-boulder', 'entry.json'), JSON.stringify(goodEntry({ name: 'X' })));
    const folders = listThings(join(repo, 'things'));
    assert.deepEqual(folders, [join(repo, 'things', 'mossy-boulder')]);
    const { out, code } = await capture([], repo);
    assert.equal(code, 1);
    assert.match(out, /1 entry/);
    assert.match(out, /"things\/notes\.txt": it is no folder/);
    assert.doesNotMatch(out, /things\/README/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('says when a model or a picture has no preview', async () => {
  await withFolder(
    {
      'entry.json': JSON.stringify(goodEntry()),
      'boulder.glb': Buffer.from('glb'),
    },
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, 'no preview'));
    },
  );
  await withFolder(
    {
      'entry.json': JSON.stringify(
        goodEntry({
          kind: 'picture',
          files: ['clay.jpg'],
          what: 'Clay ground with cracks that goes on without a seam here.',
        }),
      ),
      'clay.jpg': Buffer.from('jpg'),
    },
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.ok(hasWhat(r.problems, 'no preview'));
    },
  );
});

test('read returns entry, files with name bytes sha256 and facts, and problems', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.ok(r.entry);
    assert.ok(Array.isArray(r.files));
    assert.ok(Array.isArray(r.problems));
    assert.equal(r.files[0].name, 'boulder.glb');
    assert.equal(typeof r.files[0].bytes, 'number');
    assert.equal(r.files[0].sha256.length, 64);
    assert.equal(r.files[0].triangles, 12);
  });
});

test('exit code 0, 1 and 2', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 0);
  });
  await withFolder(modelFiles({ name: 'X' }), async (dir) => {
    const r = await read(dir, { modules: STUBS });
    assert.equal(exitCode(r), 1);
  });
  await withFolder(modelFiles(), async (dir) => {
    const r = await read(dir, {
      modules: { 'glb.mjs': null, 'picture.mjs': STUBS['picture.mjs'], 'sound.mjs': STUBS['sound.mjs'] },
    });
    assert.equal(exitCode(r), 2);
    assert.ok(r.unchecked.some((u) => /no check for models yet/.test(u.what)));
  });
});

test('CLI on the sample says boulder.glb and the preview are missing', () => {
  const ran = spawnSync(process.execPath, ['tools/check.mjs', 'samples/mossy-boulder'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(ran.status, 1);
  assert.match(ran.stdout, /boulder\.glb/);
  assert.match(ran.stdout, /missing/);
  assert.match(ran.stdout, /preview/);
  assert.match(ran.stdout, /^WRONG  "samples\/mossy-boulder\/entry\.json":/m);
  assert.doesNotMatch(ran.stdout, /\/workspace\//);
});

test('a broken entry.json is refused with the line, and nothing of it is shown', async () => {
  const good = `${JSON.stringify({ ...goodEntry(), from: [goodFrom()] }, null, 2)}\n`, lines = good.split('\n');
  const broken = (change) => { const own = [...lines]; change(own); return own.join('\n'); };
  const cases = [[3, broken((l) => { l[1] = l[1].slice(0, -1); })], [4, broken((l) => { l[3] = l[3].replace('": "', '": '); })], [4, broken((l) => { l[3] = l[3].replace('",', ','); })], [2, broken((l) => { l[1] = l[1].replaceAll('"', '\u201c'); })], [3, broken((l) => { l[2] = l[2].replace(':', ''); })], [5, broken((l) => { l[4] = l[4].replace('"maker"', 'maker'); })],
    [lines.length - 1, `${good.trimEnd().slice(0, -1)},\n}\n`.replace('\n,', ',')], [lines.length - 1, good.trimEnd().slice(0, -1)], [1, ''], [1, 'Zebra'], [lines.length - 1, `${good.trimEnd()} Zebra`]];
  for (const [line, text] of cases) {
    assert.throws(() => JSON.parse(text)); assert.equal(brokenLine(text), line, text);
    await withFolder({ ...modelFiles(), 'entry.json': text }, async (dir) => { const [p] = (await read(dir, { modules: STUBS })).problems.filter((one) => /not JSON/.test(one.what)); assert.equal(p.what, `entry.json is not JSON, and line ${line} is where it goes wrong`); assert.doesNotMatch(JSON.stringify(p), /Zebra|boulder with/); });
  }
  // A line ends as on Windows, on Linux or as on an old Mac.
  for (const end of ['\n', '\r\n', '\r']) assert.equal(brokenLine(['{', '"a": 1,', 'b', '}'].join(end)), 3);
  // It calls the same texts JSON as JSON.parse does: each sign taken out of a good one, and each of these put in its place.
  const small = '{"a":[1,-2.5e+3,{"b":"c\\u00e9\\n"},[],{}],"d":true,"e":null}';
  for (let i = 0; i <= small.length; i++) for (const put of ['', '"', ',', ':', '{', '}', '[', ']', '\\', '0', '-', '.', 'e', ' ', '\n', '\t', 'x', '\u00a0']) for (const cut of [0, 1]) { const text = small.slice(0, i) + put + small.slice(i + cut); let is = true; try { JSON.parse(text); } catch { is = false; } assert.equal(brokenLine(text) === 0, is, text); }
});

test('the words of the samples in the guide are refused, each in its field', async () => {
  const guide = readFileSync(join(root, 'docs/entry.md'), 'utf8'), sample = JSON.parse(/```json\n(\{[^]*?\n\})\n```/.exec(guide)[1]), { from: [part] } = JSON.parse(`{${/```json\n("from": [^]*?)\n```/.exec(guide)[1]}}`);
  const says = async (change) => { let all; await withFolder(modelFiles(change), async (dir) => { all = (await read(dir, { modules: STUBS })).problems.filter((p) => /still has the words of the sample/.test(p.what)).map((p) => /^"([^"]+)"/.exec(p.what)[1]); }); return all; };
  for (const key of ['what', 'maker', 'how']) for (const words of [sample[key], ` ${sample[key].toUpperCase()} `]) assert.deepEqual(await says({ [key]: words }), [key], words);
  for (const maker of ['YOUR-NAME', 'your-name', 'their-name']) assert.deepEqual(await says({ maker }), ['maker']);
  assert.deepEqual(await says({ from: [goodFrom(), part] }), ['from[2].what', 'from[2].maker', 'from[2].page']);
  const fixes = async (change) => { let all; await withFolder(modelFiles(change), async (dir) => { all = (await read(dir, { modules: STUBS })).problems.filter((p) => /still has the words of the sample/.test(p.what)).map((p) => /your GitHub name/.test(p.fix)); }); return all; };
  assert.deepEqual(await fixes({ maker: 'your-name' }), [true]); assert.deepEqual(await fixes({ from: [part] }), [false, false, false]);
  // What may well be meant passes: a boulder with that name and its tags, and words that only hold those of the sample.
  assert.deepEqual(await says({ name: sample.name, tags: sample.tags, maker: 'not-your-name', how: `${sample.how} Then scanned.` }), []);
});

test('--clean is not PASS when a file has no checker', async () => {
  await withFolder(
    {
      ...modelFiles(),
      'notes.txt': Buffer.from('not a thing file'),
    },
    async (dir) => {
      const { code, out } = await capture(['--clean', dir], '/');
      assert.equal(code, 2);
      assert.doesNotMatch(out, /\bPASS\b/);
    },
  );
});

test('calls picture.mjs and sound.mjs by the ending of a file', async () => {
  await withFolder(
    {
      'entry.json': JSON.stringify(
        goodEntry({
          kind: 'picture',
          name: 'Dry clay',
          what: 'Clay ground with cracks that goes on without a seam here.',
          files: ['clay.jpg'],
        }),
      ),
      'clay.jpg': Buffer.from('jpg'),
      'preview.jpg': Buffer.from('jpg'),
    },
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.equal(exitCode(r), 0);
      assert.equal(r.files[0].wide, 640);
    },
  );
  await withFolder(
    {
      'entry.json': JSON.stringify(
        goodEntry({
          kind: 'sound',
          name: 'Door bolt',
          what: 'An iron bolt that is pushed shut, two takes now.',
          files: ['bolt1.wav'],
        }),
      ),
      'bolt1.wav': Buffer.from('RIFF'),
    },
    async (dir) => {
      const r = await read(dir, { modules: STUBS });
      assert.equal(exitCode(r), 0);
      assert.equal(r.files[0].seconds, 0.5);
    },
  );
});

test('CLI never prints PASS for a fake model', async () => {
  await withFolder(modelFiles(), async (dir) => {
    const { code, out } = await capture([dir], '/');
    assert.equal(code, 1);
    assert.doesNotMatch(out, /\bPASS\b/);
    assert.match(out, /WRONG/);
  });
});

test('prints a stranger\'s control signs in a safe form', async () => {
  await withFolder(modelFiles({ name: 'Mossy\u001bboulder' }), async (dir) => {
    const { out } = await capture([dir], '/');
    assert.doesNotMatch(out, /\u001b/);
    assert.match(out, /\\u\{1b\}|nobody sees|more than one line|name/);
  });
});

test('an oversized text field stops at the length limit before patterns run', async () => {
  const longWhat = '['.repeat(80_000) + '](';
  await withFolder(modelFiles({ what: longWhat }), async (dir) => {
    const t0 = Date.now();
    const r = await read(dir, { modules: STUBS });
    assert.ok(Date.now() - t0 < 500, 'took too long');
    assert.ok(hasWhat(r.problems, '200 is the limit'));
  });
});

test('--clean refuses a folder over 10 MB before reading files', async () => {
  await withFolder(
    modelFiles({}, { 'boulder.glb': { size: 6 * 1024 * 1024 }, 'preview.jpg': { size: 5 * 1024 * 1024 } }),
    async (dir) => {
      const reports = await clean(dir, { modules: STUBS });
      assert.ok(reports.some((r) => /10 MB is the limit/.test(r.what || '')));
    },
  );
});

test('a mail address in an entry or in the words of a file is refused and shown nowhere', async () => {
  const REAL = 'someone@example.com', shown = /[@]|u0040|someone/, quiet = (r) => { assert.equal(r.address, true); assert.ok(exitCode(r) > 0); assert.doesNotMatch(JSON.stringify([r.problems, r.looks, r.files, r.unchecked]), shown); };
  for (const over of [{ how: `Made at home, ${REAL}` }, { [REAL]: 1 }, { tags: [REAL] }, { files: [REAL] }, { files: ['boulder.glb', `${REAL}.glb`] }, { from: [{ ...goodFrom(), [REAL]: 1 }] }]) await withFolder(modelFiles(over), async (dir) => {
    quiet(await read(dir, { modules: STUBS })); for (const how of [[dir]]) { const { code, out } = await capture(how, '/'); assert.ok(code > 0); assert.doesNotMatch(out, shown); }
    let told = 0; await main([dir], { cwd: '/', write() {}, address() { told += 1; } }); assert.equal(told, 1);
  });
  await withFolder(modelFiles({}, { [REAL]: 'x', [`.${REAL}`]: { dir: true } }), async (dir) => { const r = await read(dir, { modules: STUBS }); assert.doesNotMatch(JSON.stringify(r.problems), shown); assert.ok(hasWhat(r.problems, 'not shown')); assert.doesNotMatch((await capture([dir], '/')).out, shown); });
  // A model may say whose it is, and its clips have names.
  const says = (more) => ({ ...STUBS, 'glb.mjs': { look: () => ({ facts: {}, looks: [], problems: [], ...more }) } });
  for (const more of [{ looks: [{ what: `asset.copyright says "${REAL}"`, fix: 'x' }] }, { problems: [{ what: `it has "${REAL}"`, fix: 'x' }] }, { facts: { clips: [REAL] } }]) await withFolder(modelFiles(), async (dir) => quiet(await read(dir, { modules: says(more) })));
  await withFolder(modelFiles(), async (dir) => { const r = await read(dir, { modules: says({ looks: [{ what: 'asset.copyright says "1+a@users.noreply.github.com"', fix: 'x' }] }) }); assert.equal(r.address, false); assert.deepEqual(r.problems, []); assert.equal(r.looks[0].what, 'something that this check has no sentence for'); });
  await withFolder(modelFiles(), async (dir) => assert.equal((await read(dir, { modules: STUBS })).address, false));
  // In a file that is refused, words may stand anywhere.
  for (const bytes of [Buffer.from(`\0\x01tEXtAuthor\0${REAL}\xff`, 'latin1'), Buffer.concat([Buffer.from([0, 1]), Buffer.from(REAL, 'utf16le')])]) await withFolder(modelFiles({}, { 'boulder.glb': bytes }), async (dir) => { const r = await read(dir, { modules: says({ problems: [{ what: 'it has words in it', fix: 'x' }] }) }); assert.ok(exitCode(r) > 0); assert.doesNotMatch(JSON.stringify(r), shown); });
  // The name of the folder itself.
  for (const id of [REAL, `a-${REAL}`]) { const at = mkdtempSync(join(tmpdir(), 'named-')); try { const dir = join(at, 'things', id); mkdirSync(dir, { recursive: true }); for (const [name, content] of Object.entries(modelFiles({ name: 'x'.repeat(50) }))) writeFileSync(join(dir, name), content); for (let i = 0; i < 210; i++) writeFileSync(join(dir, `.x${i}`), ''); assert.ok(hasWhat((await read(dir)).problems, 'and more')); for (const how of [[dir], [], ['--clean'], [`${dir}-none`], [`${dir}-none`, '--clean']]) { const { code, out } = await capture(how, at); assert.ok(code > 0); assert.doesNotMatch(out, shown, how.join(' ')); } } finally { rmSync(at, { recursive: true, force: true }); } }
  assert.doesNotMatch((await capture([`--${REAL}`], '/')).out, shown);
  // A cleaned file that can't be written: the system names its whole path, and we don't.
  { const at = mkdtempSync(join(tmpdir(), 'unwritten-')); try {
    const dir = join(at, 'things', REAL); mkdirSync(dir, { recursive: true }); for (const [name, content] of Object.entries(modelFiles())) writeFileSync(join(dir, name), content);
    const glb = { ...okModule(), clean() { rmSync(join(dir, 'boulder.glb')); mkdirSync(join(dir, 'boulder.glb')); return { bytes: Buffer.from('new'), removed: [], left: [] }; } };
    let out = ''; const code = await main([dir, '--clean'], { cwd: '/', write: (s) => { out += s; }, modules: { ...STUBS, 'glb.mjs': glb } }); assert.equal(code, 2); assert.match(out, /could not be written/); assert.doesNotMatch(out, shown);
  } finally { rmSync(at, { recursive: true, force: true }); } }
  // Files that nobody names, beside an entry that can't be read.
  for (const [files, name = 'other.glb'] of [[{ 'entry.json': '{' }], [{}], [{ 'entry.json': JSON.stringify(goodEntry()) }], [{ 'entry.json': JSON.stringify(goodEntry({ files: ['Other One.glb'] })) }, 'Other One.glb'], [{}, 'preview.jpg']]) await withFolder({ ...files, [name]: Buffer.concat([Buffer.from([0, 255]), Buffer.from(REAL)]) }, async (dir) => { const r = await read(dir, { modules: STUBS }); assert.ok(exitCode(r) > 0); assert.doesNotMatch(JSON.stringify([r.problems, r.looks, r.files, r.unchecked]), shown); });
  // What lies beside the folders in things/.
  const at = mkdtempSync(join(tmpdir(), 'strays-')); try { mkdirSync(join(at, 'things', 'a-thing'), { recursive: true }); writeFileSync(join(at, 'things', REAL), 'x'); const { code, out } = await capture([], at); assert.equal(code, 1); assert.doesNotMatch(out, shown); } finally { rmSync(at, { recursive: true, force: true }); }
});

test('long words without an end cost no time when addresses are looked for', async () => {
  for (const how of ['"@a:b",'.repeat(100_000), `"${'a@'.repeat(300_000)}"`, '"\\'.repeat(300_000), `"${'\\u0040 '.repeat(120_000)}"`, '%'.repeat(600_000), `"${'&amp;'.repeat(150_000)}"`, `"${'\\\\'.repeat(300_000)}"`]) await withFolder({ ...modelFiles(), 'entry.json': how }, async (dir) => { const t0 = Date.now(); const r = await read(dir, { modules: STUBS }); assert.ok(r.problems.length); assert.ok(Date.now() - t0 < 1500, `${how.slice(0, 20)}: ${Date.now() - t0} ms`); });
});
