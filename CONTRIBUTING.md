# How to give something

A model, a picture, a sound or music that you made. You need a GitHub account, Git and Node 22 or newer, nothing else, and no game engine. Without Git: [in the browser](docs/in-the-browser.md).

You have to read this page and [docs/entry.md](docs/entry.md). The rest is for looking up.

**1. Hide your mail address.** On GitHub open Settings → Emails, switch on **Keep my email addresses private**, and copy the address there that ends with `users.noreply.github.com`. Every commit shows its address to everybody, for good.

**2. Fork this repo** on GitHub, then clone your fork. `ID` is the name of your thing, such as `mossy-boulder`.

```sh
git clone --depth=1 https://github.com/YOUR-NAME/blood-resources.git
cd blood-resources
git config user.name YOUR-NAME
git config user.email HIDDEN-ADDRESS
git checkout -b ID
mkdir things/ID
```

Did you clone this repo and not your fork? Keep it, type `git remote add fork https://github.com/YOUR-NAME/blood-resources.git`, and write `fork` instead of `origin` where you push.

**3. Put your thing into `things/ID`**, with an `entry.json` as [docs/entry.md](docs/entry.md) shows it.

- **A model** is a `.glb`, at most 4 MB and 200,000 triangles: in metres, its foot at 0, its front to -z
- **A model or a picture needs a preview:** `preview.jpg` or `preview.png`, four wide to three high, 640 to 1280 wide, **at most 300 KB**. Any picture of it will do, made with whatever you like. A JPEG is smaller
- **Save without metadata:** no comments, no camera data, no tags, no colour profile
- **Licence:** we suggest CC0. Anybody may then use it for anything, and you can't take that back

**4. Check it, then commit.** **Look at every picture and listen to every sound yourself first.** The check reads no words in a picture and hears none in a sound, so it can miss an address there, such as your account in the corner of a screenshot.

The check says what is wrong and how to mend it, also in the name and the address that Git knows of you. Go on when it says `all well`.

```sh
node tools/check.mjs things/ID
node docs/names.mjs things/ID        # a model: the names in it that everybody will see
```

```sh
git add things/ID
git commit -m "Add ID"
```

Too much in a file? `node tools/check.mjs --clean things/ID` takes most of it out. Does your Git sign commits by itself? Then type `git commit --no-gpg-sign -m "Add ID"`: a signature can show your address, so a signed gift waits.

**5. Send it.** This reads your commit first, and pushes only if it can say `READY`.

**Never push around this check.** What was pushed once, everybody can see. A gift with a commit that shows another mail address waits. We don't merge it and make no commit of our own from it. It stays on hold until the owner of this repo decides, also after a clean new commit or in a new pull request, and we don't write to you about it. Please don't take that as a word against you or your work.

```sh
node tools/check.mjs --ready things/ID && git push --no-follow-tags -u origin HEAD
```

GitHub asks for a login here, and your password doesn't work for it. The easiest way is GitHub's own program `gh`: type `gh auth login` once before, and say yes when it asks about Git.

**6. Open the pull request:** on the page of your fork click **Compare & pull request**, tick the first four boxes, open the menu on the green button and pick **Create draft pull request**.

Then it is read, and the owner approves it themselves. That can take a while, and we promise no time and no yes. Once it is merged, two readers look at it again before it stands on the page.

## Mend it

A gift is exactly one commit on top of `main`, with one folder in it. So after a review, or if you have more than one commit, change the files and make one commit again:

```sh
git add things/ID
git reset --soft "$(git merge-base origin/main HEAD)"
git commit -m "Add ID"
node tools/check.mjs --ready things/ID && git push --no-follow-tags --force origin HEAD   # replaces the old commit in your own pull request
```

Don't merge `main` into your branch, and leave the button **Update branch** alone.

## To look up

- [More about giving](docs/giving.md): the licences, the ticks, being named in ORC BLOOD's repo, how to save without metadata by hand
- [Limits](docs/limits.md) of files and fields, and [how to make a good preview](docs/preview.md)
- [What we take and what we don't](docs/rules.md)
- **Take something down:** open a **Take something down** issue. The other way stands in [docs/rules.md](docs/rules.md)
