# How to give something

A model, a picture, a sound or music that you made. You need a GitHub account, Git and Node 22 or newer. You install nothing else, and you need no game engine. Without Git: [in the browser](#in-the-browser).

## The short way

**1. Hide your mail address.** On GitHub open Settings → Emails, switch on **Keep my email addresses private**, and copy the address there that ends with `users.noreply.github.com`. Every commit shows its address to everybody, for good.

**2. Fork this repo** on GitHub, then clone your fork. `ID` is the name of your thing: `a` to `z`, digits and `-`, such as `mossy-boulder`.

```sh
git clone --depth=1 https://github.com/YOUR-NAME/blood-resources.git
cd blood-resources
git config user.name YOUR-NAME
git config user.email HIDDEN-ADDRESS
git checkout -b ID
mkdir things/ID
```

**3. Put three things into `things/ID`:** your file, an `entry.json` like [this one](docs/entry.md), and for a model or a picture a `preview.png` or `preview.jpg`. [Any picture of it will do](docs/preview.md): four wide to three high, 640 to 1280 wide. `entry.json` names the licence too. We suggest CC0: anybody may use your thing for anything, and you can't take that back.

**4. Check it, then commit.** The check names what is wrong and how to mend it, also in the name and the address that Git knows of you. Go on when it says `all well`.

```sh
node tools/check.mjs things/ID
node docs/names.mjs things/ID        # a model: the names in it that everybody will see
```

```sh
git add things/ID
git commit -m "Add ID"
```

Does your Git sign commits by itself? Then type `git commit --no-gpg-sign -m "Add ID"` instead: a signature can show the address of your key, so a signed gift waits.

**5. Send it.** What was pushed once, everybody can see. So this reads your commit first, and pushes only if it can say `READY`.

```sh
node tools/check.mjs --ready things/ID && git push --no-follow-tags -u origin HEAD
```

**6. Open the pull request:** on the page of your fork click **Compare & pull request**, tick the first four boxes, open the menu on the green button and pick **Create draft pull request**.

**You cloned this repo and not your fork?** Keep the clone. Fork on GitHub, type `git remote add fork https://github.com/YOUR-NAME/blood-resources.git`, and write `fork` instead of `origin` wherever you push.

**The check found files with more in them than what shows or plays?** `node tools/check.mjs --clean things/ID` takes most of it out. **It found something in your commit?** [Mend it](#mend-it) before you push.

## Before you give

`ID` is the folder's name: `a` to `z`, digits and `-`, 3 to 40 signs. The first who takes it keeps it.

One entry for each pull request. At most five open ones for you at a time.

**A gift is exactly one commit on top of `main`.** It adds plain files to your one folder and changes nothing else: no links, no programs, no second folder. Its message is plain text, at most 1000 signs. Everything in a commit stays in our history, so a second one is not taken, also not for a mend. [Mend it in the same commit](#mend-it) instead. A gift of any other shape is not merged, and we don't write to you about it. Don't merge `main` into your branch and leave the button **Update branch** alone: nobody else touches your folder, so nothing gets old.

**CC0:** anybody may use it for anything and need not name you. It can't be taken back. We suggest this.

**CC BY:** anybody may use it for anything and has to name you.

Your gift is read, and then the owner of this repo approves it themselves. That can take a while. A merged pull request puts the files in this repo. That is not a listing. Two readers then look at exactly those files, and a maintainer decides where they aren't sure. We promise no time and no yes.

Fields and limits: [docs/entry.md](docs/entry.md). What we take and don't: [docs/rules.md](docs/rules.md). `maker` is your GitHub name, without `@`.

The four ticks of the pull request: you may give it, `from` names others, the licence can't be taken back, and the AI field is true.

One more is up to you: to be named in [ORC BLOOD's repo](https://github.com/TheOrcDev/orc-blood) too. Once your thing is listed, a commit there has you as its author, and from its next version on GitHub counts you as a contributor. To see it on your own profile as well, GitHub also asks that you have forked that repo or opened an issue or a pull request in it.

**Look before your first commit.** A gift with a commit that shows another mail address waits. We don't merge it and make no commit of our own from it. That goes for an address in a message too, such as in `Signed-off-by`, in `entry.json`, and in the name of a file.

**Don't sign the commit.** That goes for any signature but the one that GitHub itself makes in the browser.

**Save without metadata before your first commit.** A picture, a sound or a model holds only what shows or plays it: no comment, no camera data, no tag with a title or a name, no colour profile, no copyright line. We don't read such words, so we can't know whether they hold an address. A gift with a file like that is not merged, and we don't write to you about it. So look yourself:

- **With Node:** `node tools/check.mjs things/ID` names each file that carries more, and `node tools/check.mjs --clean things/ID` takes most of it out. Run the check again afterwards: a picture inside a model isn't cleaned, so save that one without metadata and export the model again.
- **Pictures by hand:** export as PNG or JPEG in sRGB, not as WebP, since our check can't tell where the points of a WebP end, and switch off metadata, comments and the colour profile. Most programs have a box for each in the window of the export. `--clean` takes a colour profile out too, and the colours can shift if the picture wasn't in sRGB.
- **Sounds by hand:** export as WAV, 16-bit PCM, and leave title, artist and comments empty.
- **Models by hand:** when you export, leave the copyright field empty and custom properties off. Names of parts are `a` to `z`, `A` to `Z`, digits, spaces and `_ . | -`, at most 64 signs.

## In the browser

1. **Hide your mail address** as in step 1 above. GitHub then uses the hidden one by itself. **Fork** this repo.
2. **Make the folder on your computer:** name it `ID`. Write `entry.json` into it, from the sample in [docs/entry.md](docs/entry.md), and put the thing itself there. For a model or a picture, add `preview.jpg` (or `.png`): four wide to three high, 640 to 1280 wide. [Any picture of it will do](docs/preview.md).
3. **Upload all of it at once:** on your fork open `things/`, Add file → Upload files, and drag the whole folder `ID` into the page. Each name in the list has to begin with `ID/`. Pick **Create a new branch for this commit** and commit. That is your one commit.
4. Open a pull request to `main`. Open the menu on the green button and pick **Create draft pull request**. Tick the first four boxes, and the last if you like.

If you can't run the check, save your files without metadata as above and say so in the pull request. A maintainer runs it.

## Mend it

After a review, or if you have more than one commit, change the files in `things/ID` and put everything into one commit again:

```sh
git add things/ID
git reset --soft "$(git merge-base origin/main HEAD)"
git commit -m "Add ID"
node tools/check.mjs --ready things/ID && git push --no-follow-tags --force origin HEAD   # replaces the old commit in your own pull request
```

In the browser that can't be done. Upload the whole folder once more, from `main` and to another new branch, open a new pull request and close the old one.

## For agents

Ask your human how it was made, which licence they want and whether they want to be named. Guess none of it. Read [AGENTS.md](AGENTS.md).

Automatic comments may appear under your pull request, from the service that builds the page for example. They need no answer.

## Take something down

Open a **Take something down** issue. It asks what and why. Everybody can read it. The other way stands in [docs/rules.md](docs/rules.md).
