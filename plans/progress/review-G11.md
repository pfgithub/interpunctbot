# Review: G11 (meta and small features)

_Independent review of `claude/cleanup-G11` at `4a693a6` against `origin/main` (`b50cb84`, the merge base). My fixes are on `claude/cleanup-G11-review`._

## Verdict

**BETTER than main**, once the two must-fixes below are in (both fixed on this branch). About 2300 lines of old-router, libfancy and MessageBuilder code are gone. The help, about/invite, debug, owner, logging, emoji and speedrun commands and /diagnose match main except for the named changes. Bugs 10, 18 and 19 are fixed, plus two unnamed ones (below). The framework additions are small, general and unit-tested.

## Must-fix (fixed here)

1. **The emoji audit log reason showed a raw user id** (`@1580…`) where main showed the member's name (`@owner`). The audit log lists the bot as the one who made the change. The reason is the only place server admins see who ran the command, and Discord shows it as plain text, so an id is unreadable there. This isn't a bug fix, so under the owner's rule it goes back to main's behaviour. Fix (`263a969`): `ctx.user.displayName` (nickname, else global name, else username, the same as discord.js's `GuildMember.displayName`) comes from the MESSAGE_CREATE on text commands, and emoji uses it. A new test pins `@owner` for restrict and both unrestrict forms. I checked that it passes on main's code. The fix adds no fetch. Interactions are unchanged, and `interactions.ts` is untouched, to keep B4's merge simple.
2. **`ip!help emoji` and `ip!help speedrun` listed every command as "— Error :("**, and the website build failed with "links to missing docs pages". `{CmdSummary|…}` (`parseDiscordDG.ts`, `sitegen.ts`) looked commands up only in the old router's `globalCommandNS`, and G11 moved them out of it. Main shows the same bug for G7's `/help/configuration` (`set prefix`, `fun`, …), so main's `docs` CI job is already red. G8 has the fix (`9530aa6`, `NewRouter.commandDocsPath`). I cherry-picked its `NewRouter.ts`, `parseDiscordDG.ts` and `sitegen.ts` parts. Its `src/commands/help.ts` part doesn't apply, because G11 deleted that file and `ctx.docs.commandPath` already does the same lookup. Its channels test is G8's. Both branches now carry the same three-file change, as G11 already did for G7's `bd09df9`. A new help test checks that the emoji and speedrun pages list 3 and 6 summaries with no "Error :(". It passes on main's code and fails on `4a693a6`. This also fixes `/help/configuration` on main's behalf: a bug fix, named in the commit.

## 1. Parity

Method:

- I ran the branch's final `help`, `meta`, `emoji` and `speedrun` test files against main's code. 14 of 34 tests fail on main, and I matched every failure to a named change (list below).
- I wrote throwaway scenario tests, run on both trees (not committed):
    - DM and non-member cases for `restart`, `setautodeletelimit` (with no args and bad args), `crash`, all four log commands and `downloadlog`, `help`, `test`, `about`, `invite`, `speedrun set` and `emoji restrict`.
    - Guild-member refusals.
    - `emoji restrict` with its audit-log calls.
    - Guild `/diagnose`.
    - A dump of 15 help pages: `emoji`, `speedrun`, `configuration`, `log`, `administration`, `test`, `owner`, `/privacy`, `/tos`, `/about`, `/help`, `/help/start`, `ticket setup`, `/arg/role` and `/errors/help-path-not-found`.

Results:

- **Help pages**: `/privacy`, `/tos`, `/help`, `/help/start`, `ip!help administration`, `ip!help ticket setup` (and `/ticket setup`, pinned in `c5e1b72`) and `ip!help configuration` are byte-identical. `configuration` is identical down to main's "— Error :(" lines, which must-fix 2 now removes. `/about`, `/help/emoji`, `/help/log`, `/help/speedrun`, `ip!help test` (the `/help/test/test` page), the `/arg` pages and the not-found reply (it quotes `help`'s new description) differ by docs text only (`510010b`, from `plans/docs-content.md`).
- **Owner-only gates**: `restart` and `setautodeletelimit` keep `requires.runner: ["bot_owner"]`. The refusal is checked before anything runs, so a non-owner never reaches `process.exit`. The meta test proves this: a non-owner restart that ran would kill the test bot. In DMs and in guilds, with or without arguments, a non-owner gets main's text: "This command can only be used by the hoster…". **`crash` was not owner-only on main either** (`perms: {}`), and it still isn't. Its error report changes shape (named: `cmd:crash` source, the real guild id), and the user-facing text is the same.
- **Permissions and DM answers**:
    - The log commands keep `manage_bot`, and `log download` keeps text-only.
    - Emoji keeps `manage_emoji` for both runner and bot, and `inspect` stays open to everyone.
    - The speedrun set and disable commands keep `manage_bot`.
    - Every DM case matches main except the named guild-only text.
- **Slash registration**: I captured the raw `POST /applications/:app/commands` bodies on both trees and diffed them. Only three descriptions differ: `/diagnose`, `/test` and `/help`'s `command` option. All three come from the docs commit, which names them. Names, types, options, `required` and `default_member_permissions` are identical. The registration snapshot also moves `test`/`help`/`diagnose` to the end, which is registration order only. Deploy re-posts three commands once.
- **Interaction JSON** (`/test`, `/diagnose`): explicit `users: []`/`roles: []`, `components: []`, and no `"flags": 0`. These are named, and they are the same framework wire change as G7 and B2.2. Users see no difference.

Not named in the report, but acceptable:

- **`/help command:set prefix`** (and help for any framework command whose path isn't its words): on main today this answers "That help page could not be found", a G7 regression. G11's `ctx.docs.commandPath` finds framework commands, so the branch shows the page. The report credits G7's merge for this, but main still fails. It's a bug fix, and the flipped pin (`KNOWN BUG: … text-only` → "/help shows a subcommand's slash form") was a real pin. It should be listed among the fixes.
- **`/diagnose` in a DM**: main answered `× Error: guild null`, the branch answers `× Error: This command cannot be used in a PM`. The fake Discord can't send slash commands in DMs, so this is from reading the code. It's a bug fix of a placeholder text.
- **`command add fun`** (or any G7 framework name) succeeded on main. The new framework-name check also refuses those.

## 2. Pin first

Followed:

- `d8682b2`, `506173b`, `c5e1b72` and `1f80ff6` come before their ports, and the framework commits before them are additive.
- Run against main's code, the pins differ only where a later commit names the change.
- Every later expected-output change is named in its commit or is a KNOWN BUG flip: bug 18 (`c3bba06`, plus the unpinned uptime case 999 ms → 0.999s), bug 19 (settings), and the subcommand slash form (above).
- **The `/arg` overview diffs in other groups' tests** (dispatcher, framework, message-tools, settings, welcome-goodbye): I read every hunk. All of them are argument-error overview and usage text from `docs-content.md`. No structure, order, ping or permission changes.

## 3. The named behaviour changes

- **Leading space on slash replies**: acceptable. Discord trims leading whitespace from message content, so users see nothing different.
- **Guild-only commands in DMs answer "This command cannot be used in a PM"** (emoji, wr, leaderboard, pb, speedrun rules): this is a text change, not a bug fix. It's the framework's single `requires.guild` text, already used by every ported command since B1. Keeping the old long form for five commands would mean a per-command option for a DM error. I accept it as framework-wide behaviour already decided for earlier ports, but the owner should know it's a visible text change.
- **emoji unrestrict gives the standard argument errors**: acceptable as a bug fix. Main's texts were broken: no arguments showed _restrict_'s usage (`ip!emoji restrict<:emoji:…> Role`), and `:pog:` gave "Could not find emoji with the ID ." with an empty id. Both are pinned in `506173b` before the change. One wording nit: a duplicate role name now gets G7's two-part message ("There are 2 roles named twin…" and then "More than one role matches that"), as every framework role argument does.
- **Audit-log reason `@<user id>`**: a regression for server admins. Fixed (must-fix 1).
- `/help` text-only commands show the server's prefix instead of `@inter·punct `: acceptable. Main showed the placeholder only because of a race with the prefix load, so the result was nondeterministic.
- `ip!restart` edits its message instead of re-sending: part of the bug 10 fix.

## 4. Bugs

- **10 (restart)**:
    - **Race-free across processes**: every process reads the marker and then unlinks it. Only one `unlink` succeeds, and the losers get ENOENT and return. The unit test runs two readers at once and sees one edit.
    - **Missing marker**: ENOENT, so nothing happens. The old code also logged "could not report the restart" on every ordinary start; the new code doesn't.
    - **Corrupt marker**: the unlink comes before `JSON.parse`, so the marker is gone and the error is logged once, without retrying on every boot. A marker with missing fields makes a REST 404, which is logged.
    - **Other guilds**: the edit targets the channel and message ids the restart command wrote. Channel ids are global, and a bot can only edit its own messages, so it can't touch a message in another guild. The edit goes over REST (`PATCH /channels/:channel/messages/:message`, already allowed), so any process can report, whatever shard the channel is on.
    - The text drops main's broken `, ` prefix (main cut at a comma the message didn't have).
- **18**: `clockFormat` shows the seconds whenever any unit is non-zero ("0.500s"), and zero is still "0s". `uptimeFormat` shares the code, so its 999 ms case becomes 0.999s; that commit names it. No other callers.
- **19**: resolved by the rewritten `/arg/role/multiple-found` overview, which fits fuzzy matches. The KNOWN BUG test now passes the right way. G6 may still route fuzzy matches to `-fuzzy`.
- **customcommands**: `framework.textCommand(cmdname)` also matches aliases (`downloadlog`). The name is lowercased first, as the registry keys are. It's covered by `command add test`.
- **Dead log-file code**: only the `unlink` of `$STATE/logs/<id>.log`, the StateDirectory entry and a comment go. Nothing deletes folders. systemd leaves an existing `logs/` in place.

## 5. Framework changes and the B4/G8 reconcile

All of these are additive, documented in `framework.md` and unit-tested.

| G11 adds                                                                                       | B4 (`4494a84`)                                                                                                                                                               | G8 (`f143dfd`)                                      | What G11 changes when it merges second                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arg.number`                                                                                   | —                                                                                                                                                                            | same parsing, plus `integer?: true`                 | Keep G8's version (a superset). Drop G11's copy. No call-site change.                                                                                                                                                                                                                                               |
| `Msg.embeds: d.APIEmbed[]`, `wireMessage` embeds, `text.ts` passing `embeds` on the first part | `Msg.embeds: readonly Embed[]` built with `embed({...})` (markdown as `Text`; `author.iconUrl`; footer and thumbnail as strings); `text.ts` sends `{...m}` on the first part | —                                                   | Drop G11's embed type and its `wireMessage`/`text.ts` lines. Port `speedrun/render.ts` `cardMessage` to `embed()`: title and description as `raw()` (already escaped, to stay byte-identical), `author: { name, url, iconUrl }`, `footer: string`, `thumbnail: string`, `color`. Import `raw`/`Text` from `markup`. |
| Facade `typing`, `emoji`, `setEmojiRoles`                                                      | `send(View)`, `edit`                                                                                                                                                         | `messages`, `deleteMessages`, `edit`, `setSlowmode` | Union in `context.ts`, `runtime.ts` and `testing.ts`. `testCtx` gets `typing`/`emojis` beside B4's `edited` and G8's `calls`.                                                                                                                                                                                       |
| text defer shows typing (`text.ts` `case "defer"`)                                             | `reply()` rewritten for layouts                                                                                                                                              | adds `case "none"`                                  | Keep the typing call in `defer`. Union the cases.                                                                                                                                                                                                                                                                   |
| `ctx.docs.body`/`commandPath`; `Feature.docsPages`                                             | —                                                                                                                                                                            | `commandDocsPath` (also cherry-picked here)         | Identical hunks once G8 merges. `ctx.docs.commandPath` could call `commandDocsPath` for the old-router half (a nit).                                                                                                                                                                                                |
| `GuildState.hasEmoji`/`shardOf`, `arg.emoji`                                                   | —                                                                                                                                                                            | —                                                   | None.                                                                                                                                                                                                                                                                                                               |
| `ctx.user.displayName` (this review)                                                           | `makeCtx` gains `input`                                                                                                                                                      | `makeCtx` gains `textMessage`                       | Union of the `at` fields. G8's `ctx.textMessage` could carry the display name instead, if preferred.                                                                                                                                                                                                                |

## 6. Edge policy

`GET /guilds/:guild/emojis/:emoji` is safe and minimal. It's a read of one emoji (name, roles, animated) of a guild the bot is in, which the bot already gets over the gateway. There's no list route, no write and no new cap. The PATCH beside it was already allowed. The fake Discord got the same route.

## 7. Checks

| Check                                                                                                        | Result                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`, SQLite, at `4a693a6`                                                                             | 656 passed, 1 skipped                                                                                                                                                                                                                                                                         |
| `npm test`, Postgres 16, at `4a693a6` (with `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`, as CI) | 657 passed                                                                                                                                                                                                                                                                                    |
| `npm test` on the review head `ad22c87`                                                                      | SQLite: 658 passed, 1 skipped. Postgres 16: 659 passed (run on the same tree before the commit)                                                                                                                                                                                               |
| `npm run lint`, `knip`, `format:check`                                                                       | pass at each of my commits                                                                                                                                                                                                                                                                    |
| `npm run website:build`                                                                                      | Fails on main (G7's commands; main's `docs` CI job is red). Fails worse at `4a693a6` (also G11's emoji and speedrun commands). **Passes at `ad22c87`** (248 pages, links OK).                                                                                                                 |
| `nix build .#default`                                                                                        | passes at `ad22c87`                                                                                                                                                                                                                                                                           |
| NixOS VM test                                                                                                | Not run: no `/dev/kvm` in this container, and the test would run for hours under TCG. The `module.nix` change only drops one `StateDirectory` entry, and `vm.nix` drops its check. The VM test's derivation evaluates (`nix eval .#checks.x86_64-linux.vm.drvPath`). Left for CI's `nix` job. |

## Nits (not must-fix)

- `features/logging/index.ts` imports `Database` directly. `framework.md` says only a feature's `storage.ts` does that, as `debug/storage.ts` does.
- `features/speedrun/commands.ts` imports the old `messages.ts` only for `messages.nd`.
- The `src/transport/guilds.ts` header comment has one line over 90 columns (prettier leaves comments alone).
- `plans/progress/cleanup-G11.md` still lists the `@<user id>` audit-log change and credits G7 for the `/help` subcommand fix. The review supersedes both.
