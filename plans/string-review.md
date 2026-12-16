# String review

The owner reviews every string of the bot's catalogs before it deploys. Agents write and
change strings as they like; only the owner approves them.

To do: review the strings, starting with all of them (`npm run strings` lists those waiting).

## How it works

- **The strings** are read out of the English catalogs by `scripts/strings/catalog.mts`:
  `src/bot/catalogs.ts` names the areas, and each area's `strings.en.ts` has its entries
  (`plans/framework.md` 2.17). Since every text a user sees comes from a catalog, that is all
  of them: replies, errors, buttons, forms, embeds, slash descriptions, help pages and the
  website.

    A string is one text in an entry, named by the entry's key: `autodelete.rule.sentence`.
    An entry with several texts (a function with an `if`, plural forms, a list of examples)
    has one string for each, numbered in the order of the code: `fun.dice.rolled#2`. A
    function or value the strings file defines beside its catalog, which entries use (a
    sentence several entries share), is a string of its own: `autodelete@sentenceRest`.
    Strings that are code are left out: a locale or option given to `pluralsOf`,
    `toLocaleString` or `Intl`, a value compared with `===`, a type.

    A template's values show as `${name}`, named by their code (`${channel}`, `${s.which}`),
    or `${…}` when the code is long or has text of its own (a nested md`…`, which is a
    string of its own).

- **The approvals** are in `strings/approved.txt`, one line per string: its key and the
  approved text. A string is approved while its text is the one approved for its key: a
  changed word makes it wait again, showing the text approved before. Only the review page
  writes the file. Agents don't write to `strings/` (`CLAUDE.md`).
- **The check**: `npm run strings` says how many strings wait, and which. CI runs it on
  every push and pull request (`test.yml`), never failing, and puts the list in the job's
  summary. The Deploy workflow's `strings` job runs `npm run strings -- check`, which fails
  while any string waits, so nothing deploys with an unapproved string. For an urgent fix,
  run Deploy on demand with **allow_unapproved_strings** ticked: the job then lists the
  waiting strings as a warning and lets the deploy go on. A push to `production` can't skip
  the check.

## Reviewing

```bash
npm run strings:record   # once, and again after the bot's messages change much
npm run strings:review   # then open http://127.0.0.1:4323/
```

`strings:record` builds the bot with each catalog string marked
(`scripts/strings/marked-build.mts`): a compiler transform wraps every string literal and
template of the catalogs in invisible characters that carry its number
(`sim/string-marks.ts`). A template's marks go inside its text, so a string used in another's
value is marked inside it. It runs the scenario tests against that build. The fake Discord
takes the marks out of what it is sent, so the tests see plain text, and records what it was
sent with them (`sim/fake-discord/record.ts`) to `built/strings-recorded/`, with the strings
as they were then. Then it builds the bot again without them.
`scripts/strings/contexts.mts` keeps each distinct thing sent once, and the marks say
exactly which string each part of it is.

A few tests fail against the marked build, and that's expected: their snapshots of command
registrations and help pages differ, and text near Discord's length limits is cut sooner.
Code that changes a string (cuts it, changes its case) can lose its end mark; the string then
runs to the end of the text, and `strings:record` says how many.

The review page (`demo/review.ts`, `demo/ui/review/`) lists every string on the left, by
area, in the catalogs' order: the waiting ones, all of them, or the ones no test made the
bot send, with a search of texts and keys. Pick one to edit it. Above the editor are its
key, where it is, the catalog's comments on it and its values. Below are the recorded
messages, forms and command lists that show it, drawn as the demo draws them, with the
string marked and the text being written in its place as you type. The values sent stay
where the text names them. The other strings in them are underlined (yellow: waiting,
green: approved): click one to edit it, with that message shown first, to go through a
message's strings one after another. A string no test sends shows the code around it
instead.

- **Save and approve** (Ctrl+Enter) writes the text into the catalog, approves it, and goes
  to the next string.
- **Save without approving** writes the text into the catalog only.
- **Approve as it is** approves the text unchanged and goes to the next string.
- **Next** (Alt+↓) goes to the next string.

A template's text keeps each of its values once, as `${name}`, in any order. A string
changed since the recording is found in it by its key; the editor shows the text it had
then.

Commit the catalogs and `strings/approved.txt` together.
