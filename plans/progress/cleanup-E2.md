# Cleanup E2: owner decisions (support link, Discord's limits, ip!stats, members, LICENSE, Windows, lockfile)

Branch `claude/cleanup-E2`, cut from `main` at `fc9ce9d`. Seven owner decisions, one or a few commits each.

## Commits

| commit    | item | what                                                                                                                          |
| --------- | ---- | ----------------------------------------------------------------------------------------------------------------------------- |
| `91b28f3` | 5    | LICENSE: copyright 2018-2026                                                                                                  |
| `ca74bd0` | 1    | Support links: `https://interpunct.info/support` everywhere                                                                   |
| `9027ec9` | 3    | ip!stats: "Serving about N users" is the sum of every guild's member count                                                    |
| `d95e574` | 4    | Drop the active-user map: the bot keeps no per-user data any more                                                             |
| `bd7d557` | 6    | Edge sockets: named pipes on Windows                                                                                          |
| `45e150a` | 6    | npm scripts without inline env vars (`scripts/vitest-with-env.mjs`); README: "Preview the docs"                               |
| `22abc06` | 7    | `engines.npm >=11.11.0`; README: install with `npm ci`                                                                        |
| `e94cf18` | 2b   | Tests: the fake refuses what Discord refuses for lengths; KNOWN BUG pins for what users hit                                   |
| `e4dffdc` | 2b   | Framework: outgoing messages stay within Discord's limits (split, cut)                                                        |
| `8e4b0d2` | 2b   | Use `truncate()` for the existing label and description cuts                                                                  |
| `1a31c0e` | 2c   | Tests: pin the Invalid Form Body retry                                                                                        |
| `397b8b5` | 2c   | SlashCommandManager: drop the Invalid Form Body retry                                                                         |
| `0bfce7a` | —    | Plans: `assets/emojis/emoji.png` stays; the "ask the owner" notes about it are gone (R1 and D4.4 reports; none in cleanup.md) |

No file moves.

## 1. Support link

`/diagnose` (text and docs example) and the autodelete/autopublish limit errors now link `https://interpunct.info/support`. Each keeps its style: `<…>` where it suppressed the embed, bare where it didn't (the slash autodelete error and autopublish were bare). Every other message, docs page and the website already used it. `website/redirects.json` still sends `/support` to the invite (`discord.gg/e7BmyqD`). The two old invites appear nowhere else outside `plans/`. Tests and the wire snapshot change only in the URL. `website/dist` changes only in `/help/diagnose/` (and the Pagefind index).

## 2. Outgoing messages and Discord's limits

### a. Audit: which limits are enforced, and where

Before this task, the framework checked structure, not lengths. The fake checked even less, so every length overflow passed the tests and would only fail against Discord.

| limit                                                                                     | before                                                                                                            | now                                                                                                                   |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| content ≤ 2000                                                                            | text replies split at newlines; one line over 2000 threw `SPLIT_MAX_LEN`; interaction replies and sends unchecked | text and slash replies split at newlines, long lines cut into 2000-character pieces; `wireMessage` cuts anything else |
| embeds: title 256, description 4096, footer 2048, author 256, field name 256 / value 1024 | threw (`embed.ts`)                                                                                                | cut (ending in "…")                                                                                                   |
| embeds: ≤ 10, ≤ 25 fields, 6000 in all                                                    | threw                                                                                                             | still throw (code decides those; no user text reaches 6000: a quote list's longest is 4096 + 256)                     |
| ≤ 5 rows; ≤ 5 buttons or one select per row                                               | threw (`message.ts` `wireMessage`, `layout.ts`)                                                                   | unchanged                                                                                                             |
| button label ≤ 80                                                                         | not checked; the panel editor and the game boards cut their own                                                   | `wireComponent` cuts every label                                                                                      |
| custom_id ≤ 100                                                                           | threw (`checkCustomId`, with the `#n#` prefix)                                                                    | unchanged; no user text is in a custom_id (the panel editor uses indexes)                                             |
| select: 25 options, 100 per option field, placeholder 150                                 | threw (`message.ts`)                                                                                              | unchanged; quickrank's options are role names (≤ 100) and `slice(0, 25)`                                              |
| select min/max values                                                                     | not checked                                                                                                       | unchanged; not reachable from user input                                                                              |
| modal: title and labels 45, ≤ 5 rows, text input value 4000 / placeholder 100             | threw for the labelled form (`modal.ts`); the legacy `fields:` form unchecked                                     | unchanged; every title and label is a constant, the panel editor's value is ≤ 2000, msgtools checks 4000              |
| Components v2: 40 components, 4000 text, section 1-3                                      | threw (`layout.ts`)                                                                                               | unchanged; the only v2 user text is a panel's content, validated ≤ 2000 at input                                      |
| autocomplete: 25 choices, name 1-100, value ≤ 100                                         | count only                                                                                                        | values over 100 left out, names cut to 100                                                                            |
| slash descriptions ≤ 100                                                                  | cut (`slash.ts`)                                                                                                  | unchanged (now `truncate()`)                                                                                          |

Where user text reached a limit (found by a read-through of every feature and confirmed with the fake where cheap), and what handles it now:

| input                                                                      | limit it could exceed                                                              | now                                   |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------- |
| long help pages as slash replies (`/help autodelete`, `/ticket setup`)     | content 2000: **Discord refused them; users got "Uh oh! Something went wrong"**    | split into a reply and followups      |
| `createticketbtn` label, `grantrolebtn` name                               | label 80 (the user was told the bot lacked a permission)                           | cut                                   |
| custom command text (one long line)                                        | content 2000 (`SPLIT_MAX_LEN`, internal error)                                     | cut into pieces                       |
| `/command list`, `/quickrank list` with many entries (slash)               | content 2000                                                                       | split                                 |
| welcome/goodbye message after `{Mention}`/`{Name}`; its slash confirmation | content 2000                                                                       | cut (join post); split (confirmation) |
| ticket welcome message (header after the channel exists)                   | content 2000                                                                       | cut                                   |
| ticket transcript line (`<@owner>'s ticket: [<@author>]: …`)               | content 2000 (the line was dropped)                                                | cut                                   |
| reminders (prefix + quoted text, DMed when due)                            | content 2000 (never delivered)                                                     | cut                                   |
| quote lists (author after " - ", paragraph)                                | embed author 256, description 4096                                                 | cut                                   |
| `tiny`, `smallcaps`, `play`, `vdb` echoing input                           | content 2000 (one line)                                                            | cut into pieces                       |
| the calculator's display (grows with every press)                          | content 2000 on a type 7 update                                                    | cut                                   |
| duration and autodelete autocomplete (echo what was typed, channel names)  | choice name/value 100 (Discord refused the whole list)                             | left out / cut                        |
| game player names                                                          | none: they are only in content, never in labels or custom_ids                      | —                                     |
| panel editor labels, names, content                                        | none: validated at input (`invalidLabel`, name ≤ 60, content ≤ 2000 via the modal) | —                                     |

The cut style is the one the codebase used (`substring(0, max - 1) + "…"`), now `truncate()` in `src/lib/text.ts`.

### b. Enforcement

Each case above was first pinned with the fake refusing it (`e94cf18`): the fake now refuses content, embed, row, label, custom_id, select, modal and autocomplete bodies over Discord's limits with 400/50035, on every message route and interaction callback. That alone turned three passing tests into failures: the help pages above. Discord refuses them in production today, and the tests didn't notice. They were pinned as KNOWN BUG, and the fix brings back their old expectations, now spread across the reply and its followups. The `/help autodelete` snapshot is unchanged once the parts are joined.

Enforcement is in the framework (`e4dffdc`), so features need no change:

- `interactions.ts`: a non-layout reply longer than 2000 is split at newlines like a text reply. The first part carries the embeds, buttons and files; the rest go out as followups.
- `text.ts` `splitAtNewlines`: a single line over 2000 is cut into 2000-character pieces instead of throwing.
- `message.ts`: `wireMessage` cuts content to 2000, and `wireComponent` cuts labels to 80. These are the backstop for what can't be split: an update (type 7), a DM, a transcript line.
- `embed.ts`: texts are cut to their limits.
- `interactions.ts` autocomplete: choices with values over 100 are left out, and names cut to 100.

Not done, and left as follow-ups: validating at input with a clear error (for example a welcome or ticket welcome message near 2000 characters, or a reminder). Today those are cut silently when sent. That is better than failing, but the user isn't told. I chose the cut because it covers every path at once; per-feature validation is a user-facing wording change for each command.

### c. The retry, and what a refused update does to an element

The retry is gone (`397b8b5`, pinned first in `1a31c0e`). When Discord refuses the first answer with Invalid Form Body, `InteractionHelper` reports it (as before), marks the interaction unanswered and throws. The framework's error path then answers the same interaction with "Uh oh! Something went wrong while handling this interaction". The refusal is recognised by its code (50035) rather than the message text.

**What happens to the element.** The element stores its new state before it answers. So a refused update leaves the message showing the old render while the row holds the new state. The next press is then stale and redraws the stored state into the message (E1's redraw on stale), and the press after that acts. The pin test (`discord-limits.test.ts`, "a refused update isn't sent again…") shows this with tic tac toe: refused join → error answer → next press redraws "It's your turn alice" → alice's move acts. A game or panel editor is not left broken by one refused update.

It would stay stuck only if every render of the stored state were refused. The redraw renders the same state, so a render that Discord refuses refuses every time. With (b), a render can no longer be refused for lengths, which was the way user text could cause that. What is left are structural mistakes in a render (the framework already throws on most of them before sending, and an element whose render throws answers "no longer active" and reports the error, per E1). No framework change beyond (b) was needed, so I made none.

The panel editor (PANL) is an element, so a refused update of the editor recovers the same way. I didn't test a refused panel post (the editor sending the panel to a channel) separately; its text and labels are validated at input and now also cut, so lengths can't refuse it.

## 3. ip!stats "Serving about N users"

N was D2's active-user count (users a gateway event was about in the last 30 minutes, per process). It is now `GuildState.totalMemberCount()`: each guild's `member_count` from GUILD_CREATE, kept current by GUILD_MEMBER_ADD/REMOVE (GuildState already tracked it for `ip!members`), summed per process and across processes by the launcher.

- An unavailable guild (GUILD_DELETE with `unavailable`) counts with its last known count. A guild listed in READY whose GUILD_CREATE hasn't come yet has no count and is skipped.
- A member of two servers counts twice. "Serving about N users" still fits, so the wording is unchanged.
- GuildState's count has no floor (a REMOVE before its ADD could take it below 0). The sum counts a negative guild as 0. The per-guild `memberCount` is left as it was; see follow-ups.

Tests: a unit test for the sum (`guild-state.test.ts`), and the two-process ip!stats test now checks N against the guilds' member counts. Other tests mask N.

## 4. Members

### What the bot kept about members, and why

- **Intents:** `GuildMembers` (privileged) is requested by the bot and allowed by the edge. `GuildPresences` is not requested.
- **GuildState** (`src/transport/guilds.ts`) keeps per guild only:
    - `memberCount`: from GUILD_CREATE, ±1 on GUILD_MEMBER_ADD/REMOVE, for `ip!members` and now ip!stats;
    - the bot's own roles (`myRoles`): from GUILD_CREATE's member entry for the bot and its GUILD_MEMBER_UPDATE, for the bot's permission and hierarchy checks;
    - member-type channel overwrites, for permission checks.

    The rest of GUILD_CREATE's `members` array is parsed with the payload and dropped. Other members' GUILD_MEMBER_UPDATEs are ignored.

- **The active-user map** (D2, `src/transport/active-users.ts`): every user a gateway event was about for 30 minutes (authors, mentions, reactions, interactions, and every member join or update the intent delivers), for ip!stats. **Removed** (`d95e574`): ip!stats no longer reads it and nothing else did. It was the only per-user cache.
- **Op 8 (request guild members):** no bot code sends it. The edge forwards one if a bot sends it, capped at 5 per guild per minute (`src/edge/gateway.ts`). The fake answers it. Left as is: it is the on-demand path if a command ever needs a full list.
- **REST:** the edge allows `GET /guilds/:g/members/:u`, `GET /guilds/:g/roles/member-counts` and a member's role PUT/DELETE. It allows no list or search route.

### Where each feature gets member data

- **The invoking member's role and permission checks:** the `member` Discord sends with the message (`dispatcher.ts`) or the interaction (`framework/interactions.ts`), combined with GuildState's roles, owner and overwrites. No fetch, no cache.
- **Welcome, goodbye and autoban:** the GUILD_MEMBER_ADD / GUILD_MEMBER_REMOVE payload, and GuildState for the bot's own rank and permissions.
- **Quickrank** (`ip!rank`, reaction ranking, tickets), **`ip!userinfo`**, award names, panel role buttons: one `GET /guilds/:g/members/:u` for the one member they act on, when the command runs. Nothing is kept.
- **`ip!members`:** the total from GuildState's count, per-role numbers from `GET /guilds/:g/roles/member-counts`, on demand.

So the bot matches the policy:

- nothing caches member lists;
- role and permission checks use the member object Discord sends;
- **no command needs a full member list.** `ip!members` uses counts, and everything else fetches one member. So there was nothing to put behind an on-demand, rate-limited fetch. If one is ever added, the edge's op 8 cap (5 per guild per minute) is the place it would go through.

**Why the GuildMembers intent stays:** GUILD_MEMBER_ADD drives welcome messages and autoban, and GUILD_MEMBER_REMOVE drives goodbye messages. Both keep the member count current for `ip!members` and ip!stats. GUILD_MEMBER_UPDATE for the bot itself keeps its roles current, which every permission check reads. Without the intent, none of these arrive.

**Memory.** GuildState itself is unchanged: `scripts/guildstate-memory.mjs` measures 8.83 KB per guild at 3,000 guilds, before and after. The removed active-user map cost about 95 bytes per user active in the last 30 minutes, measured by feeding it distinct users: 10,000 users took 1.0 MB, 100,000 took 9.3 MB. It grew with activity and with member churn, since every GUILD_MEMBER_UPDATE counted. Now it is zero. I didn't repeat D2's whole-process measurement (its script wasn't committed). Only this map changed, so the difference is this map.

No user-visible output changed except ip!stats's N (item 3).

## 5. LICENSE

`Copyright (c) 2018-2026 pfg`. `nix/package.nix` (`meta.license = lib.licenses.mit`) and the README name no year.

## 6. Windows

- **Inline env vars:** `docs:examples` and `coverage` now run `node scripts/vitest-with-env.mjs NAME=value … <vitest args>`. The script sets the variables and runs `node_modules/vitest/vitest.mjs` with the same node. No new dependency; cross-env would have been one for two scripts. Vitest has no `--provide` on its CLI (tried), so a test can't read a CLI value.
- **Edge sockets:** I found this while checking the flow. `docs:examples` (and `npm test`) run the edge and the bot against the fake over unix sockets. Node on Windows has no unix socket paths, only named pipes, so the edge would not have started. `edgeSocketPath()` (`src/edge/socket-path.ts`) gives the edge, the bot's REST agent and gateway client, and the tests `<dir>/<name>.sock` on Linux and `\\?\pipe\<dir>\<name>.sock` on Windows (the form Node's docs give). Linux is unchanged.
- **Other `website:build` steps checked:**
    - `docs:gen` (`tsc && node built/src/bot/main.js --gen-docs website`), sitegen and `check-links.mjs` build every path with `path.join`/`path.resolve`; `check-links` only prints `path.relative` results.
    - `npm --prefix website ci/run` works in cmd, and no script uses shell globs.
    - Astro and Pagefind ship win32 binaries: the website lockfile lists `@pagefind/windows-x64`, astro's compiler, rolldown, lightningcss and sharp for win32.
    - `better-sqlite3` ships `win32-x64.node`.
- **`dev`** stays Linux/WSL-only (`bash scripts/dev.sh`). The README says so.
- **README:** a "Preview the docs" section with the four commands, which work on Windows and Linux/WSL. The npm scripts note says only `dev` needs Linux/WSL. `website/README.md` points to it.
- **Not run on Windows:** this container is Linux. The named pipe path has a unit test that fakes `process.platform`, but nothing here ran it on Windows. Two things to watch on the first Windows run of `npm run docs:examples`:
    - the edge's "REST proxy listening on \\?\pipe\…" line;
    - SIGTERM, which Windows turns into a hard kill. That is fine for the docs examples, but tests of a clean shutdown would differ.
- **Clean clone here (the WSL stand-in):** `git clone`, `npm ci`, then:
    - `npm run website:build` passes: 26 examples, 252 pages, links OK.
    - `npm run docs:gen` and `npm run docs:examples` pass.
    - `npm --prefix website run dev` serves `/help/` (200), then `astro dev stop`.

## 7. package-lock.json on Windows

- **Why:** it's npm's version, not its platform. I ran `npm install --package-lock-only` on the lockfile with each npm:
    - 10.9.x and 11.0–11.10 drop the 10 `"libc"` fields;
    - 11.11.0 and later (up to 11.21.3) keep the lockfile byte-identical.

    A simulated Windows install (`npm@11.21.3 install --os=win32 --cpu=x64`) also keeps them. Node 22 ships npm 10.9. Node 24 shipped npm 11.3–11.9 until 24.14.1, which ships 11.11.0. So the owner's Windows npm is older than 11.11.

- **CI and nix never rewrite it:** every workflow install is `npm ci` (test.yml's three jobs, pages.yml), and `website:build` runs `npm --prefix website ci`. The nix package reads `package-lock.json` through `importNpmLock`. Its `npm prune` runs on the build's copy. CI gets the latest Node 24 from `.nvmrc` (npm 11.21.3), and nixpkgs' `nodejs_24` is 24.22.3 (npm 11.19.1).
- **Field:** `engines.npm: ">=11.11.0"` in `package.json` and `website/package.json`. The lockfiles' root entries record it. `npm install`/`npm ci` with an older npm then print an EBADENGINE warning, and nothing fails. Not chosen:
    - `devEngines.packageManager` warns on every `npm run`, and with `onFail: "error"` it refuses even `npm test` (tried with npm 10.9.9).
    - `packageManager` only acts through corepack, which npm users don't have on by default.
- **README setup:** use `npm ci`, and `npm install` only to change dependencies, then with npm 11.11 or newer.
- **Dependabot** rewrites lockfiles with its own npm. I couldn't check which version it uses. Watch the next dependabot PR for dropped `libc` fields.

## Checks

Node 22.23.5 (the container has no Node 24, as in E1); CI's Node 24 run is still to be seen.

- Every commit, in its own worktree with its own `npm ci`: `npm test` (SQLite), `npm run lint`, `npm run knip`, `npm run format:check`. Results below.
- Postgres 16 (`TEST_PG_URL`, local server, as CI's job): see below.
- `npm run website:build` from a clean clone: passes (252 pages, links OK). `website/dist` compared with a build of `main` (`fc9ce9d`, `diff -r`): only `/help/diagnose/index.html` differs (the support link), plus Pagefind's index files, which follow the content.

RESULTS

## Follow-ups

- Validation at input, with a clear error, for user text that is now cut when sent: welcome/goodbye and ticket welcome messages near 2000 characters after `{Mention}`/`{Name}`, reminders, custom command text (slash allows 6000). Owner: each feature.
- GuildState's `memberCount` has no floor at 0 and survives while a guild is unavailable (the edge's counter floors at 0). ip!stats's sum floors each guild at 0.
- The bot parses every GUILD_CREATE `members` array and keeps only its own entry. The edge could drop the rest before relaying. That is CPU and transient memory only; nothing is kept.
- A refused element update answers "Uh oh! Something went wrong…". A friendlier "press again" text for that case would be a framework wording change.
