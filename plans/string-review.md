# String review

The owner reviews every user-facing string in the bot before it deploys. Agents write and
change strings as they like; only the owner approves them.

To do: review the strings, starting with all of them (`npm run strings` lists those waiting).
Help entries (help pages, a command's extended description and examples) aren't covered
yet.

## How it works

- **The strings** are read out of the code by `scripts/strings/extract.mts`: every string
  literal and template under `src/bot` that reads as text a Discord user sees. That covers
  replies, errors, buttons, selects, forms, embeds and slash command and option
  descriptions. A command's `docs.description` counts too, since it is also the slash
  description. Left out:
    - help pages: `docs.ts` files, `docsPage()`, a command's `extendedDescription` and
      `examples`, `src/bot/framework/docs/` and the help catalog;
    - the website generator (`src/bot/site/`);
    - command names, ids, routes, log lines, internal errors (`new Error`), and values the
      code compares against (`=== "too large"`).

    A template's `${…}` parts become `{}`. A string is its text: the same text in two places
    is one string, and changing a word makes a new string that waits for review. A sentence
    built from pieces is several strings, each reviewed on its own.

- **The approvals** are in `strings/approved.txt`, one line per string: id, first file,
  text. Only the review page writes it. Agents don't write to `strings/` (`CLAUDE.md`).
- **The check**: `npm run strings` says how many strings wait, and which, with the approved
  text a changed one most likely replaces. CI runs it on every push and pull request
  (`test.yml`), never failing, and puts the list in the job's summary. The Deploy
  workflow's `strings` job runs `npm run strings -- check`, which fails while any string
  waits, so nothing deploys with an unapproved string. For an urgent fix, run Deploy on
  demand with **allow_unapproved_strings** ticked: the job then lists the waiting strings
  as a warning and lets the deploy go on. A push to `production` can't skip the check.

## Reviewing

```bash
npm run strings:record   # once, and again after the bot's messages change much
npm run strings:review   # then open http://127.0.0.1:4323/
```

`strings:record` runs the scenario tests with a recording fake Discord
(`sim/fake-discord/record.ts`): every message, edit, form, autocomplete answer and command
registration the bot sends goes to `built/strings-recorded/`, with the strings as they were
then. `scripts/strings/contexts.mts` keeps each distinct thing sent once and finds the
strings in it, the same way the page's preview does (`demo/ui/review/preview.ts`).

The review page (`demo/review.ts`, `demo/ui/review/`) lists every string on the left, by
feature: the waiting ones, all of them, or the ones no test made the bot send, with a
search. Pick one to edit it. Below the editor are the recorded messages, forms and command
lists that show it, drawn as the demo draws them, with the string marked and the text being
written in its place as you type. The values sent in its `{}` stay where they were. A
string no test sends shows the code around it instead.

- **Save and approve** (Ctrl+Enter) writes the text into the code, in every place it is,
  approves it, and goes to the next string.
- **Save without approving** writes the text into the code only.
- **Approve as it is** approves the text unchanged and goes to the next string.
- **Next** (Alt+↓) goes to the next string.

A template's text keeps one `{}` per value, in order. A string changed since the recording
is still found in it by the text it had then, which the editor shows.

Commit the code and `strings/approved.txt` together.
