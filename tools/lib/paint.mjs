// Unpacks a picture that passed the check, and writes its points anew as a plain PNG of ours: so the one who reads a gift opens no byte of a stranger's file.
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { walkJpeg } from './picture.mjs';

const isPng = (bytes) => bytes[0] === 0x89;
const clip = (x) => (x < 0 ? 0 : x > 255 ? 255 : Math.round(x));

/** How many points a picture has, from its head alone. */
export function pointsIn(bytes) {
  if (isPng(bytes)) return bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
  const { payload } = walkJpeg(bytes).parts.find((p) => p.marker >= 0xc0 && p.marker <= 0xc2);
  return (payload[1] * 256 + payload[2]) * (payload[3] * 256 + payload[4]);
}

/**
 * The pictures that show all of one: `''` its colours as if nothing were see-through, `-through` how solid each point is, if some are not. Of
 * numbers of 16 bits the lower half is `-fine` and `-through-fine`. Each comes as a PNG, one after the other.
 */
export function* paint(bytes) {
  const { wide, high, planes } = isPng(bytes) ? png(bytes) : jpeg(bytes);
  for (const { name, each, points } of planes) yield { name, bytes: pack(points, wide, high, each) };
}

function pack(points, wide, high, each) {
  const row = wide * each, raw = Buffer.alloc((row + 1) * high);
  for (let y = 0; y < high; y++) raw.set(points.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  const part = (type, data) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); b.set(data, 8); b.writeUInt32BE(crc32(b.subarray(4, data.length + 8)), data.length + 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head[8] = 8; head[9] = each === 3 ? 2 : 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw, { level: 3 })), part('IEND', Buffer.alloc(0))]);
}

function png(bytes) {
  const packed = []; let head, palette, clear;
  for (let at = 8; at < bytes.length;) {
    const long = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8), data = bytes.subarray(at + 8, at + 8 + long);
    if (type === 'IHDR') head = data; else if (type === 'PLTE') palette = data; else if (type === 'tRNS') clear = data; else if (type === 'IDAT') packed.push(data);
    at += long + 12;
  }
  const wide = head.readUInt32BE(0), high = head.readUInt32BE(4), bits = head[8], kind = head[9], many = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind], step = Math.max(1, (bits * many) >> 3);
  const raw = inflateSync(Buffer.concat(packed)), deep = bits === 16, full = (1 << bits) - 1, solid = new Uint8Array(wide * high).fill(255), colours = new Uint8Array(wide * high * 3);
  const fine = deep ? new Uint8Array(wide * high * 3) : null, solidFine = deep ? new Uint8Array(wide * high).fill(255) : null;
  // The one colour that is see-through, in a picture without a palette.
  const gone = clear && kind !== 3 ? Array.from({ length: clear.length / 2 }, (_, i) => clear.readUInt16BE(i * 2)) : null, now = [0, 0, 0, 0];
  const passes = head[12] ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  let at = 0;
  for (const [x0, y0, dx, dy] of passes) {
    const w = Math.ceil((wide - x0) / dx), h = Math.ceil((high - y0) / dy), row = Math.ceil((w * bits * many) / 8);
    if (w <= 0 || h <= 0) continue;
    let before = new Uint8Array(row);
    for (let y = 0; y < h; y++) {
      const way = raw[at], line = raw.subarray(at + 1, at + 1 + row); at += row + 1;
      for (let i = 0; i < row; i++) {
        const a = i >= step ? line[i - step] : 0, b = before[i], c = i >= step ? before[i - step] : 0;
        if (way === 1) line[i] += a; else if (way === 2) line[i] += b; else if (way === 3) line[i] += (a + b) >> 1;
        else if (way === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      }
      before = line;
      for (let x = 0; x < w; x++) {
        const to = (y0 + y * dy) * wide + x0 + x * dx;
        for (let k = 0; k < many; k++) {
          const n = x * many + k;
          now[k] = deep ? line[n * 2] * 256 + line[n * 2 + 1] : bits === 8 ? line[n] : (line[(n * bits) >> 3] >> (8 - bits - ((n * bits) & 7))) & full;
        }
        if (kind === 3) {
          for (let k = 0; k < 3; k++) colours[to * 3 + k] = palette[now[0] * 3 + k] ?? 0;
          solid[to] = clear?.[now[0]] ?? 255;
          continue;
        }
        const grey = kind === 0 || kind === 4;
        for (let k = 0; k < 3; k++) { const v = now[grey ? 0 : k]; colours[to * 3 + k] = deep ? v >> 8 : (v * 255) / full; if (deep) fine[to * 3 + k] = v & 255; }
        if (kind === 4 || kind === 6) { const v = now[many - 1]; solid[to] = deep ? v >> 8 : v; if (deep) solidFine[to] = v & 255; } else if (gone && gone.every((v, k) => v === now[k])) { solid[to] = 0; if (deep) solidFine[to] = 0; }
      }
    }
  }
  const planes = [{ name: '', each: 3, points: colours }], some = (points) => points.some((v) => v !== 255);
  if (deep) planes.push({ name: '-fine', each: 3, points: fine });
  if (some(solid) || (deep && some(solidFine))) { planes.push({ name: '-through', each: 1, points: solid }); if (deep) planes.push({ name: '-through-fine', each: 1, points: solidFine }); }
  return { wide, high, planes };
}

/** Where each number of a block goes, in the order in which they come. */
const PLACE = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const WAVE = Float32Array.from({ length: 64 }, (_, i) => Math.cos(((2 * (i >> 3) + 1) * (i & 7) * Math.PI) / 16) * (i & 7 ? 0.5 : Math.SQRT1_2 / 2));

function jpeg(bytes) {
  const quant = {}, codes = {}; let frame, restart = 0, adobe = -1;
  for (const { marker, payload, data } of walkJpeg(bytes).parts) {
    if (marker === 0xdb) for (let at = 0; at < payload.length;) { const two = payload[at] >> 4, id = payload[at++] & 15; quant[id] = Array.from({ length: 64 }, (_, i) => (two ? payload[at + i * 2] * 256 + payload[at + i * 2 + 1] : payload[at + i])); at += two ? 128 : 64; }
    else if (marker === 0xc4) for (let at = 0; at < payload.length;) at = codesOf(payload, at, codes);
    else if (marker === 0xdd) restart = payload[0] * 256 + payload[1];
    else if (marker === 0xee) adobe = payload[11];
    else if (marker >= 0xc0 && marker <= 0xc2) frame = frameOf(payload, marker === 0xc2);
    else if (marker === 0xda) {
      const parts = Array.from({ length: payload[0] }, (_, i) => { const p = frame.parts.find((x) => x.id === payload[1 + i * 2]); p.quant ??= quant[p.table]; return { p, dc: codes[payload[2 + i * 2] >> 4], ac: codes[16 + (payload[2 + i * 2] & 15)], last: 0 }; });
      scan(frame, parts, restart, payload.subarray(1 + payload[0] * 2), data);
    }
  }
  const { wide, high, parts } = frame, colours = new Uint8Array(wide * high * 3), v = [0, 0, 0, 0];
  for (const p of parts) squares(p);
  const plain = parts.length === 1 || adobe === 0 || (adobe < 0 && (parts.length === 4 || String.fromCharCode(...parts.map((p) => p.id)) === 'RGB'));
  for (let y = 0, to = 0; y < high; y++) for (let x = 0; x < wide; x++, to += 3) {
    for (let k = 0; k < parts.length; k++) { const p = parts[k]; v[k] = p.points[Math.floor((y * p.v) / frame.v) * p.row * 8 + Math.floor((x * p.h) / frame.h)]; }
    let [r, g, b] = parts.length === 1 ? [v[0], v[0], v[0]] : v;
    if (!plain) { const [light, cb, cr] = [v[0], v[1] - 128, v[2] - 128]; r = light + 1.402 * cr; g = light - 0.344136 * cb - 0.714136 * cr; b = light + 1.772 * cb; }
    // Four parts are inks. With Adobe's mark 255 is no ink, without it all of it. Out of light and two colours they come the other way round.
    if (parts.length === 4 && !plain) { r = 255 - clip(r); g = 255 - clip(g); b = 255 - clip(b); }
    if (parts.length === 4) { const ink = (c) => (adobe < 0 ? ((255 - clip(c)) * (255 - v[3])) / 255 : (clip(c) * v[3]) / 255); r = ink(r); g = ink(g); b = ink(b); }
    colours[to] = clip(r); colours[to + 1] = clip(g); colours[to + 2] = clip(b);
  }
  return { wide, high, planes: [{ name: '', each: 3, points: colours }] };
}

/** For each 16 bits that can come: how many of them are the word, and which one it is. */
function codesOf(payload, at, codes) {
  const look = new Uint16Array(65536); let from = at + 17, next = 0;
  for (let long = 1; long <= 16; long++) for (let n = payload[at + long]; n > 0; n--) { const end = next + (1 << (16 - long)); look.fill(long * 256 + payload[from++], next, end); next = end; }
  codes[payload[at]] = look;
  return from;
}

function frameOf(payload, steps) {
  const high = payload[1] * 256 + payload[2], wide = payload[3] * 256 + payload[4];
  const parts = Array.from({ length: payload[5] }, (_, i) => ({ id: payload[6 + i * 3], h: payload[7 + i * 3] >> 4, v: payload[7 + i * 3] & 15, table: payload[8 + i * 3] }));
  const h = Math.max(...parts.map((p) => p.h)), v = Math.max(...parts.map((p) => p.v)), across = Math.ceil(wide / (8 * h)), down = Math.ceil(high / (8 * v));
  for (const p of parts) { p.wide = Math.ceil(Math.ceil((wide * p.h) / h) / 8); p.high = Math.ceil(Math.ceil((high * p.v) / v) / 8); p.row = across * p.h; p.lines = down * p.v; p.waves = new Int16Array(p.row * p.lines * 64); }
  return { wide, high, h, v, across, down, parts, steps };
}

function scan(frame, parts, restart, [from, to, both], data) {
  const before = both >> 4, after = both & 15; let at = 0, held = 0, n = 0, run = 0;
  const bits = (long) => { while (n < long) { let byte = data[at]; if (at >= data.length || (byte === 0xff && data[at + 1] !== 0)) byte = 0; else at += byte === 0xff ? 2 : 1; held = ((held << 8) | byte) & 0xffffff; n += 8; } n -= long; return long ? (held >> n) & ((1 << long) - 1) : 0; };
  const word = (look) => { const sixteen = bits(16), found = look[sixteen]; n += 16 - (found >> 8); return found & 255; };
  const signed = (long) => { const x = bits(long); return long && x < 1 << (long - 1) ? x - (1 << long) + 1 : x; };
  const block = (one, base) => {
    const w = one.p.waves;
    if (from === 0) { if (before) { if (bits(1)) w[base] |= 1 << after; } else { one.last += signed(word(one.dc)); w[base] = one.last * (1 << after); } }
    if (to === 0) return;
    if (!before) {
      if (run) { run -= 1; return; }
      for (let k = Math.max(from, 1); k <= to; k++) {
        const x = word(one.ac), zeros = x >> 4, long = x & 15;
        if (long === 0) { if (zeros === 15) { k += 15; continue; } run = frame.steps ? (1 << zeros) + bits(zeros) - 1 : 0; return; }
        k += zeros; w[base + PLACE[k]] = signed(long) * (1 << after);
      }
      return;
    }
    const more = (i) => { if (bits(1)) w[i] += w[i] > 0 ? 1 << after : -(1 << after); }; let k = from;
    if (!run) for (; k <= to; k++) {
      const x = word(one.ac); let zeros = x >> 4, value = 0;
      if (x & 15) value = bits(1) ? 1 << after : -(1 << after); else if (zeros < 15) { run = (1 << zeros) + bits(zeros); break; }
      for (; k <= to; k++) { const i = base + PLACE[k]; if (w[i]) more(i); else if (zeros-- === 0) { w[i] = value; break; } }
    }
    if (run) { for (; k <= to; k++) { const i = base + PLACE[k]; if (w[i]) more(i); } run -= 1; }
  };
  const alone = parts.length === 1 ? parts[0].p : null, units = alone ? alone.wide * alone.high : frame.across * frame.down;
  for (let unit = 0; unit < units; unit++) {
    if (restart && unit && unit % restart === 0) { at += 2; held = n = run = 0; for (const one of parts) one.last = 0; }
    if (alone) { block(parts[0], (Math.floor(unit / alone.wide) * alone.row + (unit % alone.wide)) * 64); continue; }
    const x = unit % frame.across, y = Math.floor(unit / frame.across);
    for (const one of parts) for (let v = 0; v < one.p.v; v++) for (let h = 0; h < one.p.h; h++) block(one, ((y * one.p.v + v) * one.p.row + x * one.p.h + h) * 64);
  }
}

/** Makes the points of one part out of its waves, and lets go of these. */
function squares(p) {
  const { waves, row, lines, quant } = p, points = new Uint8Array(row * lines * 64), step = new Float32Array(64), half = new Float32Array(64), w = new Float32Array(64);
  quant.forEach((q, i) => { step[PLACE[i]] = q; });
  for (let b = 0; b < row * lines; b++) {
    const start = Math.floor(b / row) * 8 * row * 8 + (b % row) * 8; let flat = true;
    for (let i = 0; i < 64; i++) { w[i] = waves[b * 64 + i] * step[i]; if (i && w[i]) flat = false; }
    if (flat) { const v = clip(w[0] / 8 + 128); for (let y = 0; y < 8; y++) points.fill(v, start + y * row * 8, start + y * row * 8 + 8); continue; }
    for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) { let s = 0; for (let u = 0; u < 8; u++) s += w[v * 8 + u] * WAVE[x * 8 + u]; half[v * 8 + x] = s; }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let s = 128; for (let v = 0; v < 8; v++) s += half[v * 8 + x] * WAVE[y * 8 + v]; points[start + y * row * 8 + x] = clip(s); }
  }
  p.points = points; p.waves = null;
}
