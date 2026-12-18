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

    A string is an entry, named by its key (`autodelete.rule.sentence`), and is the entry's
    code as written: `"Rules"`, or a function's whole code with every text in it, its `if`s,
    plural forms and lists included. A function or value the strings file defines beside
    its catalog, which entries use (a sentence several entries share), is a string of its
    own: `autodelete@sentenceRest`. Code with no text in it is left out, and so are strings
    that are code: a locale or option given to `pluralsOf`, `toLocaleString` or `Intl`, a
    value compared with `===`, a type.

- **The approvals** are in `strings/approved.txt`, one line per string: its key and the
  approved code. A string is approved while its code is the one approved for its key, its
  tokens compared (`tokensOf`), so formatting it again changes nothing but a changed word
  makes it wait again, showing the code approved before. Only the review page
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
its key and, while recording, what its function was given (an `entry`, its `args`), each
template its own text and its values (a `piece`). Where a field
of a request is rendered (`plainField`, `markdownField` in `wire-text.ts`), its tree goes
beside it, out of the JSON; the REST client writes the trees of each request to
`trees-<pid>.jsonl` and names them in a header (`src/transport/text-trees.ts`), and the fake
Discord records what it was sent with that name (`sim/fake-discord/record.ts`), all to
`built/strings-recorded/` with the strings as they were then. Nothing is sent differently,
so the tests pass as they do without it.

`scripts/strings/contexts.mts` keeps each distinct thing sent once, with the tree of each
text in it (for a message, from the send or edit that last sent that field). The entries in
the trees say exactly which string each part of a text is, a value's too.

The review shows each recorded text as the code is now, not as it was recorded:
`scripts/strings/evaluate.mts` runs each strings file from its TypeScript (with the framework
code it imports) and puts in place of each entry what the entry gives now, called with what
it was given then, its values' entries made again first. An entry that can't be made again
(given something that can't be recorded, such as a Guild, or its key gone) shows as recorded,
and the page says so. A text that had helper calls bound (`bound`) is bound again with what
each call showed then; a new call shows as written.

`strings:record` lists words it sent outside any entry: text the code built without a
catalog, which the review can't show. Those known now:

- durations' units (`src/lib/duration-format.ts`), which are not in a catalog;
- texts kept in a panel's state as strings (`said` of an answered question), shown again
  later as text with no tree. The help panel keeps trees in its state.

The review page (`demo/review.ts`, `demo/ui/review/`) lists every string on the left: the
waiting ones, all of them, the ones no test made the bot send, or the flagged ones, with a
search of their text, code and keys. Each area has a heading (press it to fold the area), and in it each
section of keys (`rule.which` for `autodelete.rule.which.all`) its own smaller one, in the
catalogs' order; the area's own strings come first, then the functions and values beside
its catalog. A row shows the string's text as it shows in its first context, made with the
code as it is now (mentions as names, without markdown's marks), and the last part of its
key; a function or value beside a catalog shows the words of its code.

Pick one to edit its code. Above the editor are its key, where it is, the catalog's
comments on it and the code approved before. Below are the messages, forms, command
lists and other places that show it, drawn as the demo draws them, made again as you type (the server runs
the edited strings file), with the string marked; a function or value beside a catalog
shows the messages of the entries that use it. The other strings in them are underlined
(yellow: waiting, green: approved): click one to edit it, with that message shown first, to
go through a message's strings one after another.

Every context is something the bot really sent, or a page of the website it really made;
nothing is made up. Besides messages, forms, autocomplete choices and slash commands, the
recording has:

- the bot's status, drawn in the member list (`src/bot/activity.ts` records its tree, named
  by its text, since it goes over the gateway);
- an audit log entry's reason, with what the bot did (the request's `reason`, recorded with
  the request's trees);
- a channel the bot made or changed: its name in the channel list, under its category, and
  its topic in its header;
- the website: `strings:record` then runs `--gen-docs` into the recording's `site/` with
  `STRINGS_RECORD_DIR` set (`src/bot/site/record.ts`). Each entry's text is written with a
  mark around it, characters the page's escaping, Markdown and JSON leave alone. Each page
  it wrote (frontmatter title and description, body), the sidebar and top.gg's text is then
  read back: each marked part is its entry again (as the code gave it, a `rendered` node),
  and the part as the page shows it (`shown`). The files are the same as the website build's
  once the marks are taken out. The review draws a page roughly as the website does, and
  shows the page's text until the entry's code is edited, when that entry shows its new
  code's text as it is.

Above each context is what came before it in the same channel (`before`): the user's
message or the slash command they used (`/remindme when:5m`), the bot's message and the
button pressed or option chosen on it, a submitted form, a reaction, a member joining or
leaving. The fake Discord records these from the events it dispatches.

Every string has a recorded context. A new one needs a scenario test that makes the bot send
it, or its text kept as a tree on its way to Discord, and a string nothing can make the bot
send is deleted with the code that would show it: a text made a string with `plainOf`/`markdownOf`
before it is sent loses its entries. `npm run strings:record -- --dir <dir> --missing
<key> <test files>` records some tests into a directory of their own and lists the
entries under `<key>` they don't show, with where each is.

- **Save and approve** (Ctrl+Enter) writes the code into its strings file, approves it, and
  goes to the next string.
- **Save without approving** writes the code into its strings file only.
- **Approve as it is** approves the code unchanged and goes to the next string.
- **Changed** (with `npm run strings:review -- --since <commit>`) lists the strings whose
  code differs from that commit's. Each shows the code then, with why it changed where
  `plans/wording-review.md` says (a line ``- `key`: why``), and **Put back**, which puts
  that code in the editor to save or approve.
- **Next** (Alt+↓) goes to the next string in the list as it shows (`demo/ui/review/order.ts`):
  its filter, search and folded areas.
- **⚑ Flag**, above each example, notes an issue with that example to come back to, such as
  a message whose code needs rework and not only its text. Flags are in `strings/flags.txt`,
  one line per example: the string's key, then the test that showed it, which of the
  string's examples from that test it is, the owner's note and the example's text (JSON).
  An example is known by its test and place rather than its text, so editing the string
  keeps its flags. A flagged example shows before the others; one no longer recorded shows
  above the code, with the test and text it had. Only the review page writes the file, and
  `npm run strings` lists the flags. The list marks a string with a flagged example with ⚑,
  and **Flagged** shows only those.

Saving checks the code first (`scripts/strings/check.mts`, a TypeScript language service):
the strings file must type-check, and the entry must keep its type (what it takes and what
it gives), which the code that uses it relies on. The page shows the same check's errors
after a pause in typing. The saved file is formatted with prettier.

Commit the catalogs and `strings/approved.txt` together, and `strings/flags.txt` with them.
