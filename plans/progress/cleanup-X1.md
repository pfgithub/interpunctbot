# X1: demo site foundation

_Branch `claude/cleanup-X1`. `npm run demo` runs the real bot against the fake Discord and shows it in a Discord-like page in the browser, plays scripted flows, and runs two git refs side by side. Nothing user-facing in the bot changed; the fake Discord gained opt-in additions only. How to use it, the flow format and the latency options are in [`demo/README.md`](../../demo/README.md)._

## Starting it

```bash
npm ci
npm run demo                          # this checkout, the playground world → http://127.0.0.1:4321/
npm run demo -- --flow connect4       # start with a flow
npm run demo -- --before origin/main  # origin/main (left) next to the working tree (right)
npm run demo -- --before A --after B --test-features --rest-ms 300
```

Linux and WSL only (refuses to start on `win32`). Local only: it listens on 127.0.0.1, uses no token, hosts nothing. Custom emoji come from Discord's CDN when the browser is online.

## Commits

1. **Harness: startBot in its own vitest-free module** (`tests/harness/start-bot.ts`; `bot.ts` keeps `useBot` and re-exports), so a plain node script can start the bot and edge as the tests do.
2. **Fake Discord: a latency model** (`tests/harness/latency.ts`): `restMs` before each REST call is handled, `gatewayMs` before each gateway event reaches the bot (in order), per-route delays; `DEMO_LATENCY` = 150 ms / 50 ms; none by default, so the tests are unchanged; `slowRoutes` adds on top. `discord.inflight` counts unanswered REST requests.
3. **Fake Discord: interaction replies as messages (opt-in)**: with `storeInteractionReplies`, replies, deferred "thinking…" replies and followups become channel messages with `interaction_metadata`, as on Discord; ephemeral ones are seen by one user (`ephemeralFor`), get no gateway events and 404 on channel routes; followups can be edited and deleted (two new routes). Polls are kept on messages; an edit with uploads adds attachments; `interact()` sends any interaction.
4. **Flows** (`demo/flow/`, `demo/flows/*.json`, `tests/scenarios/flows.test.ts`): the format, the runner, five flows.
5. **startBot `root`**: run another checkout's build and migrations.
6. **Flows: click by position, uploads and entity selects in modals**, and a fix: names are resolved by kind, because slash option types and select component types overlap (6 = user option, role select).
7. **Demo** (`demo/main.ts`, `server.ts`, `worktree.ts`, `protocol.ts`, `ui/`), the playground flow, `npm run demo`, docs, render tests.
8. Merge of `main`.
9. **Fake Discord: interaction replies' metadata as Discord sends it.** The demo's log showed discord.js throwing on every echoed reply (no `authorizing_integration_owners`); fixed, with a test, and `flows.test.ts` now fails on an unhandled rejection in the bot.

## What it does, against the brief

- **One command:** `npm run demo` with `--help`; the only new npm script.
- **Real bot, protocol level:** each side is a `FakeDiscord` plus `startBot()` (edge + bot process, fresh SQLite), as in the scenario tests. Every user action is a flow step the runner turns into `MESSAGE_CREATE`, `INTERACTION_CREATE` (slash, autocomplete, button, select, modal submit, message command) or `MESSAGE_REACTION_ADD`; nothing calls the bot's internals.
- **Layout:** channels the current user can see (overwrites applied), users to act as (owner / Admin / member by default; the playground adds a Staff role), per-user ephemeral visibility.
- **Rendering** (`demo/ui/render.ts`, `markdown.ts`): Discord markdown (code blocks, quotes, headers, subtext, lists, bold/italic/underline/strike/spoilers, masked links, mentions with self-highlight, custom emoji, timestamps, command mentions), embeds, attachments, polls, reactions, all button styles, every select type with defaults, components v2 (container with accent, section with button or thumbnail, text display, media gallery, file, separator, thumbnail), ephemeral replies with "Only you can see this", edits, deletes, deferred "thinking…", the "X used /cmd" line, and modals with every B4 input (text short/paragraph, string/user/role/mentionable/channel selects, file upload, radio group, checkbox group, checkbox, text display) and the old action-row modals.
- **Input:** text commands; `/` opens a command picker, then subcommands and an option form (users/channels/roles as lists, choices, booleans, numbers; autocompleted options ask the bot as you type); buttons; select popovers (multi-select with min/max); modal forms; reactions (😀+ on hover, or clicking an existing one); Apps → message commands. `@user`, `#channel`, `@Role` and `:emoji:` typed in become real mentions.
- **Latency:** in the fake, defaults 150 ms REST / 50 ms gateway, `--rest-ms`/`--gateway-ms` or live on the page.
- **Flows as data:** JSON in `demo/flows/`; play, step or restart on the page; the same files run in vitest. Converted tests (originals kept): connect4 "join → four in a column wins" (a game), ticket "the welcome message fills in {Mention} and {Name}" (a ticket, settings by command), msgs-send "send opens the Write modal directly" (a slash command with a modal), edit-from-menu "on my message: Edit and View source…" (Apps command, button, modal), text-commands "tiny / small" and "award" plus a reaction (text commands). The page also records what you do as a flow (**Copy as a flow**).
- **Before/after:** `--before`/`--after` build each ref in a cached detached worktree (`~/.cache/interpunctbot-demo/<commit>`, `node_modules` linked when the lockfile matches, else `npm ci`), each against its own fake with the same world; the two channels are shown side by side and actions (and flows) go to both, with each side's step results and log.
- **Docs and tests:** `demo/README.md`; README and `tests/README.md` updated. Tests: `tests/unit/harness/latency.test.ts` (6), `tests/unit/harness/interaction-replies.test.ts` (2), `tests/scenarios/interaction-replies.test.ts` (6), `tests/unit/demo/flow.test.ts` (16: format, slash options, modal answers, message text, waitForBot), `tests/unit/demo/render.test.ts` (15: markdown, messages, components, modals), `tests/scenarios/flows.test.ts` (7: six flows plus a count).

No new dependency: the page is TypeScript served with the types stripped (`node:module` `stripTypeScriptTypes`), no framework or bundler; the server uses `ws`, already a dev dependency.

## Screenshots

Taken with Playwright from `npm run demo -- --before origin/main --test-features` (before = `origin/main`, after = this branch).

1. [The ticket button pressed as member](cleanup-X1/1-compare-ticket.jpg), mirrored to both sides: the ephemeral "Your ticket" replies, the ticket channel in the sidebar, the log of REST calls and gateway events.
2. [`/autodelete remove` with autocomplete](cleanup-X1/2-slash-autocomplete.jpg): the option form and the bot's suggestion, after `/autodelete add channel` (the reply's "owner used /autodelete" line).
3. [A modal of labelled inputs](cleanup-X1/3-modal.jpg) (`fwnew flip` → Upgrade → Form): text input and checkbox.
4. [A components v2 card and a role select](cleanup-X1/4-layout-and-select.jpg): container, section with a button, the multi-select popover.
5. [The connect4 flow played on both builds](cleanup-X1/5-compare-flow.jpg): every step ✓ on both, the game's emoji board.

## Checks

At the branch head: `npm test` (SQLite) passes, `npm run lint`, `npm run knip`, `npm run format:check` and `npm run website:build` pass. The database layer wasn't touched, so no Postgres run. Each commit was checked with lint, knip and format, and the suite was run after each change to the fake. Run in a container with Node 22.23 (the demo's flags and `stripTypeScriptTypes` exist from Node 22.13 and in 24).

## Left for the owner's UX run

- **Not modelled:** DMs (the bot's DM channels aren't shown), threads (a thread the bot creates is in the fake but not in the channel list), voting in polls, removing a reaction (the fake has no "user removes a reaction"), attachments sent by users and the slash `attachment` option, images behind the fake's CDN URLs (shown as file cards; Discord's custom emoji do load).
- **Mirroring heuristics:** a click on the other side picks the button by label (or position when labels repeat) on the newest message that has it, or by the message's position from the end. When the two builds post a different number of messages, a mirrored action can land on a different message or fail; it then fails visibly in that side's log. Untick "actions go to both sides" to act on one side.
- **Timers** run in real time unless `--timer-scale` is given (an autoclose or a 60 s game timeout takes that long).
- **A visual diff** of the two sides is out of scope; the transcripts (`session.transcript()`, the flows' snapshots) are the textual base for one.
- **Refs** must have the edge (`src/edge`); older commits can't run in the demo. The working tree is rebuilt with `tsc` at every start (about 20 s); refs are built once per commit.
- The page doesn't persist anything; **Restart** builds a new world in the same fake and bot (the bot's database keeps old guilds' rows, which is harmless).
