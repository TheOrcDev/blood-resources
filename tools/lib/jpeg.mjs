// Walks through the packed points of a JPEG, without making a picture of them, to know where they end. Nothing may stand behind the last one.

/** The order in which the 64 numbers of a block come doesn't matter here: only which of them are no longer 0. */
const BLOCK = 64;

/** The marks in front of a picture, its tables and its scans, each with what it says: `{ marker, payload, data }`, `data` only for a scan. */
export function jpegIsPicture(parts) {
  const tables = new Map(), steps = parts.some((p) => p.marker === 0xc2);
  let frame = null, restart = 0, set = false, scans = 0;
  for (const { marker, payload, data } of parts) {
    if (marker === 0xdb) { if (!quantFits(payload, tables)) return false; }
    else if (marker === 0xc4) { if (!huffmanFits(payload, tables, steps)) return false; }
    else if (marker === 0xdd) {
      // At most once for each scan, like the tables below.
      if (set || payload.length !== 2) return false;
      restart = payload[0] * 256 + payload[1];
      set = true;
    } else if (marker >= 0xc0 && marker <= 0xc2) {
      if (frame) return false;
      frame = frameOf(marker, payload);
      if (!frame) return false;
    } else if (marker === 0xda) {
      if (!frame || !scanFits(frame, tables, restart, payload, data)) return false;
      scans += 1;
      set = false;
    }
  }
  // Each table is used, and every colour is there.
  return scans > 0 && !set && frame.parts.every((p) => p.seen[0] >= 0) && [...tables].every(([key, table]) => (key[0] === 'Q' ? frame.parts.some((p) => `Q${p.table}` === key) : table.used));
}

function quantFits(payload, tables) {
  for (let at = 0; at < payload.length;) {
    const wide = payload[at] >> 4, id = payload[at] & 15, long = wide ? 128 : 64;
    if (wide > 1 || id > 3 || tables.has(`Q${id}`) || at + 1 + long > payload.length) return false;
    tables.set(`Q${id}`, true);
    at += 1 + long;
  }
  return payload.length > 0;
}

/** What a code can stand for. For the evenness of a block: how many bits come, up to 11. For the rest: how many zeros and then 1 to 10 bits, or an end. */
const isWord = (word, rest, steps) => (rest ? ((word & 15) === 0 ? steps || word === 0 || word === 0xf0 : (word & 15) <= 10) : word <= 11);

function huffmanFits(payload, tables, steps) {
  for (let at = 0; at < payload.length;) {
    const key = `H${payload[at]}`, counts = payload.subarray(at + 1, at + 17);
    if (payload[at] >> 4 > 1 || (payload[at] & 15) > 3 || counts.length !== 16 || (tables.has(key) && !tables.get(key).used)) return false;
    // For each 16 bits that can come: how many of them are the word, and which one it is.
    const look = new Uint16Array(65536);
    const seen = new Set();
    let from = at + 17, code = 0;
    for (let long = 1; long <= 16; long++) {
      for (let n = counts[long - 1]; n > 0; n--) {
        const word = payload[from++], first = code << (16 - long), next = first + (1 << (16 - long));
        if (word === undefined || next > 65536 || seen.has(word) || !isWord(word, payload[at] >> 4, steps)) return false;
        seen.add(word);
        look.fill(long * 256 + word, first, next);
        code += 1;
      }
      code <<= 1;
    }
    tables.set(key, { look, used: false });
    at = from;
  }
  return payload.length > 0;
}

function frameOf(marker, payload) {
  const many = payload[5];
  if (![1, 3, 4].includes(many) || payload.length !== 6 + 3 * many || payload[0] !== 8) return null;
  const high = payload[1] * 256 + payload[2], wide = payload[3] * 256 + payload[4], parts = [];
  for (let i = 0; i < many; i++) {
    const [id, size, table] = payload.subarray(6 + 3 * i, 9 + 3 * i), h = size >> 4, v = size & 15;
    if (h < 1 || h > 4 || v < 1 || v > 4 || table > 3 || parts.some((p) => p.id === id)) return null;
    parts.push({ id, h, v, table, seen: new Int8Array(BLOCK).fill(-1) });
  }
  if (!wide || !high) return null;
  const h = Math.max(...parts.map((p) => p.h)), v = Math.max(...parts.map((p) => p.v));
  const across = Math.ceil(wide / (8 * h)), down = Math.ceil(high / (8 * v));
  for (const p of parts) {
    // Alone in a scan, a part has only the blocks that the picture needs. Together with others, each group of them is whole.
    p.wide = Math.ceil(Math.ceil((wide * p.h) / h) / 8);
    p.high = Math.ceil(Math.ceil((high * p.v) / v) / 8);
    p.row = across * p.h;
    p.blocks = p.row * down * p.v;
  }
  return { parts, across, down, steps: marker === 0xc2 };
}

function scanFits(frame, tables, restart, payload, data) {
  const many = payload[0];
  if (many < 1 || many > 4 || payload.length !== 4 + 2 * many) return false;
  const parts = [];
  for (let i = 0; i < many; i++) {
    const p = frame.parts.find((x) => x.id === payload[1 + 2 * i]), which = payload[2 + 2 * i];
    if (!p || parts.some((x) => x.p === p)) return false;
    parts.push({ p, dc: tables.get(`H${which >> 4}`), ac: tables.get(`H${16 + (which & 15)}`) });
  }
  const [from, to, bits] = payload.subarray(1 + 2 * many), before = bits >> 4, after = bits & 15;
  if (frame.steps) {
    if (from > to || to > 63 || (from === 0 && to !== 0) || (from > 0 && many > 1) || after > 13 || (before && after !== before - 1)) return false;
  } else if (from !== 0 || to !== 63 || bits !== 0) return false;
  // Each number of a block comes once, and then one bit more of it in each later scan.
  for (const { p } of parts) for (let k = from; k <= to; k++) {
    if (p.seen[k] !== (before || -1)) return false;
    p.seen[k] = after;
  }
  // The table for the picture's numbers stands in front of the first scan that needs it.
  if (parts.some(({ p }) => !tables.has(`Q${p.table}`))) return false;
  const first = before === 0, needDc = from === 0 && first, needAc = to > 0;
  // Where no table is needed, its number is 0.
  for (let i = 0; i < many; i++) if ((!needDc && payload[2 + 2 * i] >> 4) || (!needAc && payload[2 + 2 * i] & 15)) return false;
  for (const x of parts) for (const [need, which] of [[needDc, 'dc'], [needAc, 'ac']]) {
    if (need && !x[which]) return false;
    if (need) { x[which].used = true; x[which] = x[which].look; }
  }
  if (frame.steps && needAc) for (const { p } of parts) p.full ??= new Uint8Array(p.blocks * BLOCK);

  const read = reader(data);
  let run = 0;
  const block = ({ p, dc, ac }, at) => {
    if (from === 0) {
      if (!first) { read.bits(1); } else { const n = read.word(dc); if (n > 11) return false; read.bits(n); }
      if (frame.steps) return true;
    }
    if (!frame.steps) {
      for (let k = 1; k < BLOCK; k++) {
        const word = read.word(ac), zeros = word >> 4, n = word & 15;
        if (n === 0) { if (zeros !== 15) return zeros === 0; k += 15; } else { k += zeros; read.bits(n); }
        if (k >= BLOCK) return false;
      }
      return true;
    }
    const full = p.full, base = at * BLOCK;
    if (first) {
      if (run > 0) { run -= 1; return true; }
      for (let k = from; k <= to; k++) {
        const word = read.word(ac), zeros = word >> 4, n = word & 15;
        if (n === 0) {
          if (zeros === 15) { k += 15; if (k > to) return false; continue; }
          run = (1 << zeros) + read.bits(zeros) - 1;
          return true;
        }
        k += zeros;
        if (k > to) return false;
        read.bits(n);
        full[base + k] = full[base] = 1;
      }
      return true;
    }
    let k = from;
    if (run === 0) {
      for (; k <= to; k++) {
        const word = read.word(ac), n = word & 15;
        let zeros = word >> 4;
        if (n > 1) return false;
        if (n === 0 && zeros < 15) { run = (1 << zeros) + read.bits(zeros); break; }
        if (n === 1) read.bits(1);
        for (; k <= to; k++) {
          if (full[base + k]) read.bits(1);
          else if (zeros-- === 0) break;
        }
        if (n === 1) { if (k > to) return false; full[base + k] = full[base] = 1; }
      }
    }
    if (run > 0) {
      // The first place of a block says whether anything in it is no longer 0.
      if (full[base]) for (; k <= to; k++) if (full[base + k]) read.bits(1);
      run -= 1;
    }
    return true;
  };

  const alone = many === 1 ? parts[0].p : null, units = alone ? alone.wide * alone.high : frame.across * frame.down;
  for (let unit = 0, mark = 0; unit < units; unit++) {
    if (restart && unit && unit % restart === 0) {
      if (run || !read.restart(mark)) return false;
      mark = (mark + 1) % 8;
    }
    if (alone) { if (!block(parts[0], Math.floor(unit / alone.wide) * alone.row + (unit % alone.wide))) return false; }
    else {
      const x = unit % frame.across, y = Math.floor(unit / frame.across);
      for (const one of parts) for (let v = 0; v < one.p.v; v++) for (let h = 0; h < one.p.h; h++) if (!block(one, (y * one.p.v + v) * one.p.row + x * one.p.h + h)) return false;
    }
    if (read.over()) return false;
  }
  return run === 0 && read.done();
}

/** Reads bits out of a scan. After the last one only the rest of its byte may come, and it has to be all ones or all zeros. */
function reader(data) {
  let at = 0, held = 0, n = 0, missing = 0;
  const fill = () => {
    while (n <= 16) {
      let byte = data[at];
      if (at >= data.length || (byte === 0xff && data[at + 1] !== 0)) { byte = 0; missing += 8; } else at += byte === 0xff ? 2 : 1;
      held = ((held << 8) | byte) & 0xffffff;
      n += 8;
    }
  };
  const bits = (long) => {
    if (long === 0) return 0;
    if (n < long) fill();
    n -= long;
    return (held >> n) & ((1 << long) - 1);
  };
  const word = (look) => {
    if (n < 16) fill();
    const found = look[(held >> (n - 16)) & 0xffff];
    // No word begins like that: then more is taken than there is, and it ends.
    if (!found) { missing = Infinity; return 0; }
    n -= found >> 8;
    return found & 255;
  };
  const rest = () => {
    const left = n - missing;
    if (left < 0 || left > 7) return false;
    const last = (held >> missing) & ((1 << left) - 1);
    return last === 0 || last === (1 << left) - 1;
  };
  return {
    bits,
    word,
    over: () => missing > n,
    done: () => rest() && at === data.length,
    restart(mark) {
      if (!rest() || data[at] !== 0xff || data[at + 1] !== 0xd0 + mark) return false;
      at += 2; held = 0; n = 0; missing = 0;
      return true;
    },
  };
}
