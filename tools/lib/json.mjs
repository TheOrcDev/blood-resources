import { addressesIn } from './words.mjs';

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

/**
 * Whether anything that somebody wrote in `text` is something like a mail address: each word of it as a program reads it, with its
 * escapes taken out. Names of fields count, and so does a field that stands there twice, of which JSON.parse gives only the last one.
 * `text` may be broken JSON: then what stands outside of the quotes counts as well.
 */
export function addressInJson(text) {
  // Written in two bytes for each sign, every other byte of plain words is a zero.
  const all = text.replaceAll('\0', '');
  // One without an end goes on to the last sign, so that nobody begins again at each quote in it.
  const word = /"[^"\\]*(?:\\[^][^"\\]*)*(?:"|\\?$)/g;
  const holds = (words) => {
    // The page of somebody at some hosts is https://host/@name, which is no address.
    const plain = /^https:\/\//i.test(words) ? words.replace(/\/@(?=[^\s@/?#]+(?:[/?#]|$))/g, '/') : words;
    return addressesIn(plain).length > 0;
  };
  for (const [piece] of all.matchAll(word)) {
    let words = '';
    try { words = JSON.parse(piece); } catch { words = piece.slice(1).replace(/"$/, '').replace(/\\u([0-9a-f]{4})/gi, (m, hex) => String.fromCharCode(parseInt(hex, 16))); }
    if (holds(words)) return true;
  }
  return all.replace(word, '\n').split('\n').some(holds);
}
