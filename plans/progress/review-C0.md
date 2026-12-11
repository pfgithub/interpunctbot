# Review of C0 (the mechanical split)

_Branch `claude/cleanup-C0` at `b721715`, compared with `main` at `209f6c0`. Reviewed on `claude/cleanup-C0-review`._

**Verdict: BETTER.** Every split is a move. Nothing the bot registers or says has changed, and each port group now owns whole files. **No must-fix items.**

## 1. Each commit only moves code

How I checked: for every commit I listed the lines git does not see as moved (`--color-moved=blocks --color-moved-ws=allow-indentation-change`). I also compared removed and added lines as multisets, ignoring imports and exports. Every line that is not a move is one of the edits named in the commit messages:

| commit    | lines that are not moves                                                                                                                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `df55e80` | `markServerStart()`, the `autobanOnJoin`/`welcomeOnJoin` calls, the `goodbyeOnLeave`/`cancelAutodeleteOnPin` wrappers and their signatures, two doc comments, and the "last:" comment on `import "./src/commands/removed"`. The goodbye body was re-wrapped by prettier (one less indent); its tokens are the same. |
| `0399669` | one comment                                                                                                                                                                                                                                                                                                         |
| `7f5ac53` | `name: {` → `export const name: SlashCommandRoute = {`, the merge object's entries, one `export type` line                                                                                                                                                                                                          |
| `f3a051d` | section headers → `export const xMessages = {`, the merge entries, the eslint-disable comment, and prettier re-wraps                                                                                                                                                                                                |
| `334b0cb` | none                                                                                                                                                                                                                                                                                                                |
| `e666bc6` | none (a file rename)                                                                                                                                                                                                                                                                                                |
| `d1c5f4a` | import lists and one comment. `requestInput2` and the other named imports that left `tictactoe.ts` are imported by the files their code went to (`core.ts`, `buttons.ts`).                                                                                                                                          |

The edits the worker named:

- **`markServerStart()`** assigns the same `export let serverStartTime`. Its importers read `errors_1.serverStartTime`, a live binding, so the uptime in `ip!stats` is unchanged.
- **`guildMemberAdd`** still builds `name` and `db`, then runs `await autobanOnJoin(…)` and then `await welcomeOnJoin(…)`. A throw in autoban (from `getAutoban`, the ban PUT or `addError`) rejects before welcome runs, just as before. The listener and its `perr` are unchanged. Both bodies match the old code.
- **`goodbyeOnLeave`** is the old async IIFE's body, with the same `guildState.has` guard. It is still wrapped in `perr(…, "member left.")`, so errors are reported the same way.
- **`cancelAutodeleteOnPin`** is the old listener body, unchanged. It is still its own `core.on(MessageCreate)` listener, in the same place in the listener order, and its `.catch → reportError(guild_id, "CancelPin", …)` is unchanged.
- **Message texts:** I loaded `built/messages.js` from both builds and compared every function's source with whitespace removed. The only differences are TypeScript's call form for imports (`(0,raw)` instead of `raw`) and the eslint comment. The texts are identical.

## 2. Load order and side effects

I started both builds (main and C0) in docs mode with a preload. It records the module load order and dumps every registry after the first tick:

- **Identical, in order:** the slash payloads and their sync order, the slash forms, the interaction and modal handler prefixes, and the number of listeners per event on `client` and on `core`.
- **Same set, insertion order changed:** `globalCommandNS`, `globalDocs` and `globalCommandHelp`, values included (each docs page and help entry serialized). I checked the worker's claim that nothing reads them in order. The text lookup sorts (`index.ts:275`) and sitegen sorts (`sitegen.ts:595`). The other readers look entries up by key. The startup warning loop and the framework's clash error text are the only order-dependent readers, and only for their log text.
- **Game registry:** all 11 kinds are present and each value is a defined object at runtime. This was the cycle most likely to break: `core → registry → ttt/… → core`. The games' top-level code calls only local function declarations (`gamelibGameHandler`, which is hoisted) and never a `core` export, so the half-loaded `core` is never used.
- **messages.ts cycle:** only `messages.ts` imports `src/messages/*`, so a section file can't be loaded first and leave a section undefined in the merged object.
- **Module order did change:** e.g. `src/config.js` now loads before `messages.js`/`NewRouter.js`, and `src/mentions.js` loads later. The registries and listener counts match, so this has no effect that I could observe.
- **`removed.ts` is imported last:** its aliases still find their targets (the bot starts, and the command set is identical).

## 3. The pin test (`7e0392c`, `175edc4`)

- `175edc4` changed only the snapshot's order (it regenerated the snapshot before any reorder) and added the sorted sub-command warnings.
- It catches a dropped or renamed text command (entries are `name → command docsPath`), and a dropped docs page or help key. It also catches any change to a slash command, a slash form or a handler prefix.
- Gaps, not blocking: (a) it pins docs and help **keys only**, not page text. The help and docs scenario snapshots cover the text, and my dump found it identical. (b) The game registry and the listener counts are not pinned. A port that drops a game kind would show only in the button-game scenarios. Adding `Object.keys(games)` to `dump-registration.cjs` would be cheap. Suggested for B2.3, not needed for C0.

## 4. Ownership vs `plans/framework.md` §3.3

The report's groups match §3.3. `fun/helpers.ts`, which §3.3 gives to G10, is now `src/lib/timer.ts`, and the report lists that file as infrastructure. No file is owned by two groups, except `src/commands/ticket.ts`: B2.2 owns its `CREATETICKET` part and G5 the rest. Those run one after the other and the report says so. Missing from the table (nits for the report or the orchestrator):

- `src/fancy/user/commands/play/rock_paper_scissors.ts` and `src/fancy/user/persistent/rock_paper_scissors.ts`: part of `/play`, so **B2.3**.
- `src/commands/fun/goi.json`: loaded by `goi.ts`, so **B2.3**.
- `src/commands/fun/scp.md`: nothing references it. Older than C0; D1 can delete it.

## 5. Checks (at `b721715`)

| check                                                  | result                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test` (SQLite)                                    | 519 passed                                                                                                                                                                                                                                                                                                                        |
| `TEST_PG_URL=… npm test` (Postgres 16)                 | 519 passed. The worker didn't run this; it passes.                                                                                                                                                                                                                                                                                |
| `npm run lint`, `npm run knip`, `npm run format:check` | clean                                                                                                                                                                                                                                                                                                                             |
| `nix build .#default`                                  | builds. The package's `built/` has the same `.js` files as a local `tsc`. It includes every `appPath(...)` file: `words.json`, `src/commands/fun/goi.json` (not moved), `config/emojis/papersoccer.json`, `migrations`. Started from the store in docs mode, it registers exactly what the C0 build does, game registry included. |
| merge `89f3283`                                        | main's 12 changed lines in `index.ts` (M1: `startStats`, `runEvent`'s `which`, `countEvent`) are all there: `startStats` in `index.ts` at the same spot, the rest in `src/events/welcome.ts`. Main changed none of the other split files.                                                                                         |

I made no code changes on the review branch.
