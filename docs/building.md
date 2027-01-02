# Rules for building here

For those who change the tools, the page or the guides.

- Change only the files your issue names. Others work on the rest at the same time
- Node 22 alone: no packages from npm, no workflow files, nothing from other addresses in the page
- Tests make their own files in code and remove them again. Don't commit made-up entries to `things/`
- Nothing fails in silence. A message says what is wrong, where, and what to do. "Pass" stands only for what was really looked at
- The same input gives the same output: no date and no chance in what a tool writes
- Plain, short English. A comment says why, not what
- Commit with GitHub's hidden address: `git config user.email NUMBER+NAME@users.noreply.github.com`
- No keys, no mail addresses and no folders of your computer in files or messages. What was in a commit once stays in its history
- Open pull requests as drafts, one issue each. Say what you tested and what you didn't
