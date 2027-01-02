#!/usr/bin/env node
// Shows all names in your own models, before you commit them: node docs/names.mjs things/ID
// They stay in our history for good. It reads the .glb files of that one folder and changes nothing.
import fs from 'node:fs';
import path from 'node:path';

const folder = process.argv[2], models = folder && fs.existsSync(folder) ? fs.readdirSync(folder).filter((name) => name.endsWith('.glb')) : null;
if (!models) { console.error('Write: node docs/names.mjs things/ID'); process.exit(1); }
if (!models.length) console.log('There is no .glb in it, so there are no names to read.');
for (const model of models) {
  const b = fs.readFileSync(path.join(folder, model)), names = [];
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF') { console.error(`${JSON.stringify(model)} is no .glb`); process.exitCode = 1; continue; }
  JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)), (key, value) => { if (key === 'name' || key === 'generator') names.push(JSON.stringify(value)); return value; });
  console.log(`${JSON.stringify(model)}: ${names.length ? names.join(', ') : 'no names'}`);
}
