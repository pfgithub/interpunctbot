# DOC1: docs content (report)

Branch `claude/cleanup-DOC1`, 2026-12-11. Command files weren't touched except `src/commands/help.ts`.

## What changed

| commit       | what                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| help.ts      | The pages in `src/commands/help.ts`: the `/help` overview grouped (set up / moderate / have fun) with its own line per topic; a new **Getting started** page (`/help/start`: invite, which permission each feature needs, since the invite only grants View Channels + Send Messages, slash vs text, who can change settings); home, updates, 404, permission and autoban pages and their error replies; `help` description. |
| style guide  | `plans/docs-style.md` (audience, voice, slash-first, summaries = the 100-char slash descriptions, arguments, examples, guide/error pages, before/after); one line in `CLAUDE.md`.                                                                                                                                                                                                                                            |
| sidebar      | `src/docs/sitegen.ts`: "getting started" in the sidebar, topics in the overview's order.                                                                                                                                                                                                                                                                                                                                     |
| docs-content | `plans/docs-content.md`: for every command, by Stage C group, the new summary, description, usage, argument descriptions, 1–3 examples with their real replies (each says which test or code line it's from), common problems, an audit of today's docs, and the group's pages rewritten; plus "hard to document" product issues per group and the proposal for the example check.                                           |

Test changes in the help.ts commit are the new text, on purpose (listed in its message).

The privacy policy and terms of service are unchanged. I found no substantive issue that I could confirm. One to check: the bot's old per-server message log files (from the removed logging feature) are deleted only by `log disable`/`log reset`, not when the bot leaves a server (G11 audit); if any exist in production, the privacy policy's "deleted about 10 minutes later" isn't true for them.

## How each port uses it

Each port copies its group's entries from `plans/docs-content.md` into its command definitions and pages. A final docs pass (DOC2) checks they did. The style guide says how to write anything new.

## Main findings (details and file:line in docs-content.md)

- Wrong today: the `/ticket welcome` option promises `{Mention}`/`{Name}`, which the welcome message doesn't replace; `ticket category` says "must be empty" (check commented out); several hand-written example replies don't match the bot (`purge`, `set prefix`, `slowmode set`, `command remove`, the welcome example runs `messages set goodbye`); the duration units page omits weeks and lists the misspelled `milisecond`; `leaderboard`'s `#`/`%` usage means nothing to the parser; the log command pages describe logging that was removed; `/help/buttons` is titled "Games"; the quickrank setup example `SUB-20 -> SUB-20`.
- Site-wide: `set prefix` and every implicit-route subcommand show as "text command only" (`collectSlashForms` keys them by their last word); libfancy slash commands (`/autodelete`, `/remindme`, `/spoiler`, `/diagnose`, `/autopublish`) aren't linked to docs pages; deprecated/test/owner commands have public pages.
- Product issues (not docs): `/panel edit|send` ignore the panel name; turning fun off breaks the panel editor; battleship is listed but unplayable; the two autodelete forms check different permissions; `set showerrors` only affects text commands; any emoji on a ticket invitation opens a ticket; no way to remove one autoban word, quickrank name or the bot manager role; `viewmsgsource` as text posts publicly; silent failures where `addError` is a no-op (autoban, welcome).
- The recorded `purge` text example captures the progress message, not the final reply (the recorder takes the first bot message).

## Not done

- The "every command has an example" check: proposal in `plans/docs-content.md` (registry-driven unit test in the framework, examples recorded from `docs.examples`, explicit `"none"` exceptions); not built in the old router.
- Category and command pages in other command files: content is in `docs-content.md` for the ports.

## Checks

`npm test`, `npm run lint`, `npm run knip`, `npm run format:check`, `npm run website:build` (examples, pages, link checker) pass on the final commit.
