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
