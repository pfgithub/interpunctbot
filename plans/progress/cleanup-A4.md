# Cleanup A4: dependency removals

Branch `claude/cleanup-A4`. Every commit passes `npm test`, `npm run lint`, `npm run knip` and `npm run format:check` (SQLite only: no Postgres in this container, and the database layer wasn't touched). `nix build .#default` passes at the last commit.

## What changed

| dependency                                                          | replaced by                                                                                                                                         | commit                                              |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `deep-equal`, `@types/deep-equal`                                   | `node:util` `isDeepStrictEqual` (slash command sync, `src/SlashCommandManager.ts`)                                                                  | pin test, then the swap                             |
| `he`, `@types/he`                                                   | opentdb `&encode=url3986` + `decodeURIComponent` (`src/commands/fun/trivia.ts`); the test stub serves percent-encoded strings                       | one commit                                          |
| `js-yaml`, `@types/js-yaml`                                         | `src/commands/fun/goi.json`, `spyfall.json` (converted with js-yaml, checked to parse to the same values); `nix/package.nix` copies `*.json`        | one commit                                          |
| `moment`, `moment-duration-format`, `@types/moment-duration-format` | `src/durationFormat.ts`: `durationFormat`, `speedrunTimeFormat`, `uptimeFormat` (no library)                                                        | pin (formats pulled into the module), then the swap |
| `fuse.js` 5.0.7-beta                                                | `fuse.js` 7.5.0 (stable). It backs fuzzy **role names** in the old argument parser (`src/commands/argumentparser.ts`), not a command "did you mean" | pin test, then the upgrade                          |

New tests:

- `tests/scenarios/boot.test.ts`: after a restart, only commands whose options differ from Discord's copy are re-posted. Padding whitespace, `false` and empty arrays don't count as differences.
- `tests/unit/duration-format.test.ts`: a table of outputs for all three formats.
- `tests/scenarios/settings.test.ts`: role arguments by name (exact, fuzzy, several similar, not found, long names).

How each swap was checked:

- **moment:** the new code was compared with moment on about 540k inputs (whole ms up to 3 years, around every month boundary, multiples of each duration-argument unit, speedrun times) and none differed. After review, it also restores moment's thousands separators ("1,000 years"; the duration argument has no upper limit), "∞" for Infinity, the sign of negative durations ("-1 day, 1 hour, 1 minute", and "0ms" for one that rounds to 0) and NaN as "0ms". A second comparison on 180k inputs, including huge, negative, NaN and infinite ones, found no difference; these cases are pinned in the duration test.
    - Remaining differences, none reachable: the input is rounded to the millisecond first, where moment printed "1,000ms" / "1.1,000s" when a fraction of a millisecond rounded up to a whole second (e.g. 999.6 ms). Near 1e20 ms, the seconds differ through float precision.
- **fuse.js 7.5:** compared with the beta on about 240k random role lists and queries. Results are identical for every query under 32 characters. From 32 characters on, 7.5 finds matches the beta missed, including exact substrings; the role test pins one ("ers of the very long role name club").
- **deep-equal:** the comparison goes from loose to strict. Because the values come from JSON with nulls stripped, the only difference is that `"1"` vs `1` now counts as a change, so that command gets re-posted.
- **trivia:** every field is decoded right after the fetch, so answers are sorted and given letter emoji by their decoded text (test: "100", "1000", "10:30", "2 o'clock" keep the order they had with HTML entities; sorting the percent-encoded text would have put "10:30" first). This differs from the old entity-encoded sort only when answers contain `& < > " '` or non-ASCII letters, which opentdb sent as entities: those used to sort as `&` and now sort as themselves (e.g. `"A"` before `&B`-style names; `É` after the ASCII letters). A leading accented letter or quote still gets the `*` emoji.

## Found

KNOWN BUG tests (each should become its own task):

1. A `1mo` / `1y` duration argument prints as "1 month, 10 hours, 29 minutes" / "1 year, 5 hours, 49 minutes". The argument's month is 30.436875 days, but the formatter counts 30 days for a month. This shows in autodelete confirmations.
2. Durations just under a whole number of months print a negative week count, e.g. 335 days − 1 hour → "11 months, -1 weeks, 6 days".
3. A speedrun time under one second prints as "500s" (milliseconds with an "s").
4. Several fuzzy role matches also get the docs text "There are multiple roles with the exact same name!".

For other tasks:

- `nix/package.nix`: the hash edits in the earlier commits are gone since main switched to importNpmLock; the package copies `src/commands/fun/*.json` (checked with `nix build .#default` after the merge: both files are in the package, the removed dependencies are not).
- `goi.yaml`'s comments (commented-out level options and notes) are gone with the JSON conversion; git has them. `reloadgoi` now reloads `goi.json`. Removing it is A5's job.
- `plans/modernization.md`'s "Dependencies to drop" table can mark these rows done (`fuse.js` was kept and upgraded rather than replaced). I didn't edit the plan.
- `tests/scenarios/data-deletion.test.ts` ("removing the bot deletes the server's data…") failed once while a CPU-heavy script ran next to the suite (`expected 0 to be 1` on the pending-deletion count). It passed on reruns, but it is timing-sensitive under load.

## Left

Nothing from the task. Postgres run not done (no database changes).
