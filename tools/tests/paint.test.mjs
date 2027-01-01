import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { paint, pointsIn } from '../lib/paint.mjs';
import { look } from '../lib/picture.mjs';
import { look as lookSound, rewrite } from '../lib/sound.mjs';

const part = (type, data) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, data.length + 8)), data.length + 8); return b; };
const MANY = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }, PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
/** A PNG of any kind. `at(x, y)` gives the numbers of a point, and each line is written in the next of the five ways. */
function png(wide, high, kind, bits, at, { inPasses = false, before = [] } = {}) {
  const many = MANY[kind], step = Math.max(1, (bits * many) >> 3), rows = []; let way = 0;
  for (const [x0, y0, dx, dy] of inPasses ? PASSES : [[0, 0, 1, 1]]) {
    const w = Math.ceil((wide - x0) / dx), h = Math.ceil((high - y0) / dy), long = Math.ceil((w * bits * many) / 8); if (w <= 0 || h <= 0) continue;
    let last = Buffer.alloc(long);
    for (let y = 0; y < h; y++) {
      const line = Buffer.alloc(long), out = Buffer.alloc(long + 1);
      for (let x = 0; x < w; x++) at(x0 + x * dx, y0 + y * dy).forEach((v, k) => { const n = x * many + k; if (bits === 16) line.writeUInt16BE(v, n * 2); else line[(n * bits) >> 3] |= v << (8 - bits - ((n * bits) & 7)); });
      out[0] = way;
      for (let i = 0; i < long; i++) { const a = i >= step ? line[i - step] : 0, b = last[i], c = i >= step ? last[i - step] : 0, p = a + b - c, near = [a, b, c].reduce((m, v) => (Math.abs(p - v) < Math.abs(p - m) ? v : m)); out[i + 1] = line[i] - [0, a, b, (a + b) >> 1, near][way]; }
      way = (way + 1) % 5; last = line; rows.push(out);
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head[8] = bits; head[9] = kind; head[12] = inPasses ? 1 : 0;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), ...before.map(([t, d]) => part(t, Buffer.from(d))), part('IDAT', deflateSync(Buffer.concat(rows))), part('IEND', Buffer.alloc(0))]);
}
/** Reads what we wrote ourselves: three parts, and lines without a way. */
function read(bytes) {
  assert.deepEqual(look(bytes, 'a.png', {}).problems.filter((p) => !p.limit), []);
  const wide = bytes.readUInt32BE(16), each = bytes[25] === 2 ? 3 : 1, raw = inflateSync(bytes.subarray(41, 41 + bytes.readUInt32BE(33)));
  return (x, y) => [...raw.subarray(y * (wide * each + 1) + 1 + x * each, y * (wide * each + 1) + 1 + x * each + each)];
}
const shown = (bytes) => Object.fromEntries([...paint(bytes)].map((p) => [p.name, read(p.bytes)]));
function same(bytes, want, wide, high) {
  const got = shown(bytes); assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const name of Object.keys(want)) for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) assert.deepEqual(got[name](x, y), want[name](x, y), `${name} ${x} ${y}`);
}

test('a PNG of every kind comes out with the points that it went in with', () => {
  const W = 21, H = 13, v = (x, y, k, top) => (x * 7919 + y * 104729 + k * 31) % (top + 1);
  for (const inPasses of [false, true]) {
    for (const bits of [1, 2, 4, 8]) { const top = (1 << bits) - 1; same(png(W, H, 0, bits, (x, y) => [v(x, y, 0, top)], { inPasses }), { '': (x, y) => Array(3).fill((v(x, y, 0, top) * 255) / top) }, W, H); }
    for (const bits of [1, 2, 4, 8]) { const top = (1 << bits) - 1, palette = Array.from({ length: (top + 1) * 3 }, (_, i) => (i * 37) & 255); same(png(W, H, 3, bits, (x, y) => [v(x, y, 0, top)], { inPasses, before: [['PLTE', palette]] }), { '': (x, y) => [0, 1, 2].map((k) => palette[v(x, y, 0, top) * 3 + k]) }, W, H); }
    same(png(W, H, 2, 8, (x, y) => [0, 1, 2].map((k) => v(x, y, k, 255)), { inPasses }), { '': (x, y) => [0, 1, 2].map((k) => v(x, y, k, 255)) }, W, H);
    same(png(W, H, 2, 16, (x, y) => [0, 1, 2].map((k) => v(x, y, k, 65535)), { inPasses }), { '': (x, y) => [0, 1, 2].map((k) => v(x, y, k, 65535) >> 8), '-fine': (x, y) => [0, 1, 2].map((k) => v(x, y, k, 65535) & 255) }, W, H);
    for (const kind of [4, 6]) { const c = (x, y, k) => v(x, y, kind === 4 ? 0 : k, 255), a = (x, y) => v(x, y, 9, 255); same(png(W, H, kind, 8, (x, y) => [...(kind === 4 ? [c(x, y, 0)] : [0, 1, 2].map((k) => c(x, y, k))), a(x, y)], { inPasses }), { '': (x, y) => [0, 1, 2].map((k) => c(x, y, k)), '-through': (x, y) => [a(x, y)] }, W, H); }
  }
});

test('words that are see-through, or only in the lower half of the numbers, are laid out too', () => {
  const words = (x, y) => (x + y) % 3 === 0, W = 9, H = 6;
  // In the colours of points that nobody sees, and in how solid they are.
  same(png(W, H, 6, 8, (x, y) => [words(x, y) ? 255 : 0, 0, 0, 0]), { '': (x, y) => [words(x, y) ? 255 : 0, 0, 0], '-through': () => [0] }, W, H);
  same(png(W, H, 6, 8, (x, y) => [7, 7, 7, words(x, y) ? 255 : 254]), { '': () => [7, 7, 7], '-through': (x, y) => [words(x, y) ? 255 : 254] }, W, H);
  // Two entries of a palette with one colour, and one colour of a picture that is gone.
  same(png(W, H, 3, 1, (x, y) => [words(x, y) ? 1 : 0], { before: [['PLTE', [5, 5, 5, 5, 5, 5]], ['tRNS', [0]]] }), { '': () => [5, 5, 5], '-through': (x, y) => [words(x, y) ? 255 : 0] }, W, H);
  same(png(W, H, 2, 8, (x, y) => [words(x, y) ? 8 : 9, 9, 9], { before: [['tRNS', [0, 8, 0, 9, 0, 9]]] }), { '': (x, y) => [words(x, y) ? 8 : 9, 9, 9], '-through': (x, y) => [words(x, y) ? 0 : 255] }, W, H);
  same(png(W, H, 0, 16, (x, y) => [words(x, y) ? 0x1234 : 0x1200]), { '': () => [18, 18, 18], '-fine': (x, y) => Array(3).fill(words(x, y) ? 0x34 : 0) }, W, H);
  same(png(W, H, 4, 16, (x, y) => [0, words(x, y) ? 0xffff : 0xff00]), { '': () => [0, 0, 0], '-fine': () => [0, 0, 0], '-through': () => [255], '-through-fine': (x, y) => [words(x, y) ? 255 : 0] }, W, H);
});

// Made by a script from the colours that `colour` gives.
const JPEGS = {
  'steps, half the colours': '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQECAgMCAgICAgQDAwIDBQQFBQUEBAQFBgcGBQUHBgQEBgkGBwgICAgIBQYJCgkICgcICAj/2wBDAQEBAQICAgQCAgQIBQQFCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAj/wgARCAAaACgDASIAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAABQYABwj/xAAXAQEBAQEAAAAAAAAAAAAAAAAHCAYJ/9oADAMBAAIQAxAAAAHyU/cP1GYQ79w+KUXD7q+I3eZfce1vI0V5ugFKLD13iN3/AP/EABgQAAMBAQAAAAAAAAAAAAAAAAADBAEC/9oACAEBAAEFAlxi4xcYuMXGLjFxi4xcYuMXGLjFxi4xcZxgsXmC8w4w/8QAGxEAAgMBAQEAAAAAAAAAAAAAAAYDBSExEyP/2gAIAQMBAT8BWGPmiwx80rWP5dFi1kwWLWTCttJPI//EABwRAAICAwEBAAAAAAAAAAAAAAAFAwYEITETI//aAAgBAgEBPwF9cO7H1w7szbh9Oj57MPnsxmvZvQ//xAAWEAEBAQAAAAAAAAAAAAAAAAAxABD/2gAIAQEABj8CIiIiIiIiIjSM/8QAFxAAAwEAAAAAAAAAAAAAAAAAACExAf/aAAgBAQABPyGQiZoSEhAyEhNiRkJCbExIZJYZxLBRBRDJLD//2gAMAwEAAgADAAAAEMwsM3Mv/8QAFxEBAAMAAAAAAAAAAAAAAAAAEAARIf/aAAgBAwEBPxAiMCqqaf/EABkRAQACAwAAAAAAAAAAAAAAAAARIQEQ0f/aAAgBAgEBPxDSrcImV7qYf//EAB4QAAIBBQEBAQAAAAAAAAAAAAABURExQYGR0cHx/9oACAEBAAE/EJXg7JQRZyIVaJXhnCjZ4filT4jKELwlXoZYSMJC8FVQvR40eAngIqqF6P/Z',
  'a quarter of the colours': '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQECAgMCAgICAgQDAwIDBQQFBQUEBAQFBgcGBQUHBgQEBgkGBwgICAgIBQYJCgkICgcICAj/2wBDAQEBAQICAgQCAgQIBQQFCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAj/wAARCAAaACgDAUEAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAABgAHCAn/xAAiEAAABAcBAQEBAAAAAAAAAAAAAQIFAwYRIiMykYEEEqH/xAAXAQEBAQEAAAAAAAAAAAAAAAAJCAoG/8QAJhEAAAQEBQUBAAAAAAAAAAAAAAIGIQEFB0EIIzIzUQMEFCIkE//aAAwDAQACEQMRAD8A8lm2TtcR8D5uk07cJ0D1tk0raQk8D5tk7XEReBM69LDW46zDCo9t+A/bZO1xHwQhAzZgsc873DCytSfOR7QGaN0na1gh82ydT84i4HzbJ2uL+B82ybX84lcFD16WOt+Rn+wxKPbfgPm2TtawRCEDPmKwzz+1wxMqUnzEe0BmjbJ2uIuB82ydriM/A/bZNO2kJQetsmlbiIUNXpY63GfrDCo9t+A+bZO1xFwQhA0Jgsc873DDStRx8cj2gOfPghoIk0QgvA8bUItsTwP22HDtxo4NAbYcO3Gjgr2vfUN7uAnwwnjluHvwQ0ESaIQXghCBod+c37ne8QxMrPHxiPaA/9k=',
  'colours halved downwards, with marks': '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQECAgMCAgICAgQDAwIDBQQFBQUEBAQFBgcGBQUHBgQEBgkGBwgICAgIBQYJCgkICgcICAj/2wBDAQEBAQICAgQCAgQIBQQFCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAj/wAARCAAaACgDARIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAABwgGCf/EACIQAAAEBwEBAQEAAAAAAAAAAAABAgUDBhEiIzKRgQQSof/EABgBAAMBAQAAAAAAAAAAAAAAAAYHCAkK/8QAHREAAgEFAQEAAAAAAAAAAAAAAAYEBQchIjEB0f/dAAQAAv/aAAwDAQACEQMRAD8A5LNsna4j4KtbpO1rBGv9fvD3ch1YuNzYEG6TTtwnQVa2ydT84i4EpXrw93KKV7jc2P/QhFtk0raQk8FXNsna4v4Kpr14e7hmsXH5sB7bJ2uIi8FXNsm1/OJXAlK/eHuxRSvcfmx//9EObZO1xHwVa2ydrWCBGv3g7uakK9xubBo2ydriLgdfghoIk0QgvA+q+9TMnHqsNUnB/9LXtsna4jPwObahFtieAfr71Mz9Mx1hqk48MW2yadtISg5tsOHbjRwJOvvUzJRau1ycH//Tqttk0rcRB2bYcO3GjggivPUzIOLDXJx6Ydtk7XEXA6/BDQRJohBeBKV56mZKLWGqTjw//9k=',
  'four inks': '/9j/7gAOQWRvYmUAZAAAAAAC/9sAQwABAQEBAQEBAQEBAQEBAgIDAgICAgIEAwMCAwUEBQUFBAQEBQYHBgUFBwYEBAYJBgcICAgICAUGCQoJCAoHCAgI/9sAQwEBAQECAgIEAgIECAUEBQgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI/8AAFAgAGgAoBAERAAIRAQMRAQQRAP/EABoAAAIDAQEAAAAAAAAAAAAAAAcIAAUGCQP/xAA1EAAABAQCBgkCBwAAAAAAAAAAAQIDBAUGEQcSEyEiI0GhFCQzQkRTgZGSUXEIFzFSYWSC/8QAFwEBAQEBAAAAAAAAAAAAAAAACAcKCf/EACARAAEEAwADAQEAAAAAAAAAAAEAAgYhBxEiAwUSMUH/2gAOBAEAAhEDEQQAAD8ANFX4tJQTnWi+QzBelhhOqTimMJo8ruhUtS9pvOYUuuMZ0tk8XSyL/Qs3oIKTrlESdQk6NJf6lqXtN5zCTYiY8IZS/wBcIrX7wvUZx2XEcoO5HhZ06kv9S1L2m85gD03i8qZRzsQcUZkperXwCogWL/x3ygvMIN252lW0REqi4031GZ5lavsGXpjEbOTfWOYX8Rx18gcqBe8huiaT5YbeH9BZ15jYlpL3XC494cfI7AiSOVvRl+PjfKD9S1L2m85hFcSsfkMoiC6cRHr7wQkWxuXEcojTrHp07lL/AFLUvabzmOdWJ/4hn4hb7MLEOuqM7XTcyL7hRwzFZcRyg3knHx07lAWfT16IWpDWdZmdtRXsLzDLFTStw59J4FquF3DsWfIHKC83gXyTyi1ht4f0Du0ZiKTiWd/c9XEI+O48+QOUYZLDtE0ugGG3h/QYWsJ7Uc0N3NEG0k+CeHqOQETxeSRtq36zaN+BgIASzzCl57MDVnzNpP6EFqqanoiNNxUU48+Z/uMzCkh+L2jW2oZT/wBG0/Wgsy9hZERBmp5tx0/5ARntFIVnM2S9grYbjtrdcoQZAiod9UvH8pP6vIYBiWzGnIsn4LOTRHc0cPQKmJwJhABahDPoQCXEBXEow+jJO+l2HZVkI7mmwYugsQ17pC3TSsrEZGf6GLp6nHmgCGohS6G6JpNdhwlSFMpURpUViMj4BzJylOvZT7DiRFfEzmltwm/9VjoGPJa+JAVzlCNvZTx4BKxXxNqkPpuBamgY8lr4kBVOUIurYT7BJxTxt2KRCnDR1SmgY8lr4kBTOEIsrYT7BKxVjapD+bsbs0poGPJa+JDCwm7mjOj2LnrtquEVHvG0ssIgzPxtulbyNtCJizkQhF/oVh//2Q==',
  'four inks in steps': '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',
  'grey': '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQECAgMCAgICAgQDAwIDBQQFBQUEBAQFBgcGBQUHBgQEBgkGBwgICAgIBQYJCgkICgcICAj/wAALCAAaACgBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAABgn/xAAjEAAABwABAwUAAAAAAAAAAAAAAwQGIzGhAhFBkQEhIjJR/9oACAEBAAA/AJBImBUGBajYFQYFqJgVBgWo2B9YMC1EwKgwJ0TBqDAuRMCoMC1EwKgwLUTAqDAtRMCoMCdEwagwLUTAqDAtRMCoMC5EwagwLETAqDAfRFFdeMZfgLURRftHwr8C1GUX19I+HgLkRRXXjGX4CxGUX8Y+HbsP/9k=',
};
test('a JPEG of every kind comes out with its colours', () => {
  const colour = (x, y) => [40 + x * 4, 60 + y * 5, 200 - x * 2 - y * 2];
  for (const [name, text] of Object.entries(JPEGS)) {
    const bytes = Buffer.from(text, 'base64'); assert.equal(pointsIn(bytes), 40 * 26); const got = shown(bytes); assert.deepEqual(Object.keys(got), ['']);
    let off = 0; for (let y = 0; y < 26; y++) for (let x = 0; x < 40; x++) { const [r, g, b] = colour(x, y), want = name === 'grey' ? Array(3).fill(0.2126 * r + 0.7152 * g + 0.0722 * b) : [r, g, b]; got[''](x, y).forEach((v, k) => { off = Math.max(off, Math.abs(v - want[k])); }); }
    assert.ok(off <= 14, `${name}: ${off}`);
  }
});

test('how many points a picture has is read from its head', () => assert.equal(pointsIn(png(21, 13, 2, 8, () => [1, 2, 3])), 273));

test('a WAV is written anew with the same numbers and a head of ours', () => {
  const numbers = Buffer.from(Array.from({ length: 400 }, (_, i) => (i * 73) & 255)), head = Buffer.alloc(18); head.writeUInt16LE(1, 0); head.writeUInt16LE(2, 2); head.writeUInt32LE(22050, 4); head.writeUInt32LE(88200, 8); head.writeUInt16LE(4, 12); head.writeUInt16LE(16, 14);
  const chunk = (id, data) => { const b = Buffer.alloc(8); b.write(id, 0); b.writeUInt32LE(data.length, 4); return Buffer.concat([b, data]); }, body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', head), chunk('data', numbers)]), old = chunk('RIFF', body);
  const made = rewrite(old); assert.equal(made.length, 444); assert.ok(made.subarray(44).equals(numbers)); const a = lookSound(old, 'a.wav', {}), b = lookSound(made, 'a.wav', {}); assert.deepEqual(b.problems, a.problems); assert.deepEqual(b.facts.rate, 22050); assert.equal(b.facts.sides, 2); assert.equal(b.facts.seconds, a.facts.seconds);
});
