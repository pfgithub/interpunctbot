# Cleanup A5: repo tidy-up

Branch `claude/cleanup-A5`. One commit per change below.

## What changed

- **Hot reloading removed.**
    - `src/commands/fun/buttongames/tictactoe.ts`: the `fs.watchFile` + `require.cache` swaps of `paneleditor`, `infinite_tictactoe` and `battleship` are gone. The three `require`s became `import * as` at the same place in the file, so module load order (these files import each other in a cycle) is unchanged. Unused `fs` import removed.
    - `src/commands/fun/goi.ts`: the bot-owner command `ip!reloadgoi` is gone; `goi.yaml` loads once when the module loads, and a bad file still throws at startup. `ip!reloadgoi` now answers like any unknown command. It had no test (owner-only; listed as untested in the modernization plan), and goi gameplay is covered by `button-games.test.ts`. Unused `NewRouter` import removed.
    - `src/fancy/fancyhmr.ts` untouched, as asked.
- **Old notes folded and deleted:** `NOTES.md`, `todo.md`, `CHANGELOG.txt`, `DOCUMENTATION.txt`. The ideas that are still open went to `plans/modernization.md` → "Feature ideas — deferred" → "Older ideas" (slash command mentions/autocomplete/custom commands as guild slash commands, message context-menu commands, sticky messages, write-only channels, `send` with embeds, portals, aliases, reaction-built lists, a web server editor, invite tracking, live-count channel names, delete the reply when the command is deleted, stale-while-revalidate speedrun cache, Unicode randomword). Dropped as done or obsolete: the ipv3 pre-release list, the libfancy plan (= Phase 8), TimedEvents/remindme (done), ticket-log changelog (logs removed), the ipv2 → ipv3 command mapping (the website documents current commands). The commit message lists what went where.
- **`src/grafana stuff` deleted:** two ad-hoc SQL queries on `timed_events_at2`, used by nothing. What they asked (pending events, completion delay) is covered by the `interpunct_timed_events_db_pending` and `interpunct_timed_event_lag_seconds` metrics.
- **Junk:** `knexfile.js` (only for the knex CLI; the bot reads `config/knexfile.json` itself and migrations run via `node built/src/migrate.js`), `assets/checkers/.DS_Store`, the `serve` npm script (served `docs/`, which nothing generates now), `.gitignore` entries `secret.json`, `.nyc_output`, `dist`, `/docs`. `tsconfig.json`: dropped `baseUrl`/`paths` (pointed at a `types/` directory that never existed in the tree; compiled output byte-identical).
- **README.md rewritten** for developers: what the bot is, layout, tests, running locally (developer portal + intents, config files, build, `node built/src/migrate.js`, `DISCORD_TOKEN=… npm run run-built` = `scripts/dev.sh`), website, deploy, links to `plans/` and interpunct.info. Checked against the code: the migrate step was run against a fresh SQLite config; `npm run docs`, `npx knex migrate:latest`, the restart loop and the `onchange` docs server are gone because they no longer apply. Not checked end to end: starting `dev.sh` against real Discord (no token in this environment).

Files outside A5's list touched, minimally: `package.json` (one line, the `serve` script) and `tsconfig.json` (two lines). Both may conflict trivially with A1/A4.

## Found, for other tasks

- **`.prettierignore` has `docs`, which also matches `src/docs/`.** `src/docs/examples.ts` and `src/docs/sitegen.ts` were never formatted by A0 because of it. I left the entry in place (removing it fails `format:check`, and formatting those files now would conflict with A3, which owns `src/docs/`). After A3 merges: `npx prettier --write src/docs`, drop `docs` from `.prettierignore`, add the commit to `.git-blame-ignore-revs`.
- knip prints a configuration hint: `prettier` in `knip.json` `ignoreDependencies` is no longer needed (A1/tooling).
- `config/config.example.json` holds placeholder strings as values (`"owners": ["Optional, the id(s)…"]`, an `errorReporting` guild/channel that are sentences); copying it as-is gives the bot a bogus error-report channel. Better: an example with empty/absent optional keys and the explanations in comments or the README (A3, `src/config.ts`).
- `package.json` `"name": "votebot"` is a leftover name (harmless; whoever touches `package.json` next).
- Under `scripts/dev.sh`, `ip!restart` just ends the bot (and `dev.sh` with it), since only the launcher restarts processes. Documented in the README; not worth changing.

## words.json and messages.ts: where they should live (Stage C moves them)

- **`words.json`** (5.9 MB, 413k words, only used by `randomword` in `src/commands/fun.ts`, loaded lazily on first use): move to the randomword feature, e.g. `src/bot/features/randomword/words.txt`, as one word per line instead of a JSON array (about half the size, no JSON parse; the loader becomes `split("\n")`). Moving it means updating `nix/package.nix` (it copies `words.json` into the package by name), the `appPath("words.json")` call and comments in `src/paths.ts`, `tests/scenarios/deploy.test.ts`, and `.prettierignore`. Do it in the randomword port.
- **`messages.ts`** (714 lines): two parts. The template helpers (`raw`, `safe`, `templateGenerator`, `andlist`, `orlist`) are used across the old router and commands: move them to `src/bot/lib/` (e.g. `text.ts`) early in Stage C so ports can import them from their final place. The `messages` object is per-feature reply text for the old router: each port takes its feature's entries into its feature folder; whatever the router itself uses (`NewRouter.ts`, `argumentparser.ts`, `Info.ts`, `parseDiscordDG.ts`) goes away with the old router in D1.

## Left

Nothing from the task list. The TODO/FIXME triage and commented-out blocks mentioned in the modernization plan's "Repo tidy-up" item belong to A3 (infrastructure files) and the Stage C ports (command files).
