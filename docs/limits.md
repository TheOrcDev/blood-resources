# Limits of fields and files

To look something up. The check says what it finds wrong, but it can't see what a picture shows or hear what a sound says: look and listen yourself.

## Fields

- One line of words, without links. Only `page` holds an address
- No signs that nobody sees, and none that turn the direction of writing. Some emoji have such a sign in them
- `name` and `as` are letters of any language, digits, spaces and `' . , & ! -`, without an address or a licence's name: they go into the credit line
- `name` doesn't say `unknown`, `not known`, `unclear`, `not sure`, `todo`, `tbd`, `don't know` or `n/a`: `orc publish` takes a line of credits with such words for an open question
- No mail address in any field or file, however it is written. A gift with one waits, see [CONTRIBUTING.md](../CONTRIBUTING.md). In doubt it counts as one, so leave out every `@` that you don't need. A number behind it is fine, and so is the page of an account in `page`, unless it has a second `@`
- A field that isn't in the table is a mistake. Every field has to stand there once, except `as`

In a part of `from`, `what` has up to 80 signs, `maker` up to 60 and `page` up to 200. `page` begins with `https://`.

Size, triangles, seconds and checksums are worked out from the files. Nobody writes them.

## Files

Names of files: `a` to `z`, digits, `-` and `_`, up to 40 signs, then the ending.

| Kind | File | At most |
|---|---|---|
| model | `.glb` (glTF 2.0, everything inside the file) | 4 MB, 200,000 triangles, pictures in it 2048 a side |
| picture | `.png`, `.jpg` | 4 MB, 4096 a side |
| sound | `.wav` (16 bit, 8000 to 96000 samples a second), `.mp3` | 6 MB, 30 seconds |
| music | `.mp3` | 6 MB, 6 minutes |
| preview | `preview.jpg` or `.png`, four wide to three high, 640 to 1280 wide. [How to make one](preview.md) | 300 KB |

One entry has at most 12 files and 10 MB. Nothing else is taken: no SVG, no archives, no `.gltf`, `.fbx` or `.blend`, no scripts.

Files hold only what is needed to show or play them: no camera data, no place where a photo was taken, no comments, no tags, no colour profile (save pictures in sRGB) and no copyright line. Names in a model are `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`, at most 64 signs. A gift with more in a file is not merged: [CONTRIBUTING.md](../CONTRIBUTING.md) says how to save without. `node tools/check.mjs --clean things/ID` takes most such things out for you, but not those in a picture inside a model. Run the check again afterwards.

## Models

- Metres, +y is up, and a thing that stands has its foot at 0
- The preview shows what is in the file. If the engine that drew it adds something, `how` says so. ORC BLOOD adds a fine grain to rough materials without pictures, and lays stone, wood, metal and the like over those whose name says it, such as `limestone`, `wood` or `brass`
- The front looks to -z, as ORC BLOOD wants it. Up is +y
- Extensions of glTF: `KHR_materials_specular`, `KHR_texture_transform`, `KHR_mesh_quantization`. No others, and no sparse accessors
- Numbers only in the kinds that exporters usually write, and any other is refused:
  - 32-bit floats for points, normals, tangents, places on a picture, colours, weights, bones and clips
  - Normalized whole numbers too: 16 bits for points and places on a picture, 8 or 16 bits for normals, colours and weights. Colours then have four numbers each
  - Whole numbers of 8 or 16 bits for joints, and of 8, 16 or 32 bits for the list of corners
- Clips: at most 64, their names up to 64 signs of `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`
