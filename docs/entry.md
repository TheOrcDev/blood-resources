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
  "how": "Sculpted and painted by hand.",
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

Each field is one line of words and stands there once. Only `page` holds a link. No mail address in any field, file or name: a gift with one waits.

## Files

| Kind | File | At most |
|---|---|---|
| model | `.glb` (glTF 2.0, everything inside the file) | 4 MB, 200,000 triangles, pictures in it 2048 a side |
| picture | `.png`, `.jpg` | 4 MB, 4096 a side |
| sound | `.wav` (16 bit, 8000 to 96000 samples a second), `.mp3` | 6 MB, 30 seconds |
| music | `.mp3` | 6 MB, 6 minutes |
| preview | `preview.jpg` or `.png`, four wide to three high, 640 to 1280 wide. [How to make one](preview.md) | 300 KB |

At most 12 files and 10 MB. Names of files: `a` to `z`, digits, `-` and `_`, then the ending.

**Models:** in metres, +y is up, the front looks to -z, and a thing that stands has its foot at 0. Names in it are `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`. No lights, no cameras, no copyright line.

[limits.md](limits.md) has the rest. The check finds most mistakes, but not what a picture shows or a sound says: look and listen yourself.
