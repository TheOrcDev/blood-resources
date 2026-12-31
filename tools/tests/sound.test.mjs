import { test } from 'node:test';
import assert from 'node:assert/strict';
import { look, clean } from '../lib/sound.mjs';

const MPEG1_L3_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG1_HZ = [44100, 48000, 32000];

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}

function tone(n, amp = 16000) {
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((i / n) * Math.PI * 4) * amp);
  return out;
}

function makeWav({
  rate = 44100,
  sides = 1,
  samples,
  riffSize,
  extra = [],
  trail = Buffer.alloc(0),
  bits = 16,
  format = 1,
} = {}) {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(samples[i], i * 2);

  const fmtBody = Buffer.alloc(16);
  fmtBody.writeUInt16LE(format, 0);
  fmtBody.writeUInt16LE(sides, 2);
  fmtBody.writeUInt32LE(rate, 4);
  fmtBody.writeUInt32LE(rate * sides * (bits / 8), 8);
  fmtBody.writeUInt16LE(sides * (bits / 8), 12);
  fmtBody.writeUInt16LE(bits, 14);
  const fmt = Buffer.concat([Buffer.from('fmt '), u32(fmtBody.length), fmtBody]);

  const data = Buffer.concat([Buffer.from('data'), u32(pcm.length), pcm]);
  const body = Buffer.concat([Buffer.from('WAVE'), fmt, ...extra, data]);
  const size = riffSize === undefined ? body.length : riffSize;
  return Buffer.concat([Buffer.from('RIFF'), u32(size), body, trail]);
}

function listPart() {
  const name = Buffer.from('hi');
  const inam = Buffer.concat([Buffer.from('INAM'), u32(name.length), name]);
  const payload = Buffer.concat([Buffer.from('INFO'), inam]);
  return Buffer.concat([Buffer.from('LIST'), u32(payload.length), payload]);
}

function bextPart() {
  const payload = Buffer.alloc(602);
  payload.write('studio');
  return Buffer.concat([Buffer.from('bext'), u32(payload.length), payload]);
}

function frameSize(kbps, rate, padding = 0) {
  return Math.floor((144 * kbps * 1000) / rate) + padding;
}

function mp3Header({ kbps = 128, rate = 44100, sides = 2, padding = 0 } = {}) {
  const brIndex = MPEG1_L3_KBPS.indexOf(kbps);
  const srIndex = MPEG1_HZ.indexOf(rate);
  const channel = sides === 1 ? 3 : 0;
  const b2 = 0xe0 | (3 << 3) | (1 << 1) | 1;
  const b3 = (brIndex << 4) | (srIndex << 2) | (padding << 1);
  const b4 = channel << 6;
  return Buffer.from([0xff, b2, b3, b4]);
}

function mp3Frame(opts = {}) {
  const kbps = opts.kbps ?? 128;
  const rate = opts.rate ?? 44100;
  const buf = Buffer.alloc(frameSize(kbps, rate, opts.padding ?? 0));
  mp3Header(opts).copy(buf);
  return buf;
}

function mp3Frames(n, opts) {
  const one = mp3Frame(opts);
  return Buffer.concat(Array.from({ length: n }, () => Buffer.from(one)));
}

function infoFrame(opts = {}) {
  const frame = mp3Frame({ ...opts, kbps: opts.kbps ?? 128, sides: opts.sides ?? 2 });
  frame.write('Info', 4 + 32);
  return frame;
}

function id3v2(inner = Buffer.alloc(32)) {
  const buf = Buffer.alloc(10 + inner.length);
  buf.write('ID3');
  buf[3] = 3;
  const s = inner.length;
  buf[6] = (s >> 21) & 0x7f;
  buf[7] = (s >> 14) & 0x7f;
  buf[8] = (s >> 7) & 0x7f;
  buf[9] = s & 0x7f;
  inner.copy(buf, 10);
  return buf;
}

function id3v1() {
  const b = Buffer.alloc(128);
  b.write('TAG');
  b.write('hidden', 3);
  return b;
}

function apeTag() {
  const size = 32;
  function block(isHeader) {
    const b = Buffer.alloc(32);
    b.write('APETAGEX');
    b.writeUInt32LE(2000, 8);
    b.writeUInt32LE(size, 12);
    let flags = 0x80000000 | 0x40000000;
    if (isHeader) flags |= 0x20000000;
    b.writeUInt32LE(flags >>> 0, 20);
    return b;
  }
  return Buffer.concat([block(true), block(false)]);
}

function hasProblem(result, re) {
  return result.problems.some((p) => re.test(p.what));
}

function goodWav(samples = tone(22050, 20000), extra = {}) {
  return makeWav({ rate: 44100, sides: 1, samples, ...extra });
}

function goodMp3(n = 20) {
  return mp3Frames(n, { kbps: 128, rate: 44100, sides: 2 });
}

test('a good 16-bit WAV: seconds, rate, sides, loudest and a wave of 64', () => {
  const samples = tone(22050, 26214);
  const bytes = makeWav({ rate: 44100, sides: 1, samples });
  const got = look(bytes, 'bolt.wav', { kind: 'sound' });
  assert.equal(got.problems.length, 0);
  assert.equal(got.facts.seconds, 0.5);
  assert.equal(got.facts.rate, 44100);
  assert.equal(got.facts.sides, 1);
  assert.equal(got.facts.wave.length, 64);
  assert.ok(got.facts.loudest > 0.7 && got.facts.loudest <= 1);
  assert.ok(got.facts.wave.every((n) => n >= 0 && n <= 1));
  assert.ok(got.facts.wave.some((n) => n > 0.2));
});

test('a good stereo WAV has two sides', () => {
  const n = 4410;
  const samples = [];
  for (let i = 0; i < n; i++) samples.push(8000, 4000);
  const bytes = makeWav({ rate: 44100, sides: 2, samples });
  const got = look(bytes, 'hit.wav', { kind: 'sound' });
  assert.equal(got.problems.length, 0);
  assert.equal(got.facts.seconds, 0.1);
  assert.equal(got.facts.sides, 2);
});

test('it refuses a WAV that is not 16-bit', () => {
  const samples = tone(4410, 1000);
  const bytes = makeWav({ rate: 44100, sides: 1, samples, bits: 8 });
  const got = look(bytes, 'thin.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /8 bits/));
});

test('a good MP3 with a steady rate: seconds right to a tenth, no wave', () => {
  const bytes = goodMp3(20);
  const got = look(bytes, 'beep.mp3', { kind: 'sound' });
  assert.equal(got.problems.length, 0);
  assert.equal(got.facts.seconds, 0.5);
  assert.equal(got.facts.rate, 44100);
  assert.equal(got.facts.sides, 2);
  assert.equal(got.facts.wave, undefined);
});

test('an MP3 with a changing rate: seconds right to a tenth', () => {
  const bytes = Buffer.concat([
    mp3Frames(10, { kbps: 64, rate: 44100, sides: 2 }),
    mp3Frames(10, { kbps: 192, rate: 44100, sides: 2 }),
  ]);
  const got = look(bytes, 'vary.mp3', { kind: 'sound' });
  assert.equal(got.problems.length, 0);
  assert.equal(got.facts.seconds, 0.5);
  assert.equal(got.facts.rate, 44100);
});

test('an information frame at the start is no tag', () => {
  const bytes = Buffer.concat([infoFrame(), goodMp3(20)]);
  const got = look(bytes, 'info.mp3', { kind: 'sound' });
  assert.equal(got.problems.length, 0);
  assert.ok(got.facts.seconds >= 0.5);
});

test('it refuses a sound over 30 seconds', () => {
  const samples = tone(31 * 8000, 1000);
  const bytes = makeWav({ rate: 8000, sides: 1, samples });
  const got = look(bytes, 'long.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /30 is the limit for a sound/));
  const music = look(bytes, 'long.wav', { kind: 'music' });
  assert.ok(!hasProblem(music, /30 is the limit/));
});

test('it refuses music over 6 minutes', () => {
  const frames = Math.ceil((361 * 44100) / 1152);
  const bytes = mp3Frames(frames, { kbps: 32, rate: 44100, sides: 1 });
  const music = look(bytes, 'long.mp3', { kind: 'music' });
  assert.ok(hasProblem(music, /360 is the limit for music/));
  const sound = look(goodMp3(20), 'short.mp3', { kind: 'music' });
  assert.equal(sound.problems.length, 0);
});

test('it refuses a sound over 6 MB', () => {
  const total = 6_100_000;
  const dataBytes = total - 44;
  const samples = new Array(dataBytes / 2).fill(0);
  samples[0] = 1000;
  const bytes = makeWav({ rate: 192000, sides: 2, samples });
  assert.ok(bytes.length > 6_000_000);
  const got = look(bytes, 'huge.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /6 MB is the limit/));
});

test('it refuses music over 6 MB', () => {
  const need = Math.ceil(6_100_000 / frameSize(320, 44100));
  const bytes = mp3Frames(need, { kbps: 320, rate: 44100, sides: 2 });
  assert.ok(bytes.length > 6_000_000);
  const got = look(bytes, 'huge.mp3', { kind: 'music' });
  assert.ok(hasProblem(got, /6 MB is the limit/));
  assert.ok(!hasProblem(got, /360 is the limit/));
});

test('a WAV with LIST is refused, and clean takes it out', () => {
  const bytes = goodWav(tone(4410, 8000), { extra: [listPart()] });
  const got = look(bytes, 'meta.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /LIST/));
  const out = clean(bytes);
  assert.ok(out.removed.some((r) => /LIST/.test(r)));
  const after = look(out.bytes, 'meta.wav', { kind: 'sound' });
  assert.equal(after.problems.length, 0);
  assert.equal(after.facts.seconds, 0.1);
});

test('a WAV with bext is refused, and clean takes it out', () => {
  const bytes = goodWav(tone(4410, 8000), { extra: [bextPart()] });
  const got = look(bytes, 'bext.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /bext/));
  const out = clean(bytes);
  assert.ok(out.removed.some((r) => /bext/.test(r)));
  assert.equal(look(out.bytes, 'bext.wav', { kind: 'sound' }).problems.length, 0);
});

test('an MP3 with ID3 is refused, and clean takes it out', () => {
  const frames = goodMp3(20);
  const bytes = Buffer.concat([id3v2(), frames, id3v1()]);
  const got = look(bytes, 'tagged.mp3', { kind: 'sound' });
  assert.ok(hasProblem(got, /ID3/));
  const out = clean(bytes);
  assert.ok(out.removed.some((r) => /ID3/.test(r)));
  const after = look(out.bytes, 'tagged.mp3', { kind: 'sound' });
  assert.equal(after.problems.length, 0);
  assert.equal(after.facts.seconds, 0.5);
  assert.equal(Buffer.compare(Buffer.from(out.bytes), frames), 0);
});

test('an MP3 with APE is refused, and clean takes it out', () => {
  const frames = goodMp3(20);
  const bytes = Buffer.concat([apeTag(), frames]);
  const got = look(bytes, 'ape.mp3', { kind: 'sound' });
  assert.ok(hasProblem(got, /APE/));
  const out = clean(bytes);
  assert.ok(out.removed.some((r) => /APE/.test(r)));
  assert.equal(look(out.bytes, 'ape.mp3', { kind: 'sound' }).problems.length, 0);
});

test('it refuses bytes after the end of a WAV', () => {
  const bytes = goodWav(tone(4410, 8000), { trail: Buffer.from('leftover!!') });
  const got = look(bytes, 'tail.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /bytes after the end/));
  const out = clean(bytes);
  assert.ok(out.removed.some((r) => /bytes after the end/.test(r)));
  assert.equal(look(out.bytes, 'tail.wav', { kind: 'sound' }).problems.length, 0);
});

test('it refuses bytes after the end of an MP3', () => {
  const bytes = Buffer.concat([goodMp3(20), Buffer.from('junk')]);
  const got = look(bytes, 'tail.mp3', { kind: 'sound' });
  assert.ok(hasProblem(got, /bytes after the end/));
  const out = clean(bytes);
  assert.ok(out.removed.some((r) => /bytes after the end/.test(r)));
  assert.equal(look(out.bytes, 'tail.mp3', { kind: 'sound' }).problems.length, 0);
});

test('it refuses a WAV that is silent all through', () => {
  const bytes = makeWav({ rate: 44100, sides: 1, samples: new Array(4410).fill(0) });
  const got = look(bytes, 'mute.wav', { kind: 'sound' });
  assert.ok(hasProblem(got, /silent all through/));
});

test('a WAV whose head size is 0 is still read', () => {
  const bytes = goodWav(tone(4410, 8000), { riffSize: 0 });
  const got = look(bytes, 'zero.wav', { kind: 'sound' });
  assert.equal(got.problems.length, 0);
  assert.equal(got.facts.seconds, 0.1);
  assert.ok(got.looks.some((l) => /size in its head is 0/.test(l.what)));
});
