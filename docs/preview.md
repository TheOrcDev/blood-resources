# How to make a preview

**Any picture of your thing will do, made with whatever you like:** a picture out of your modelling program, a screenshot, a few lines of your own code. You need no game engine for it.

A model and a picture need one: `preview.png` or `preview.jpg` in the same folder, four wide to three high, 640 to 1280 wide, at most 300 KB. It is what people see on the card, before they take your thing.

## What a good one shows

- **The thing itself, from the file that you give.** What you see then is what others get
- **All of it, and large:** it takes about four fifths of the picture, and nothing is cut off
- **From the front**, a little from the side and a little from above. The front looks to -z in the file
- **Daylight from one side** and a plain ground, so that its shape and its shadow show. No other things around it
- **A dark ground instead**, if it glows or belongs in space or in the night. In daylight such a thing burns out
- **No words, no logo, no frame**, and nothing painted over it afterwards

## A help for a model, if you have ORC BLOOD

Only if you want it. [preview.mjs](preview.mjs) lets ORC BLOOD draw the picture like the other cards: same angle, same light, same ground. For that you need a clone of [ORC BLOOD](https://github.com/TheOrcDev/orc-blood) beside this one, set up as its README says.

```sh
node docs/preview.mjs ../orc-blood things/ID/NAME.glb
node tools/check.mjs things/ID
```

Put a `night` behind the first line for a dark ground. It writes `preview.png` beside your model and nothing else. While it works it needs a folder among your computer's temporary files, and takes it away again. Look at it before you commit.

## The same for a model with bones, or a view of your own

Put it into a scene of a game of yours, and draw that scene:

```sh
orc see --scene NAME --at 0.5s --size 960x720 --no-words --out preview.png
```

If the file is over 300 KB, draw it with `--size 640x480`.

The engine adds a fine grain to some materials: [limits.md](limits.md) says when to name that in `how`.

## For a picture

Show the picture itself. If it isn't four to three, cut out the part that says most. If it repeats, show one piece of it large enough to see what it is made of.

Cut a copy, never the file that you give.
