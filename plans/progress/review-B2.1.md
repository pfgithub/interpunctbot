# Review: B2.1 (/autodelete on the framework)

_Reviewer's branch `claude/cleanup-B2.1-review`, based on `claude/cleanup-B2.1` at `1163b2c`. Reviewed with `git diff origin/main...1163b2c` (merge base `209f6c0`)._

## Verdict: BETTER

No must-fix items. Two small additions on this branch (below). B2.1 can merge once C0 is in and merged back, as planned.

## 1. Behaviour parity

- **Storage:** `storage.ts` calls the same `Database` methods (`getAutodelete`, `getAutodeleteLimit`, `addAutodelete`, `removeAutodelete`) on the same cached row. The limit check and its order are libfancy's. The `storedRules` checks in `autodelete-slash.test.ts` pin the JSON for each kind against the text command's, and a rule added by text is listed and removed by slash. Existing rules keep working.
- **Rule enforcement:** the message hook (`index.ts`, `autodeletePause.ts`) is untouched by the diff. `tests/scenarios/autodelete.test.ts` passes unchanged.
- **Commands:** add channel/prefix/role/user/textonly, list and remove match libfancy line by line:
    - same confirmation, limit and "Could not find rule N?" texts;
    - same `/autodelete remove` suggestion format, filter and leading-number parse, and the same `no rule specified` argument error;
    - same "Remove with /autodelete remove" list header;
    - remove and list need only `manage_bot`, as before.
- **Permission scopes:** the same as libfancy's:
    - runner: Manage Server or the manage-bot role, plus Manage Messages server-wide (libfancy built a discord.js member, so its permissions were server-wide too);
    - bot: Manage Messages in the channel argument for channel/textonly, server-wide for prefix/role/user.
- **Registered payload:** I captured the raw POST body from the pin commit (libfancy) and from `1163b2c`. Leaving out descriptions, which the docs commit changed on purpose, they differ only in `default_member_permissions: null` on subcommands and `autocomplete: false` on `prefix`. `normalizeSCO` drops both, so there is no re-post beyond the description change.
    - Top level: `default_member_permissions: null` in both, and neither sends `dm_permission`, `contexts` or `integration_types`.
    - Option types, `required`, `channel_types` and `remove`'s `autocomplete: true` are identical.

## 2. Pin first

- `22511ee` (tests and harness only) passes 15/15 when built and run at that commit, against main's libfancy code.
- Every later change to the test files, with its reason:

| commit                          | test change                                                                                                   | why                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `c576903`                       | denial texts                                                                                                  | named behaviour change (wording), its own commit, made before the port |
| `a39b4ef`                       | the registration snapshot is normalised as `normalizeSCO` does                                                | verified above: nothing real is hidden                                 |
| `3d24f55` (the port)            | "permissions before arguments", `flags: 0` gone from the public confirmation, the `(libfancy)` describe label | named in the commit message                                            |
| `42f4542`, `43eea37`, `8af7e0f` | each flips its `KNOWN BUG` test; `framework.test.ts` types the duration suggestion as the owner               | bug 3 now hides suggestions from someone who lacks permission          |
| `5ce18a6`                       | descriptions only, in the boot and registration snapshots                                                     | docs-content descriptions                                              |

## 3. Named behaviour changes

All acceptable:

- **Permission wording:** one wording for every command, and the empty `<@&>` goes. The "permisison" typo is the old router's and should be fixed for all commands together. It is already noted.
- **Permissions before arguments:** the framework and the old router already check in this order. The one process deviation is that this change, and the `flags: 0` change, are in the port commit rather than their own. Both are named in its message and pinned, so I did not split them.
- **Descriptions from docs-content:** in their own commit. They follow `plans/docs-style.md`.

## 4. Known bugs

- **3:** fixed framework-wide. `interactions.ts` runs `checkRequires` (everything but `bot`) before calling the autocomplete function and answers `[]` if refused.
    - Tested by a scenario test (a member gets nothing, a manage-bot-role member gets the list) and a unit test.
    - `bot` is left out on purpose: no argument values exist at autocomplete time, and the bot's permissions don't decide what a user may see.
- **20:** fixed in `durationFromText` and covered by a unit test. As reported, `argumentparser.ts` keeps the bug for old text commands (`remindme`, text `autodelete add`). It goes with G1/G10.
- **21:** fixed. Traced by hand: `"1h 2"` and `"1h, 2"` both give `1h 2sec/min/hr` and `1h, 2sec/…`. Covered by a unit test and a scenario test.
- **16 and 17:** fixed. The "fewer non-zero units, days on a tie, never a negative rest" rule keeps every day-based output that was already right (`31 days`, `45 days 5 min`, `365 days`), and the unit tests show it.
    - **Shared callers:** `durationFormat` is also used by the old text commands: the `autodelete` confirmation and list (`printrule`), ticket autoclose and delete times, `remindme` (`fun.ts`), slowmode and uptime. The report names only speedrun and uptime.
    - The old text parser's month is the same 2629746000 ms, so `ip!autodelete add 1mo …` now prints "1 month" instead of "1 month, 10 hours, 29 minutes". That is the intended fix, but no scenario test covered it, so **I added one** (`58a9056`). It fails on main and passes here.
    - Nit: the old code rounded a half day toward fewer days; `Math.round` rounds it up. This only matters at multiples of 800 months (about 66.7 years). Not worth a change.

## 5. Framework changes

All are small, general, unit-tested and described in `plans/framework.md` §2.3-2.5:

- **runner `manage_messages`** (server-wide) and **bot `{ guildWide, perms }`:** if the bot's roles aren't cached, the check allows the command and lets Discord decide, as the framework does for `here`. `roleDisplay` now shares `botGuildPermissions`, a behaviour-neutral refactor.
- **`docs: { page: false }`:**
    - `command()` refuses it without `text: false` and `errorStyle: "fancy"`.
    - `runtime.ts` skips registering a help page for it.
    - `usageErrorText` can only be reached through the "router" style, and `helpData` throws if it is ever called for such a command.
    - The other users of docs paths (sitegen, help) go through `globalCommandHelp`, which these commands are left out of. I found no path that would throw.
- **`arg.refine`:** wraps both parsers, and a refusal is an `ArgError` with the given message.
- **"words last" only with a text form:** correct. Slash options are named, so their order doesn't matter.
- **The `Choice` export:** type only.
- **Security:** nothing is weakened.
    - Running a command still checks the full `requires`, `bot` included.
    - Autocomplete gains a check it lacked before.
    - Modal and component paths are untouched.
    - No user text is used as an object key.
- **Stale doc:** `plans/framework.md` §2.3's "as built" example still had libfancy's description after the docs commit. **Fixed** in `fcc8e6b`.

## 6. Checks

At `1163b2c`, and again with the two commits above:

- `npm test`: 538 passed on SQLite, and 538 on Postgres 16 (`TEST_PG_URL`, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`).
- `npm run lint`, `npm run knip`, `npm run format:check`: clean.
- With the two added commits: 539 passed on both, and the other checks are still clean.

## Left for later (not blockers)

- `argumentparser.ts` keeps bug 20 until its commands move (G1, G10).
- The "permisison" typo across every denial.
- The report's list of `durationFormat` callers should include tickets, `remindme` and the text autodelete commands.
