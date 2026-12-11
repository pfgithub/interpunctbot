# UX phase 0: the style guide, slash command mentions, samples

_Branch `claude/ux-phase0`, 2026-12-11. Owner approval needed before phase 2 starts._

What this phase adds:

- `plans/ux-style.md`: the UX style guide, with numbered rules, examples and a checklist for phase 2.
- **Slash command mentions** (opt-in): every bot process reads its application's command ids, and `slashMention()` (framework) and `{SlashMention|…}` (docs markup) turn a command path into `</name sub:id>`.
- **Four samples** behind `INTERPUNCT_UX_SAMPLES=1`, compared side by side in the demo (`npm run demo -- --ux-samples`).

No reply of an existing command changes on `main`. The one runtime change is one `GET /applications/:app/commands` per bot process at startup, to learn the ids.

## How to preview

On Linux or WSL, from this branch:

```bash
npm ci
npm run demo -- --ux-samples --flow ux-purge
```

Open <http://127.0.0.1:4321/>. The left side is the bot as it is, the right side is the same build with the samples. Then:

- Press **Play**, or **Next step** to go one step at a time. Pick another flow in the list at the top right: `ux-settings`, `ux-purge`, `ux-autodelete-list`, `ux-rps`.
- Act as **admin** (bottom left) to see the private (ephemeral) answers; each user sees only their own.
- You can also type commands yourself. Actions go to both sides.

On the left side, the steps that press a sample-only button are skipped; the flow says "(if there is one)" for these steps. Every flow also runs in `tests/scenarios/flows.test.ts`: on the bot as it is, and with the samples, whose output is snapshotted.

## Survey: what the bot shows today

Sources: the scenario snapshots, the demo flows, and the reply strings in `src/bot/features` and `src/bot/framework`. The most important findings:

1. **Four error styles.** On interactions, commands use either `<:error:…> text` or `× Error: text` (the `ErrorStyle` setting). Some code writes `<:failure:…>` by hand: the same emoji under another name (`panels/buttons.ts`). Some uses a bare `:x:` (`tickets/close.ts`).
2. **Four success styles.** These are the marker, "Success! …" (`tickets/disable.ts`), `✓` (`autodelete remove` on slash: `✓ Removed rule`; panels; a bare private `✓` after `/play`), and plain text. One command uses two of them: `autodelete remove` answers `✓ Removed rule` on slash and `<:success:> Autodelete rule removed` on text.
3. **Permission denials** have a typo ("permisison"), put the permission in code style, end with a period or not, and say "to use this command" instead of the action. Some features write their own wording, e.g. "you don't have permission" with no permission named (`panels/editor.ts`).
4. **Usage errors** take three forms. Text commands get a usage line with docs links and "Error Details: <url>". Slash commands in the `cross` style get `× Error: error in argument [x]: x`, which says the message twice. Some commands write their own ("Message limit must be positive.").
5. **Internal errors:** slash commands answer "Uh oh! Something went wrong while handling this interaction" with **no error code**. Text commands give a code, but hide it completely when the server sets command errors to "never".
6. **Slash replies that say `ip!`:** after `/autodelete add`, the reply says "To remove this rule, `ip!autodelete remove N`" (it ignores the surface and the server's prefix). `/help` lists `ip!autodelete add`. `fun enable` hard-codes `ip!`.
7. **Visibility:**
    - Every reply is public unless the code says otherwise, including help, settings changes and `autodelete list`.
    - Errors, denials and the `✓` acknowledgements are private.
    - Button presses update in place, except the ticket buttons, which post notices in the channel.
8. **Confirmations:**
    - Only `ticket disable` (Disable Tickets / Cancel; only the asker; no timeout) and the panel editor's overwrite ask first.
    - The panel editor's question shows its age in raw milliseconds, and its Preview buttons answer `TODO`.
    - Purge, closing a ticket and `command remove` don't ask.
9. **Buttons:**
    - Label styles are mixed: verbs (Join Game), lowercase (rock), symbols (`× Close`, `▸ More`), emoji only (`↻`, `⌫`), a zero-width label, and emoji plus label (`🗑️ Close`).
    - The panel editor uses disabled buttons as text ("Last Save: …", "Nothing to configure.").
    - Presses by someone else get different wording in each game: "This isn't your calculator - make your own.", "Only @a can cancel.", "You can't cancel someone else's game.", "It's not your turn" (with and without a period), "You can't do that.".
10. **Lists:**
    - No pagination anywhere; long text replies are split into several messages.
    - Empty states are missing: `autodelete list` with no rules prints only "Autodelete Rules:".
    - Where there is one, it is written differently each time.
11. **Latency:**
    - The auto-defer after 2 s works.
    - Explicit defers are rare.
    - Purge's progress is a bar of `X` characters (`[XXXX      ]`), which is hard to read on phones and for screen readers.
12. **Typos and placeholder text shown to users:**
    - "occured", "Succesfully", "eachother", "Tickets will deleted", "Skipped 1 pinned messages"
    - "Could not find rule 2?", "not ok:( not gone … ):", `TODO`, "timezones are not implemented yet :("
    - the bot is called both "inter·punct bot version 3.0" and "Interpunct Bot 3.0"
13. **Markup quirk:** a text reply with no marker has a double space ("`@admin,  The prefix …`"), from `${marker} ` with an empty marker (`src/bot/framework/text.ts`). It shows in the samples too: the fix belongs to the framework task (F0 below).
14. **Colours:**
    - Embeds use three colour schemes: `#2F3136` for quotes and speedrun, green/red for ticket logs, and a user-set colour for ticket hooks.
    - Components v2 is used only by the test feature.
    - The `<:info:…>` marker is the warning emoji's id under another name.

The full survey, with file and line references for each string, was done by reading the sources. The quotes above are representative. Each phase 2 task re-checks its own feature with the checklist.

## Key decisions in the guide, and why

- **v1 for short answers, v2 for structure (M1, M2).** A one-line answer as v1 shows in notifications, search and reply previews. Lists, panels, boards and confirmations get one container, with a fixed order: heading, body, footer, rows. This way two workers lay out a message the same way.
- **No accent colours, except red for a destructive confirmation (M6).** Colour adds no information that the words don't already give (A1), and the bot's colours don't depend on the theme.
- **Three markers, set only through `tone` (T11, T12).** This ends the ✓/×/Success!/`:x:` mix. Information has no marker. The `× Error:` style goes away (the framework already planned to unify the two styles in the UX run).
- **Every error says what went wrong and what to do (E1). Permission errors name the permission, in bold, and where it is needed (E2).** These two rules fix most of the survey's error findings.
- **Internal errors show a code on slash too, and always show, whatever the server's command errors setting (E5).** Without the code, a report can't be found.
- **Visibility (section 4):**
    - On slash, answers are private unless others need to see them.
    - A text command can only answer in public.
    - A press updates the message in place; an answer only for the presser is private.
- **Slash first (S1, S2):**
    - Never `ip!` on slash.
    - On text commands, the text form with the server's prefix. This is conservative: the user typed a text command, so the text form works for them.
    - One helper picks the form for the surface (`commandRef`).
- **Slash command mentions (S5 to S7):**
    - Use them where the next step is another command: errors, next steps, empty states, help, someone else's press.
    - Don't use them in public boards, usage lines, slash descriptions, or text replies for commands that have a text form.
    - At most three in one message.
    - A mention names the subcommand, never only the group.
- **Destructive actions (D1 to D5):**
    - Ask only after every check has passed.
    - The red button names the action ("Delete 25 messages").
    - Only the asker can answer.
    - The question can be answered for 5 minutes. The time is in the custom_id, so no timer is needed and it survives restarts.
    - The question becomes the result.
- **Lists (L1 to L4):** 10 items per page, with Previous / "Page n of m" / Next. A page press reads the data again. Every empty list says how to add the first item.
- **Latency (W1 to W5):** defer at once when the work can take more than a second; for more than 5 s, show progress in words; edit in place.
- **Interactive elements (I1 to I9):**
    - Labels are verbs, at most 20 characters.
    - A disabled button means "not now"; an action that won't come back is removed.
    - A finished message loses its buttons.
    - Someone else's press answers privately and says what they can do instead.
    - The E1 redraw on stale stays.
- **Discord features (section 11, DF1 to DF14).** For each feature: what it is, where the code uses it today, the rule for phase 2, and whether it is owner-visible.
    - The framework derives `default_member_permissions` from `requires`, except for commands that the bot manager role allows: those stay visible, since Discord can't express the role.
    - Server-only `contexts` for every command that needs a server.
    - Autocomplete for every option that names an existing thing.
    - Typed options with limits and channel types.
    - Selects with `default_values`.
    - One modal for a multi-field edit.
    - Timestamps for every moment.
    - `silent` for posts the bot makes on its own.
    - v2 media instead of bare URLs.
    - Buttons instead of reactions for new messages.
    - Localization is out of scope (no translations, no translation layer), but text is written so it can be translated later.
    - The product changes are open questions 5 to 10; the framework work is in F0.
- **v1 → v2 upgrade (M13 to M17).** This builds on what B4 and the framework already do: the next render upgrades an old message in place; v2 never goes back to v1. Each phase 2 task that moves a message with buttons adds a test that an old message upgrades. The B4 follow-ups (`poll: null`, attachments) come first.

## Slash command mentions: how they work

- **Where the ids come from.** `SlashCommandManager.start()` runs after READY. The syncing process (production: the first bot process; development: when `slashCommandServer` is set) reads the ids after its sync. The other processes read them with one GET. `src/lib/slashMentions.ts` holds them per process.
- **Per application.** The ids are always this application's, so the dev and production bots each get their own. The dev bot registers globally, as production does.
- **When an id is missing.** A process can read the list while another is still registering a new command. A missing name then reads the list again, at most every 5 minutes, and the reply meanwhile shows the command in code style.
- **Helpers.**
    - `slashMention(path)`: a `Text` for features.
    - `{SlashMention|path}` in docs markup: a mention in Discord; on the website, code style linked to the command's page; `/path` in plain text.
- **Tests.**
    - `tests/unit/slash-mentions.test.ts`: the store, the fallback, the refresh limit, the markup.
    - `tests/scenarios/slash-mentions.test.ts`: the reply carries the fake Discord's id; a restart keeps it; two bot processes both know the ids.
    - The fake Discord already returned ids from its command routes, so it needed no change.
- **Not done.** The bot registers with per-command POSTs, not a bulk PUT. That is unchanged, since it is outside this task.

## The samples

All four are in `src/bot/features/uxsamples/`. `withUxSamples()` replaces only the answers of four existing commands, and only when `INTERPUNCT_UX_SAMPLES=1` (`src/bot/features/index.ts`). The names, arguments, docs and registration stay the same.

| sample                      | what changes                                                                                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `set prefix`                | the denial names **Manage Server** and the action; asking for the prefix is information, not an error; the success says the new state and what to try; private on slash with a `/help` mention                                 |
| `purge`                     | a usage error with the range and an example; a red v2 confirmation, "Delete 2 messages" / Cancel; only the asker (others: "Only @admin can answer this…"); 5 minutes; the question becomes the result; "Kept 1 pinned message" |
| `autodelete list`           | one container, the count in the heading, 10 per page with Previous / Page / Next; an empty state with a mention; text replies show `ip!autodelete remove`, slash replies show mentions                                         |
| `/play rock_paper_scissors` | a v2 board; labelled buttons (🪨 Rock, 📄 Paper, ✂️ Scissors); the state in words ("has picked"); private answers for a changed pick and a third player, with a mention to start your own; the result in words, no buttons     |

Choices made in the samples (conservative):

- **The samples' helpers stay with the samples.** `commandRef`, `denied` and `code` are in `uxsamples/style.ts`, not in the framework. Phase 2 moves what the owner approves into the framework.
- **Purge on a text command.** The confirmation is a message in the channel, so purge leaves it out of what it deletes. As a result, `ip!purge 100` deletes 99 messages. The sample has no progress message: a button press can't edit its private answer after replying (see the framework gap below).

## Open questions for the owner

1. **Admin answers private on slash?** These are settings changes, lists of settings (`autodelete list`), help, and confirmations. Today they are public. **Recommendation: private** (section 4). It keeps admin work out of the channel, and text commands stay public anyway.
2. **On text commands, name other commands by their text form or by a slash mention?** **Recommendation: the text form** (`ip!autodelete remove 3`) when the command has one. The user is typing text commands, and a mention in a server that restricts slash commands per role or channel leads nowhere. Use the mention only for slash-only commands. The opposite choice would nudge text users toward slash.
3. **Purge confirmation: always, above a number, or never?** Purge is used many times a day. **Recommendation: ask only above 10 messages.** The sample always asks, so that you can see the confirmation.
4. **Internal errors shown even when the server has set command errors to "never"?** **Recommendation: yes.** The code is the only way to find the report, and these errors are rare.
5. **Application emojis (DF10)?** Interaction replies can show the helper servers' custom emojis only where @everyone has Use External Emojis; application emojis work everywhere. Today the markers and the paper soccer pieces (`config/emojis/papersoccer.json`) are emojis on helper servers. Application emojis are per application, like command ids, so the framework would read them at startup and look them up by name. **Recommendation: yes, after F0.** You upload the emojis to both applications; a small task switches `MARKERS`, `{Emoji|…}` and paper soccer to them, keeping the unicode fallbacks. Phase 0 doesn't migrate.
6. **Hide admin commands from members (DF1)?** The framework would register `default_member_permissions` from each command's `requires`. Members no longer see commands they can't use, and server admins can still change it under Integrations. Commands that the bot manager role also allows stay visible: hiding them would hide them from the role's members, who have no Manage Server permission. **Recommendation: yes**, as DF1 describes, in F0.
7. **Offer server-only commands only in servers (DF2, `contexts: ["guild"]`)?** **Recommendation: yes**, for every command with `requires.guild`, in F0. Today they show in DMs and answer "× DMs not supported."
8. **User install (DF2)?** Commands that work anywhere could be installed by a user and used in any server or DM: games, fun commands, the calculator, `/remindme`. **Recommendation: not in phase 2.** Make it its own task afterwards, starting with the calculator, rock paper scissors and a few fun commands. Each command needs checking against the user-install rule (`plans/framework.md` 2.16), and the privacy text needs a line about it.
9. **Private threads for tickets (DF12)?** **Recommendation: not in phase 2.** It changes how servers set tickets up (no category, different permissions) and needs a path for existing ticket categories. Propose it as its own task after the tickets UX work.
10. **New context-menu commands (DF7)?** **Recommendation:** add actions to the existing "interpunct" message menu in phase 2: "Spoiler" in the channels task, "Create ticket from this message" in tickets, "Add to a quote list" in custom commands. Those are not new top-level commands. Add one user command, "inter·punct", that shows the member's info and the quickrank buttons, as its own small task after phase 2. No other new top-level commands.

## Found, for later tasks

- **Framework gap:** a route or element can't edit its answer after the first response (no `followUp`, no "edit original" on `ctx`). So a press can't show progress and then the result in its own private message (W3). Add this in F0.
- The double space after `@user,` in text replies with no marker (survey 13). Fix in F0.
- "Skipped 1 pinned messages", "Succesfully", "occured" and the other typos (survey 12). Each feature's task fixes its own.

## Proposed phase 2 split

**F0 comes first and alone.** The features then go in four waves. Each wave's tasks have no files in common (the groups of `plans/framework.md` §3.3). With one worker at a time, run them in the order listed. Sizes: S is about one session, M is a long session, L may need two.

| order | task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | size                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| F0    | **Framework:** one error style (markers through `tone`, no `× Error:`); requires.ts wording (E2, E3); usage errors (E4); internal errors with a code on slash (E5); `commandRef` (S3); `confirm()` (D1–D5) and `paged()` (L3) helpers; `followUp`/edit original for routes and elements (W3); the double space; application emojis if approved; Discord features: `default_member_permissions` from `requires` (DF1) and `contexts` (DF2) if approved; `min_value`/`max_value`, `min_length`/`max_length` on args (DF4); an autocomplete helper for "existing things" (DF3); suppress-embeds on `Msg` (DF9); `{Timestamp | …}`in docs markup and a timestamp helper (DF8);`with_response` if a feature needs it (DF14). Pinned by new tests first | L   |
| W1    | **Settings** (`/set`, show errors, manage-bot role, `fun`) and **help** (help pages with mentions, onboarding text, docs examples)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | M                                                                                                                      |
| W1    | **Autodelete and autopublish** (lists, add/remove replies, the paused notes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | M                                                                                                                      |
| W2    | **Channels** (purge with confirmation and progress, slowmode, send, spoiler) and **msgtools / welcome / pinbottom** (`/msgs`, warnings)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | M                                                                                                                      |
| W2    | **Tickets** (panels to v2, close confirmation, logs embeds, notices)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | L                                                                                                                      |
| W3    | **Games** (every board to v2 with upgrade tests; one "someone else's press" wording; trivia, randomword, rps, calculator, battleship)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | L                                                                                                                      |
| W3    | **Panels and role buttons** (editor: disabled-as-text buttons, `TODO` previews, overwrite question; role-button answers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | L                                                                                                                      |
| W4    | **Quickrank**, **custom commands and quote lists** (pagination, empty states), **speedrun, emoji, fun, remindme, logging, autoban, debug** (small replies, typos)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | M                                                                                                                      |
| last  | **DOC pass:** docs examples and error pages match the new replies; the DOC2 wording items (`plans/cleanup.md`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | S                                                                                                                      |

Each phase 2 task:

- does the usability redesign (guide section 12, U1–U4), built in full for the owner's review in the demo (no proposal step), then runs the guide's checklist (section 13) on every command it owns;
- for any reply it changes, first pins today's reply, then changes the test with the reason in the commit message, per `CLAUDE.md`;
- removes a sample once its feature lands (the samples' four commands are in W1, W2 and W3).

## Commits

1. Slash command mentions: the per-application ids and the opt-in helpers.
2. Demo: `--ux-samples` and optional flow steps.
3. The samples, their flows and their tests.
4. This report and `plans/ux-style.md`.

Checks: `npm test` passed on the final tree (SQLite). `npm run lint`, `npm run knip` and `npm run format:check` pass on each commit. The suite was not run on Postgres: the database layer isn't touched.
