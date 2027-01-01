import { addressesIn, plainAt } from './words.mjs';

/**
 * The first field that stands twice in one object of `text`, or null. JSON.parse keeps the last one without a word, and somebody
 * who reads the file may see the first. `text` has to be JSON that JSON.parse has already taken.
 */
export function twice(text) {
  const open = [];
  const piece = /"(?:[^"\\]|\\.)*"|[{}[\]]/g;
  for (let m = piece.exec(text); m; m = piece.exec(text)) {
    const sign = m[0][0];
    if (sign === '{') open.push(new Set());
    else if (sign === '[') open.push(null);
    else if (sign === '}' || sign === ']') open.pop();
    else {
      const fields = open.at(-1);
      let after = piece.lastIndex;
      while (/\s/.test(text[after] ?? '')) after += 1;
      if (!fields || text[after] !== ':') continue;
      const field = JSON.parse(m[0]);
      if (fields.has(field)) return field;
      fields.add(field);
    }
  }
  return null;
}

/** The words in `bytes`, in each way that they may be meant. With a zero or a mark at the beginning they may have two bytes for each sign, in either order. */
export function readings(bytes) {
  const [a, b] = bytes;
  const all = [bytes.toString('utf8').replaceAll('\0', '')];
  if (bytes.includes(0) || (a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    const even = Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2)));
    all.push(even.toString('utf16le'), even.swap16().toString('utf16le'));
  }
  return all;
}

/** Whether the bytes of a picture, a sound or a model hold something that can only be a mail address. Looser than that, chance would find one in them. */
export function addressInBytes(bytes) {
  const plain = /[a-z0-9._%+-]{2,64}@(?:[a-z0-9-]{1,63}\.)+[a-z]{2,24}/gi;
  return [bytes.toString('latin1'), ...(bytes.includes(0) ? readings(bytes).slice(1) : [])].some((text) => (text.match(plain) ?? []).some((one) => addressesIn(one).length > 0));
}

/**
 * Whether anything that somebody wrote in `text` is something like a mail address: each word of it as a program reads it, with its
 * escapes taken out. Names of fields count, and so does a field that stands there twice, of which JSON.parse gives only the last one.
 * It may be broken JSON: then what stands outside of the quotes counts as well. `text` may be the bytes of a file.
 */
export function addressInJson(text) {
  if (typeof text !== 'string') return readings(text).some(addressInJson);
  const all = text;
  // One without an end goes on to the last sign, so that nobody begins again at each quote in it.
  const word = /"[^"\\]*(?:\\[^][^"\\]*)*(?:"|\\?$)/g;
  const holds = (one) => {
    const words = plainAt(one);
    // The page of somebody at some hosts is https://host/@name, and Flickr's accounts are numbers with an @N in them. Neither is an address.
    const plain = /^https:\/\//i.test(words) ? words.replace(/\/@(?=[^\s@])/g, '/').replace(/^(https:\/\/(?:www\.)?flickr\.com\/(?:photos|people)\/\d{5,12})@(?=N\d\d(?:[/?#]|$))/i, '$1') : words;
    return addressesIn(plain).length > 0;
  };
  for (const [piece] of all.matchAll(word)) {
    let words = '';
    try { words = JSON.parse(piece); } catch { words = piece.slice(1).replace(/"$/, '').replace(/\\u([0-9a-f]{4})/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16))); }
    if (holds(words)) return true;
  }
  return all.replace(word, '\n').split('\n').some(holds);
}
