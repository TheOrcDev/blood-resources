# How to give something

1. Make the folder `things/ID/`
2. Write `entry.json`
3. Add a preview if it is a model or a picture
4. Run the check
5. Open a draft pull request

`ID` is the folder's name: `a` to `z`, digits and `-`, 3 to 40 signs. The first who takes it keeps it.

One entry for each pull request. At most five open ones for you at a time.

Each commit changes only your folder and has a message in plain text, at most 1000 signs. Only `entry.json` may change in a later commit. If you change or take away any other file, put everything into one commit again, or open a new pull request: an old file would stay in our history, and nobody checked it. Don't merge `main` into your branch and leave the button **Update branch** alone: nobody else touches your folder, so nothing gets old.

**CC0:** anybody may use it for anything and need not name you. It can't be taken back. We suggest this.

**CC BY:** anybody may use it for anything and has to name you.

Your gift is read, and then the owner of this repo approves it themselves. That can take a while. A merged pull request puts the files in this repo. That is not a listing. Two readers then look at exactly those files, and a maintainer decides where they aren't sure. We promise no time and no yes.

Fields and limits: [docs/entry.md](docs/entry.md). What we take and don't: [docs/rules.md](docs/rules.md). `maker` is your GitHub name, without `@`.

The pull request asks four ticks: you may give it, `from` names others, the licence can't be taken back, and the AI field is true.

Every commit shows an address of yours to everybody, for good. To keep your own one private, switch on **Keep my email addresses private** in GitHub under Settings → Emails before you begin. Uploading in the browser then uses GitHub's hidden address by itself. For Git on your computer, copy that hidden address from the same page: you need it below.

**Look before your first commit.** A gift with a commit that shows another mail address waits. We don't merge it and make no commit of our own from it. That goes for an address in a message too, such as in `Signed-off-by`, in `entry.json`, and in the name of a file.

## In the browser

1. **Fork** this repo.
2. **New folder by its name:** on your fork, Add file → Create new file. Type `things/ID/entry.json`. Paste the sample from [docs/entry.md](docs/entry.md). Commit to a new branch.
3. **Upload:** open `things/ID/`, Add file → Upload files. Put the thing itself there. For a model or a picture, add `preview.jpg` (or `.png` / `.webp`): four wide to three high, 640 to 1280 wide.
4. Open a pull request to `main`. Open the menu on the green button and pick **Create draft pull request**. Tick the four boxes.

If you can't run the check, say so in the pull request. A maintainer runs it.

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

## For agents

Ask your human how it was made and which licence they want. Guess neither. Read [AGENTS.md](AGENTS.md).

Automatic comments may appear under your pull request, from the service that builds the page for example. They need no answer.

## Take something down

Open a **Take something down** issue. It asks what and why. Everybody can read it. The other way stands in [docs/rules.md](docs/rules.md).
