# Give something in the browser

Without Git, and without our check on your computer.

1. **Hide your mail address** as in step 1 of [the short way](../CONTRIBUTING.md). GitHub then uses the hidden one by itself. **Fork** this repo.
2. **Make the folder on your computer:** name it `ID`. Write `entry.json` into it, from the sample in [docs/entry.md](entry.md), and put the thing itself there. For a model or a picture, add `preview.jpg` (or `.png`): four wide to three high, 640 to 1280 wide. [Any picture of it will do](preview.md).
3. **Look at it before you upload, since then everybody can see it.** Look at every picture and listen to every sound yourself: no mail address, no account in the corner of a screenshot. Save your files without metadata as [giving.md](giving.md) says.
4. **Upload all of it at once:** on your fork open `things/`, Add file → Upload files, and drag the whole folder `ID` into the page. Each name in the list has to begin with `ID/`. Pick **Create a new branch for this commit** and commit. That is your one commit.
5. Open a pull request to `main`. Open the menu on the green button and pick **Create draft pull request**. Tick the first four boxes, and the last if you like.

If you can't run the check, say so in the pull request. A maintainer runs it.

To mend it, upload the whole folder once more, from `main` and to another new branch, open a new pull request and close the old one.
