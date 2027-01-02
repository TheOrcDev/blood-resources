# More about giving

To look something up. The way itself is in [CONTRIBUTING.md](../CONTRIBUTING.md).

`ID` is the folder's name: `a` to `z`, digits and `-`, 3 to 40 signs. The first who takes it keeps it.

One entry for each pull request. At most five open ones for you at a time.

**A gift is exactly one commit on top of `main`.** It adds plain files to your one folder and changes nothing else: no links, no programs, no second folder. Its message is plain text, at most 1000 signs. Everything in a commit stays in our history, so a second one is not taken, also not for a mend. [Mend it in the same commit](../CONTRIBUTING.md#mend-it) instead. A gift of any other shape is not merged, and we don't write to you about it. Don't merge `main` into your branch and leave the button **Update branch** alone: nobody else touches your folder, so nothing gets old.

**CC0:** anybody may use it for anything and need not name you. It can't be taken back. We suggest this.

**CC BY:** anybody may use it for anything and has to name you.

Your gift is read, and then the owner of this repo approves it themselves. That can take a while. A merged pull request puts the files in this repo. That is not a listing. Two readers then look at exactly those files, and a maintainer decides where they aren't sure. We promise no time and no yes.

Fields and limits: [docs/entry.md](entry.md). What we take and don't: [docs/rules.md](rules.md). `maker` is your GitHub name, without `@`.

The four ticks of the pull request: you may give it, `from` names others, the licence can't be taken back, and the AI field is true.

One more is up to you: to be named in [ORC BLOOD's repo](https://github.com/TheOrcDev/orc-blood) too. Once your thing is listed, a commit there has you as its author, and from its next version on GitHub counts you as a contributor. To see it on your own profile as well, GitHub also asks that you have forked that repo or opened an issue or a pull request in it.

**Look before your first commit.** A gift with a commit that shows another mail address waits. We don't merge it and make no commit of our own from it. That goes for an address in a message too, such as in `Signed-off-by`, in `entry.json`, and in the name of a file.

**Don't sign the commit.** That goes for any signature but the one that GitHub itself makes in the browser.

**Save without metadata before your first commit.** A picture, a sound or a model holds only what shows or plays it: no comment, no camera data, no tag with a title or a name, no colour profile, no copyright line. We don't read such words, so we can't know whether they hold an address. A gift with a file like that is not merged, and we don't write to you about it. So look yourself:

- **With Node:** `node tools/check.mjs things/ID` names each file that carries more, and `node tools/check.mjs --clean things/ID` takes most of it out. Run the check again afterwards: a picture inside a model isn't cleaned, so save that one without metadata and export the model again.
- **Pictures by hand:** export as PNG or JPEG in sRGB, not as WebP, since our check can't tell where the points of a WebP end, and switch off metadata, comments and the colour profile. Most programs have a box for each in the window of the export. `--clean` takes a colour profile out too, and the colours can shift if the picture wasn't in sRGB.
- **Sounds by hand:** export as WAV, 16-bit PCM, and leave title, artist and comments empty.
- **Models by hand:** when you export, leave the copyright field empty and custom properties off. Names of parts are `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`, at most 64 signs.

Automatic comments may appear under your pull request, from the service that builds the page for example. They need no answer.
