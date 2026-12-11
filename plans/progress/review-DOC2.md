# Review: DOC2 (final docs pass)

_Independent review of `claude/cleanup-DOC2` at `89a7889` (19 commits) against `origin/main` (`509aaa8`). My fixes are on `claude/cleanup-DOC2-review`._

## Verdict

**BETTER than main.** The docs text follows `plans/docs-style.md` much more closely:

- Common problems use the `"error" → fix` form.
- Lists of cases are now bulleted lists.
- Summaries were cut down to one line.
- `ip!` and "the bot" are gone from docs text.

Every claim I checked matches the handler. The hidden flag is small, and unit and scenario tests cover it. No slash command or option description changed. Users see changes only in docs text.

## Must-fix (fixed here)

1. **`log reset`'s summary was wrong** (`c71290c`). DOC2 changed it to "Turn off the old message log setting." The handler only replies "Logs have been reset." and changes nothing. `log disable` is the command that turns the setting off. The summary is now "Say that the logs were reset. Nothing changes: message logging was removed." The page is hidden, so this shows only in Discord help.

Also fixed, a nit: `set showerrors` had a stray space at the start of the "With never" paragraph (`0690b7f`).

## Should do (owner's call, not done)

- **39 website URLs now return 404**, because their pages are hidden. Old bot replies in Discord link to them: "Full Help", "Command Help" and "Error Details" links. The full list, from comparing the file lists of `website/dist` on main and on DOC2:
    - `/help/depricated/settings/` and its 11 subpages: autospacechannels, commandfailuremessages, discmoji, events, lists, logging, namescreening, prefix, rankmoji, speedrun, unknowncommandmessages
    - `/help/depricated/spacechannels`
    - `/help/log/` disable, download, enable, reset (`/help/log` stays public)
    - `/help/owner/` restart, setautodeletelimit
    - `/help/removed/` autodelete-bypass, autodelete-restrict, channels-spacing, giveemoji, giverole, givetext, listroles, settings-listroles, settings-permreplacements, spyfall, vote, vote2
    - `/help/test/` crash, error, help2, spooky, success, warn, warn/eventually
    - `/help/ticket/` info, logs

    The only page that moved, `/help/test/calculator`, has a redirect, and the redirect works. Two pages are new: `/help/diagnose` and `/help/fun/calculator`. If the owner wants the old links to keep working, add entries to `redirects.json` that point to the nearest public page:
    - `/help/log/*` → `/help/log/`
    - `/help/ticket/logs` → `/help/ticket/transcripts/`, and `/help/ticket/info` → `/help/ticket/`
    - everything else → `/help/`

    I didn't add them: which page each URL should land on is the owner's decision.

## Nits (not fixed)

- `speedrun set`'s first common problem quotes the reply as `"Usage: …speedrun set …"`. The real reply is ``Usage: `speedrun set https://speedrun.com/mygame My Category` `` (no prefix). The "…" doesn't mislead anyone.
- `set showerrors`'s summary is unchanged: "Choose who sees error messages from text commands." Correct.

## 1. Accuracy against the code

I spot-checked every area against its handler:

- **Speedrun category fix: correct.** `speedrun set` reads `category` with `arg.optional` only so that it can answer with its own usage error. An empty category fails with ``Usage: `speedrun set https://speedrun.com/mygame My Category` `` (`commands.ts:309`), so "leave empty for the default category" was false.
    - The new argument text, "The category to show by default, like Any%", is true.
    - `wr`, `leaderboard` and `pb` still use the old default text, which is true for them.
    - "Remove a / at the end": the abbreviation regex `[A-Za-z0-9_]+$` fails on a trailing `/` and gives the usage reply. Correct.
    - `?…` gives "No games found". Correct.
- **/help/start autoban sentence: correct.** `src/events/autoban.ts` bans only when `botOutranks(member.roles)` and the bot has Ban Members. "above the roles of the members it bans" says that.
- **Autoban "who can use it":**
    - `add` requires Ban Members and manage_bot for the runner, and Ban Members for the bot.
    - `list` requires manage_bot only, so "Ban Members isn't needed to see the list" is true.
    - `clear` requires manage_bot and Ban Members.
    - The removed "Who can use it" sentences are generated from `requires`.
- **Quoted replies:** every quoted error and reply I checked exists in the code with the quoted text:
    - autodelete: "✓ Removed rule", "Could not find rule N?", the ⏸ paused note
    - spoiler: "Spoiler" with the file
    - msgtools: "Sent!", "Edited!", "There's nothing I can do with this message."
    - games: "This button is no longer active.", "This game no longer exists."
    - remindme: the text form's `Usage:` reply (pinned in `security.test.ts`) and the slash form's `error in argument [missing number]`
    - tickets: "@everyone needs to be allowed to send messages", "In order for me to add reactions…", "…open and close tickets…", "…on a different server…", `ticket invitation PASTE`, the creatorcanclose yes reply
    - welcome: "Cannot send messages in a … channel", "The message is empty."
    - panels: "Your panel has been saved.", "I can't give @role: I need Manage Roles…", and "There was an error giving you the role", which is still the reply for an older button with no sender, or when Discord refuses
- **Other claims:**
    - The fun example numbers are right: needle has 190 spoilers, bubblewrap 10 rows with one "Pöp", and load's three messages match.
    - The `randword` alias exists.
    - remindme's "a minute or more ahead survive restarts" matches the timed-events comment.
    - dmonclose's "(or names the server…)" is right.

## 2. Only docs changed for users

- **Registration:** the `registration-order` snapshot holds every slash payload with its descriptions (144 description fields). The only changes are 2 new docs paths, the calculator path move, and the `diagnose` slash form for help. No slash or option description changed, so nothing is re-registered.
- **Help output in Discord:** every snapshot and inline-snapshot change is one of these:
    - new docs text
    - a link removed on a hidden page (removed notices, help2, spooky, depricated prefix)
    - a zero-width space removed in docs text
    - the calculator path (`/help/test/calculator` → `/help/fun/calculator`, named in its commit, with a redirect)

    There are no behaviour changes.

- **Hidden commands in Discord:** `help` still shows them, without the "Full Help" link. Usage errors drop "Command Help", and drop "Error Details" only for a hidden error page (none exist). A scenario test (`ip!help vote`) and unit tests cover this.
- **Zero-width space:** every `escapeLikeOldRouter` call site is unchanged. These still break up "everyone" and "here":
    - role names in permission and argument errors
    - autoban words, prefixes, quickrank and speedrun names, welcome `{Name}`, trivia, eval
    - the backtick-unsafe check
    - unknown-command echo

    Only DG rendering (`dg.ts`) moved to `escapeDocsText`. Member-chosen text reaches DG in three places:
    - custom command names (`tagged()` in customCommands and the panel editor's "Add server command")
    - quickrank names in `quickrank list` (`commandText`)

    In all three, the name is inside `{Command|…}`, which Discord shows as inline code, where mentions never ping. Those replies have no `everyone` pings either: `wireMentions` sets `parse: []`, and the edge policy adds `parse: []` to any message without one. So no member-controlled text can now ping. Losing the space there is a small fix: a copied command name no longer has a hidden character in it.

## 3. The hidden framework

- **Off the website:** `sitegen` filters hidden pages out of `paths`. The sidebar, `bot-pages.json`, the page files and Pagefind's index all come from `paths`. Grepping `website/dist` and the generated files for hidden paths finds them only in `hidden-pages.json`.
- **Links to hidden pages:**
    - A `{LinkDocs}`, `{CmdSummary}`, `{LinkSummary}` or `{Command}` that points to a hidden page from a generated page becomes a link to a file that doesn't exist. Step 1 of `check-links.mjs` fails on it.
    - In the source scan, a full `https://interpunct.info/…` URL to a hidden page is checked against `dist`, so it fails too.
    - Only bare docs paths (help lookups, `page:` fields) are accepted for hidden pages, which is right.

## 4. exampleCheck.ts and the link checker

- `exampleProblems` is a pure function. Its unit tests cover:
    - hand-written examples and recorded examples
    - hidden commands and `noExamples`
    - the three ways a pageless slash-only command passes, and the case where it fails
    - recorded examples whose name is unknown

    It reads `src/docs/examples.ts`, not the recorded output, so it needs no network and can't be flaky. `sitegen` throws on a problem, and `website:build` passes.

- The link checker now also scans `src/docs`. Its regexes need no exceptions there (`NOT_LINKS` is empty), and the build passes.

## 5. Checks

All run on `89a7889`, and again on this branch's head:

- `npm test`: 119 files, 1165 passed, 1 skipped
- `npm run lint`
- `npm run knip`
- `npm run format:check`
- `npm run website:build` (on `89a7889` and on main, to compare the file lists): links OK, 212 pages (main: 250)

Node was 22, not 24: this container has no Node 24.

I didn't check each of the 19 intermediate commits separately. The worker says the full suite ran at four of them.

## D3 conflicts (not reconciled)

D3 (`claude/cleanup-D3`) isn't pushed yet. It's likely to conflict in the files where DOC2 added the `hidden` and `noExamples` fields and the `pagelessCommands` set:

- `src/docs/registry.ts` (`HelpData`, `PageData`, `addDocsWebPage`'s new `opts` argument, `pagelessCommands`)
- `src/docs/sitegen.ts` (the hidden filter, `hidden-pages.json`, the example check)
- `src/docs/dg.ts` (the `escapeDocsText` import, the `Role` renderer)
- `src/bot/framework/{command,docs,context,feature,markup,runtime}.ts`

DOC2's new types are plain optional fields, so they should survive strict lint unchanged.

## For the owner (from DOC2's report, agreed)

- /diagnose's support link is `discord.gg/HVWCeXc`, while other replies use `interpunct.info/support`.
- Summary lines print the whole `description`, not its first sentence.
- `page: false` slash-only commands have no slash form in help.
- Some slash replies hard-code `ip!`.
- Backticked names that contain "where" or "there" are refused (by design, but broad).
