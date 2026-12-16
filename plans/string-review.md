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

`strings:record` runs the scenario tests with `STRINGS_RECORD_DIR` set, which makes the bot
keep each text it sends as its tree. A Text or a Plain stays a tree until the framework
puts it into what it sends Discord (`src/bot/framework/text-tree.ts`): a catalog's text keeps
its key (an `entry`), each template its own text and its values (a `piece`). Where a field
of a request is rendered (`plainField`, `markdownField` in `wire-text.ts`), its tree goes
beside it, out of the JSON; the REST client writes the trees of each request to
`trees-<pid>.jsonl` and names them in a header (`src/transport/text-trees.ts`), and the fake
Discord records what it was sent with that name (`sim/fake-discord/record.ts`), all to
`built/strings-recorded/` with the strings as they were then. Nothing is sent differently,
so the tests pass as they do without it.

`scripts/strings/contexts.mts` keeps each distinct thing sent once, with the tree of each
text in it (for a message, from the send or edit that last sent that field).
`scripts/strings/trees.mts` gives each piece its string: the one of its entry's key (or a
function or value of that area's strings file) whose text is the template's own text. So
the trees say exactly which string each part of a text is, a value's too.

`strings:record` lists words it sent that no string gave: users' text, and text the code
built without a catalog, which the review can't show. Those known now:

- durations' units (`src/lib/duration-format.ts`), which are not in a catalog;
- texts kept in a panel's state as strings (`said` of an answered question, a settings
  area's summary), shown again later as text with no tree;
- the help pages and command docs (`src/bot/framework/docs/`), which render docs markup to
  strings: only slash descriptions keep their source (a `rendered` node). To do: keep the
  docs' trees through their rendering.

The review page (`demo/review.ts`, `demo/ui/review/`) lists every string on the left, by
area, in the catalogs' order: the waiting ones, all of them, or the ones no test made the
bot send, with a search of texts and keys. Pick one to edit it. Above the editor are its
key, where it is, the catalog's comments on it and its values. Below are the recorded
messages, forms and command lists that show it, drawn as the demo draws them, with the
string marked and the text being written in its place as you type: the page renders each
recorded tree again with the string written as typed (`demo/ui/review/preview.ts`), so the
values sent stay where the text names them, wherever the string is. The other strings in them are underlined (yellow: waiting,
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
then, and a text without the same values shows the message as recorded.

Commit the catalogs and `strings/approved.txt` together.
