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

/** One grey frame of 96 bytes at 48000 a second: `long` bits of sound that begin `back` bytes before it, and `fill` in all that is left. */
function frame({ long = 0, back = 0, fill = 0, text = '', at = 0, side = 0, crc = false } = {}) {
  const b = Buffer.alloc(96, fill), head = crc ? 6 : 4; b.set([0xff, crc ? 0xfa : 0xfb, 0x14, 0xc0]); b.fill(0, 4, head + 17);
  let bit = head * 8; const put = (n, size) => { for (let i = size - 1; i >= 0; i--, bit++) if ((n >> i) & 1) b[bit >> 3] |= 0x80 >> (bit & 7); };
  put(back, 9); put(side, 9); put(long, 12);
  if (text) b.write(text, head + 17 + at, 'latin1');
  if (crc) { let c = 0xffff; for (const x of [...b.subarray(2, 4), ...b.subarray(6, 23)]) { c ^= x << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : c << 1; } b.writeUInt16BE(c, 4); }
  return b;
}
const DATA = 96 - 21, sees = (...frames) => look(Buffer.concat(frames), 'a.mp3', { kind: 'sound' }).problems.map((p) => p.what), FILL = ['between its sounds stands more than the fill that an encoder writes'], BROKEN = /its frames do not fit to each other/;

test('between the sounds of an MP3 stands only the fill that encoders write', () => {
  for (const fill of [0, 0xff, 0x55, 0xaa]) assert.deepEqual(sees(frame({ fill }), frame({ fill }), frame({ fill })), [], `${fill}`);
  for (const name of ['LAME', 'LAME3.100', 'LAME3.99', 'LAM']) assert.deepEqual(sees(frame({ fill: 0x55, text: name.slice(0, 9) }), frame({ fill: 0xaa })), [], name);
  // Behind a sound of a few bits the name begins in the middle of a byte, and what a sound holds is its own.
  assert.deepEqual(sees(frame({ long: DATA * 8, text: 'SECRET' }), frame()), []);
  for (const how of [{ text: 'SECRET' }, { text: 'mail me', at: 40 }, { text: 'LAMEmail me' }, { text: 'x', at: DATA - 1 }, { long: 400, text: 'SECRET', at: 50 }]) {
    const bytes = Buffer.concat([frame(), frame(how), frame()]); assert.deepEqual(sees(bytes), FILL, JSON.stringify(how));
    const out = clean(bytes); assert.deepEqual(out.removed, ['what stood between its sounds']); assert.deepEqual(sees(Buffer.from(out.bytes)), []); assert.equal(out.bytes.length, bytes.length); assert.doesNotMatch(Buffer.from(out.bytes).toString('latin1'), /SECRET|mail/);
  }
  // Behind the last sound too.
  for (const last of [frame({ text: 'SECRET' }), frame({ long: 80, text: 'SECRET', at: 30 })]) assert.deepEqual(sees(frame(), last), FILL);
  // A sound can begin in the frame before. Then that stretch belongs to it, and the rest still doesn't.
  assert.deepEqual(sees(frame({ text: 'SECRET', at: DATA - 6 }), frame({ back: 6, long: 48 })), []); assert.deepEqual(sees(frame({ text: 'SECRET', at: DATA - 7 }), frame({ back: 6, long: 48 })), FILL);
  // Cut out of a longer one, it can begin before the file. More bits than there are, or a place that is taken, don't fit.
  assert.deepEqual(sees(frame({ back: 9, long: 72 }), frame()), []);
  for (const all of [[frame({ long: DATA * 8 + 1 })], [frame({ long: DATA * 8 }), frame({ back: 3, long: 8 })]]) assert.match(sees(...all).join(), BROKEN);
  const summed = frame({ crc: true, long: 80 }); assert.deepEqual(sees(summed, summed), []); const wrong = Buffer.from(summed); wrong.write('ab', 4); assert.match(sees(summed, wrong).join(), BROKEN);
});

test('the first frame of an MP3 that holds no sound says only what is so', () => {
  const sum = (b, to) => { let c = 0; for (let i = 0; i < to; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1; } return c; };
  const info = (change = () => {}, who = 'LAME3.100') => { const b = Buffer.alloc(288); b.set([0xff, 0xfb, 0x74, 0xc0]); b.write('Info', 21); b.writeUInt32BE(15, 25); b.writeUInt32BE(3, 29); b.writeUInt32BE(288 * 4, 33); for (let k = 0; k < 100; k++) b[37 + k] = k * 2; b.writeUInt32BE(50, 137); b.write(who, 141, 'latin1'); change(b); const at = 175; if (who) b.writeUInt16BE(sum(b, at), at); return b; };
  const plain = Buffer.alloc(288); plain.set([0xff, 0xfb, 0x74, 0xc0]); const see = (first) => look(Buffer.concat([first, plain, plain, plain]), 'a.mp3', { kind: 'sound' }).problems.map((p) => p.what);
  for (const who of ['LAME3.100', 'LAME3.99r', 'Lavc61.19', 'Lavf', 'Lavf lame', '']) assert.deepEqual(see(info(undefined, who)), [], who);
  for (const [what, first] of Object.entries({ 'another program': info(undefined, 'mail me x'), 'other numbers': info((b) => b.writeUInt32BE(77, 29)), 'another length': info((b) => b.writeUInt32BE(1, 33)), 'words for places': info((b) => b.write('mail someone', 60)), 'a quality of words': info((b) => b.write('mail', 137)), 'unknown flags': info((b) => b.writeUInt32BE(31, 25)), 'words behind it': info((b) => b.write('SECRET', 200)), 'words in its side': info((b) => b.write('SECRET', 6)), 'a wrong sum': (() => { const b = info(); b.write('ab', 175); return b; })() })) {
    assert.deepEqual(see(first), FILL, what); const out = clean(Buffer.concat([first, plain, plain, plain])); assert.equal(out.bytes.length, 288 * 3, what); assert.deepEqual(look(out.bytes, 'a.mp3', { kind: 'sound' }).problems, []);
  }
});

test('the sizes in a WAV are those of what it holds', () => {
  const see = (bytes) => look(bytes, 'a.wav', { kind: 'sound' }).problems.map((p) => p.what), good = makeWav({ samples: tone(100) }), SIZES = ['its sizes do not fit to what it holds'];
  for (const size of [undefined, 0, 0xffffffff]) assert.deepEqual(see(makeWav({ samples: tone(100), riffSize: size })), []);
  for (const size of [1, good.length, Buffer.from('mail').readUInt32LE()]) assert.deepEqual(see(makeWav({ samples: tone(100), riffSize: size })), SIZES, `${size}`);
  // Half a sample, half of two sides, and a byte behind an odd part that isn't 0.
  const odd = (long, pad, sides = 1) => { const b = makeWav({ samples: tone(100), sides }); b.writeUInt32LE(long, 40); const all = Buffer.concat([b.subarray(0, 44 + long), Buffer.from(pad)]); all.writeUInt32LE(all.length - 8, 4); return all; };
  assert.deepEqual(see(odd(101, [0])), SIZES); assert.deepEqual(see(odd(102, [], 2)), SIZES); assert.deepEqual(see(odd(104, [], 2)), []); assert.deepEqual(see(odd(101, [65])), SIZES);
});

test('the check sum of the first MP3 frame counts too, when it holds no sound', () => {
  // The numbers are Astra's: 96 bytes, one side, a head with a check sum that can't be 0.
  const first = (right) => { const b = Buffer.alloc(96); b.set([0xff, 0xfa, 0x15, 0xc0]); b.write('Info', 23); if (right) { let c = 0xffff; for (const x of [0x15, 0xc0, ...Array(17).fill(0)]) { c ^= x << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : c << 1; } b.writeUInt16BE(c, 4); } return b; };
  assert.notEqual(first(true).readUInt16BE(4), 0); assert.deepEqual(sees(first(true), frame(), frame()), []); assert.match(sees(first(false), frame(), frame()).join(), BROKEN);
});

test('the name of a strange part is not repeated, even one that the check knows', () => {
  for (const id of ['name', 'zorb']) { const all = look(goodWav(undefined, { extra: [Buffer.concat([Buffer.from(id), u32(4), Buffer.alloc(4)])] }), 'a.wav', { kind: 'sound' }).problems.map((p) => p.what); assert.ok(all.some((w) => /it has a unknown part/.test(w)), all.join('\n')); assert.ok(!all.join('\n').includes(id), all.join('\n')); }
});
