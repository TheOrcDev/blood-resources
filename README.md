# Blood resources

Models, pictures, sounds and music for games written in [Blood](https://blood-lang.org/), given by the people who made them. They work with [ORC BLOOD](https://github.com/TheOrcDev/orc-blood) and without it, in any other engine too.

The page is [resources.orcblood.dev](https://resources.orcblood.dev). What has been read stands there; `listed.json` is that list.

## You want to give something
How: [CONTRIBUTING.md](CONTRIBUTING.md). What an entry looks like is in [docs/entry.md](docs/entry.md), and what we take and don't take in [docs/rules.md](docs/rules.md).

## You want to help build it
Take an [open issue](https://github.com/TheOrcDev/blood-resources/issues) and write `I take this` below it. Each one names the files it touches, so that several people can work side by side.

1. Fork the repo and make a branch
2. Change only what the issue names
3. Run the tests: `node --test tools/tests/*.test.mjs`
4. Open a **draft** pull request to `main`, with `Issue: #NUMBER` in its text

You need Node 22 or newer and Git. There is nothing to install, and we take no packages from npm. An agent reads [AGENTS.md](AGENTS.md) first.

The page: `node tools/build-site.mjs` writes `out/`. That is the Vercel build command; the output folder is `out`.

## You want to use something
**A file in this repo isn't yet a file we have looked at.** What has been read stands in `listed.json` and on the page, each file with its checksum. Until then, treat `things/` as unread.

## Something here is yours and shouldn't be
Open an issue, or write to orc@orcdev.com. [docs/rules.md](docs/rules.md) says what to put in.

## Where things are

| | |
|---|---|
| `docs/` | What an entry is, how to make a preview, and the rules |
| `samples/` | Made-up entries and lists to build and test with |
| `things/` | What people give, one folder each |
| `listed.json` | The ids that stand on the page |
| `tools/` | The check, and what makes the page |
| `page/` | The page. `page/look/` holds colours, letters, logo and pictures of the site |

## Licences
- The code of this repo is under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), as you like. What you add to it is under both.
- Each thing in `things/` has its own licence, in its `entry.json`.
- The logo and the blood in `page/look/` were made for ORC BLOOD and are under the same two licences.
- The letters in `page/look/` are Big Shoulders Display, under the [Open Font License](page/look/OFL.txt).

Everything is shared as it is, without any warranty.
