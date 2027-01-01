# How to give something

1. Make the folder `things/ID/`
2. Write `entry.json`
3. Add a preview if it is a model or a picture: [how to make one](docs/preview.md)
4. Run the check
5. Open a draft pull request

`ID` is the folder's name: `a` to `z`, digits and `-`, 3 to 40 signs. The first who takes it keeps it.

One entry for each pull request. At most five open ones for you at a time.

**A gift is exactly one commit on top of `main`.** It adds plain files to your one folder and changes nothing else: no links, no programs, no second folder. Its message is plain text, at most 1000 signs. Everything in a commit stays in our history, so a second one is not taken, also not for a mend. [Mend it in the same commit](#mend-it) instead. A gift of any other shape is not merged, and we don't write to you about it. Don't merge `main` into your branch and leave the button **Update branch** alone: nobody else touches your folder, so nothing gets old.

**CC0:** anybody may use it for anything and need not name you. It can't be taken back. We suggest this.

**CC BY:** anybody may use it for anything and has to name you.

Your gift is read, and then the owner of this repo approves it themselves. That can take a while. A merged pull request puts the files in this repo. That is not a listing. Two readers then look at exactly those files, and a maintainer decides where they aren't sure. We promise no time and no yes.

Fields and limits: [docs/entry.md](docs/entry.md). What we take and don't: [docs/rules.md](docs/rules.md). `maker` is your GitHub name, without `@`.

The pull request asks four ticks: you may give it, `from` names others, the licence can't be taken back, and the AI field is true.

One more is up to you: to be named in [ORC BLOOD's repo](https://github.com/TheOrcDev/orc-blood) too. Once your thing is listed, a commit there has you as its author, and from its next version on GitHub counts you as a contributor. To see it on your own profile as well, GitHub also asks that you have forked that repo or opened an issue or a pull request in it.

Every commit shows an address of yours to everybody, for good. To keep your own one private, switch on **Keep my email addresses private** in GitHub under Settings → Emails before you begin. Uploading in the browser then uses GitHub's hidden address by itself. For Git on your computer, copy that hidden address from the same page: you need it below.

**Look before your first commit.** A gift with a commit that shows another mail address waits. We don't merge it and make no commit of our own from it. That goes for an address in a message too, such as in `Signed-off-by`, in `entry.json`, and in the name of a file.

**Save without metadata before your first commit.** A picture, a sound or a model holds only what shows or plays it: no comment, no camera data, no tag with a title or a name, no colour profile, no copyright line. We don't read such words, so we can't know whether they hold an address. A gift with a file like that is not merged, and we don't write to you about it. So look yourself:

- **With Node:** `node tools/check.mjs things/ID` names each file that carries more, and `node tools/check.mjs --clean things/ID` takes most of it out. Run the check again afterwards: a picture inside a model isn't cleaned, so save that one without metadata and export the model again.
- **Pictures by hand:** export as PNG or JPEG in sRGB, not as WebP, since our check can't tell where the points of a WebP end, and switch off metadata, comments and the colour profile. Most programs have a box for each in the window of the export. `--clean` takes a colour profile out too, and the colours can shift if the picture wasn't in sRGB.
- **Sounds by hand:** export as WAV, 16-bit PCM, and leave title, artist and comments empty.
- **Models by hand:** when you export, leave the copyright field empty and custom properties off. Names of parts are `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`, at most 64 signs.

## In the browser

1. **Fork** this repo.
2. **Make the folder on your computer:** name it `ID`. Write `entry.json` into it, from the sample in [docs/entry.md](docs/entry.md), and put the thing itself there. For a model or a picture, add `preview.jpg` (or `.png`): four wide to three high, 640 to 1280 wide. [docs/preview.md](docs/preview.md) shows how to make one.
3. **Upload all of it at once:** on your fork open `things/`, Add file → Upload files, and drag the whole folder `ID` into the page. Each name in the list has to begin with `ID/`. Pick **Create a new branch for this commit** and commit. That is your one commit.
4. Open a pull request to `main`. Open the menu on the green button and pick **Create draft pull request**. Tick the first four boxes, and the last if you like.

If you can't run the check, save your files without metadata as above and say so in the pull request. A maintainer runs it.

## With Git

Fork, then clone only what you need. You need Node 22 or newer. There is nothing to install.

```sh
git clone --depth=1 --filter=blob:none --sparse https://github.com/YOUR-NAME/blood-resources.git
cd blood-resources
git config user.email HIDDEN-ADDRESS        # for this clone only, see above
git sparse-checkout set things tools docs   # the clone has only the files at the top
git checkout -b ID
mkdir things/ID
```

Write `things/ID/entry.json`. Put the files in that folder. For a model or a picture, add a preview as above.

```sh
node tools/check.mjs things/ID
node tools/check.mjs --clean things/ID
git config user.email                       # this address everybody will see: is it the hidden one?
git add things/ID
git commit -m "Add ID"
git push -u origin ID
```

Then open a **draft** pull request to `main`. If you can't run the check, say so there. A maintainer runs it.

## Mend it

After a review, or if you have more than one commit, change the files in `things/ID` and put everything into one commit again:

```sh
git add things/ID
git reset --soft "$(git merge-base origin/main HEAD)"
git commit -m "Add ID"
git push --force origin ID                  # replaces the old commit in your own pull request
```

In the browser that can't be done. Upload the whole folder once more, from `main` and to another new branch, open a new pull request and close the old one.

## For agents

Ask your human how it was made, which licence they want and whether they want to be named. Guess none of it. Read [AGENTS.md](AGENTS.md).

Automatic comments may appear under your pull request, from the service that builds the page for example. They need no answer.

## Take something down

Open a **Take something down** issue. It asks what and why. Everybody can read it. The other way stands in [docs/rules.md](docs/rules.md).
