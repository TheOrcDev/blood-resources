# What an entry looks like

One thing, one folder: `things/ID/`. The folder's name is the id: `a` to `z`, digits and `-`, 3 to 40 signs, free for the first who takes it.

```
things/mossy-boulder/
  entry.json        what it is, whose it is, how it was made
  boulder.glb       the thing itself, one file or several
  preview.jpg       for models and pictures: a true picture of the thing
```

## entry.json

```json
{
  "name": "Mossy boulder",
  "kind": "model",
  "what": "A boulder with moss on one side, knee high, for woods and hills.",
  "maker": "your-github-name",
  "licence": "CC0-1.0",
  "ai": "none",
  "how": "Sculpted and painted by hand in Blender.",
  "tags": ["stone", "forest"],
  "files": ["boulder.glb"],
  "from": []
}
```

| Field | What stands there |
|---|---|
| `name` | What people call it. 2 to 40 signs |
| `kind` | `model`, `picture`, `sound` or `music` |
| `what` | What one sees or hears, and what it is good for. 20 to 200 signs |
| `maker` | Your GitHub name, without `@`: letters, digits and `-`, up to 39 signs. The page links to your profile |
| `as` | Optional. The name on the card and in the credit line, if it isn't your GitHub name. 1 to 40 signs |
| `licence` | `CC0-1.0` or `CC-BY-4.0`. If you don't mind, take CC0 |
| `ai` | `none`, `part` (you worked on it as well) or `all` |
| `how` | How you made it, 10 to 200 signs. If AI took part, with which tool |
| `tags` | 1 to 6 words that one would search for, each `a` to `z`, digits and `-`, 2 to 20 signs |
| `files` | The files, in the order they should be shown. Everything in the folder but `entry.json` and the preview has to stand here |
| `from` | Parts by others in it, up to 5. Empty if there are none |

A part by somebody else, only if it is CC0:

```json
"from": [{ "what": "the rain under the thunder", "maker": "Their name", "licence": "CC0-1.0", "page": "https://example.com/the-page-that-says-so" }]
```

There `what` has up to 80 signs, `maker` up to 60 and `page` up to 200. `page` begins with `https://`.

For every field:
- One line of words, without links. Only `page` holds an address
- No signs that nobody sees, and none that turn the direction of writing. Some emoji have such a sign in them
- `name` and `as` are letters of any language, digits, spaces and `' . , & ! -`, without an address or a licence's name: they go into the credit line
- `name` doesn't say `unknown`, `not known`, `unclear`, `not sure`, `todo`, `tbd`, `don't know` or `n/a`: `orc publish` takes a line of credits with such words for an open question
- No mail address in any field or file, however it is written. A gift with one waits, see [CONTRIBUTING.md](../CONTRIBUTING.md). In doubt it counts as one, so leave out every `@` that you don't need. A number behind it is fine, and so is the page of an account in `page`, unless it has a second `@`
- A field that isn't in the table is a mistake. Every field has to stand there once, except `as`

Size, triangles, seconds and checksums are worked out from the files. Nobody writes them.

## Files

Names of files: `a` to `z`, digits, `-` and `_`, up to 40 signs, then the ending.

| Kind | File | At most |
|---|---|---|
| model | `.glb` (glTF 2.0, everything inside the file) | 4 MB, 200,000 triangles, pictures in it 2048 a side |
| picture | `.png`, `.jpg` | 4 MB, 4096 a side |
| sound | `.wav` (16 bit, 8000 to 96000 samples a second), `.mp3` | 6 MB, 30 seconds |
| music | `.mp3` | 6 MB, 6 minutes |
| preview | `preview.jpg` or `.png`, four wide to three high, 640 to 1280 wide | 300 KB |

One entry has at most 12 files and 10 MB. Nothing else is taken: no SVG, no archives, no `.gltf`, `.fbx` or `.blend`, no scripts.

Files hold only what is needed to show or play them: no camera data, no place where a photo was taken, no comments, no tags, no colour profile (save pictures in sRGB) and no copyright line. Names in a model are `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`, at most 64 signs. A gift with more in a file is not merged: [CONTRIBUTING.md](../CONTRIBUTING.md) says how to save without. `node tools/check.mjs --clean things/ID` takes most such things out for you, but not those in a picture inside a model. Run the check again afterwards.

## Models

- Metres, +y is up, and a thing that stands has its foot at 0
- The preview shows what is in the file. If the engine that drew it adds something, `how` says so. ORC BLOOD adds a fine grain to rough materials without pictures, and lays stone, wood, metal and the like over those whose name says it, such as `limestone`, `wood` or `brass`
- The front looks to -z, as ORC BLOOD wants it. In Blender, turn the front to +Y and export with "+Y Up"
- Extensions of glTF: `KHR_materials_specular`, `KHR_texture_transform`, `KHR_mesh_quantization`. No others, and no sparse accessors
- Numbers only in the kinds that exporters usually write, and any other is refused:
  - 32-bit floats for points, normals, tangents, places on a picture, colours, weights, bones and clips
  - Normalized whole numbers too: 16 bits for points and places on a picture, 8 or 16 bits for normals, colours and weights. Colours then have four numbers each
  - Whole numbers of 8 or 16 bits for joints, and of 8, 16 or 32 bits for the list of corners
- Clips: at most 64, their names up to 64 signs of `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`
