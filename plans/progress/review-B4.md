# Review of B4 (the framework ready for current Discord features)

Reviewed `claude/cleanup-B4` at 4494a84 against `origin/main` (4be977b; merge base 5c7c06d). Fixes are on `claude/cleanup-B4-review` (based on 4494a84).

**Verdict: BETTER than main.** Nothing user-facing changes, and I checked that more widely than the worker's snapshot does (below). The new message model matches Discord's documentation everywhere that matters for current use. The worker's claim that the modal components are released is correct. There was one must-fix, in the user-install rule, and it is fixed on this branch. Everything else is a follow-up.

## Must-fix (done on this branch)

1. **A user-installed command run in a server without the bot got a `ctx.guild`** (c424e7f). With `install: { integrationTypes: ["user"] }`, Discord can run the command in any server the user is in. The interaction then has a `guild_id`, so `ctx.guild` was that server, with `settings` (a `Database` row for a guild that never added the bot). Nobody's permissions can be checked there, which is why B4 refuses `requires.guild/fun/runner/bot` for such commands. A handler could still read or write that server's settings. A command with `contexts: ["guild"]` and only user install was also answered "× DMs not supported." in such a server if the guild was dropped.

    **Fix:** for slash commands with `install` that runs outside the bot's guilds, `ctx.guild` is undefined unless `authorizing_integration_owners["0"]` is the interaction's guild. Discord leaves that key out where the bot isn't installed. Commands without `install`, routes and elements keep the interaction's guild, so nothing existing changes (no production command sets `install`). There is a unit test, written first and failing before the fix. `checkInstall` and the interaction path now share `runsOutsideBotGuilds`.

## 1. No user-facing change

- **The wire snapshot came first and never changed.** `git log -p` on `tests/unit/framework/__snapshots__/wire.json` shows one commit: db35ec0, which created it before any framework change. The test file changed twice, and neither change touched the expected output:
    - f8ac524 records `edit` and sends through `wireView`. For a `Msg` that is `wireMessage`.
    - The merge b28ced4 spreads `ctx.discord` and adds `schedule` for B2.2's facade.
- **It didn't cover the features merged since:** settings, autoban and tickets. I added `tests/unit/framework/wire-snapshot-features.test.ts` (f527c9c), built the same way. It covers:
    - every slash and text command, with and without arguments, as owner and as member, and alerting;
    - autocomplete;
    - CREATETICKET when not set up, when set up, with every option, and in a DM;
    - the created channels with their overwrites, the reactions, the scheduled autoclose, and the rows written.

    The snapshot was **generated on main** (at the merge base and at origin/main; both give the same file). On B4 it is **byte-identical**.

- **Slash sync payload:** I dumped `registeredSlashCommands()` (the whole sync body: old commands and framework commands) from the built bot at main, at the merge base and on the branch. All three are **byte-identical** (17,908 bytes, same key order). The registration-order snapshot is unchanged too.
- **Beyond the snapshots:** I logged every non-GET request body the fake Discord received across the whole scenario suite (46 files) at the merge base and on B4, keyed by test, with ids, timestamps and error codes normalised. Every difference is one of:
    - randomness: minesweeper, bubblewrap, randomword, pong's miss, generated command names;
    - timing: vote reaction counts, and one request attributed to the neighbouring test;
    - the new test-only feature's `/fwtest` registration.

    Nothing a production command sends differs. (Against origin/main the differences are main's vote/vote2 removal, which B4 hasn't merged yet.)

## 2. Correctness against Discord

I checked against discord-api-types 0.38.62 (in node_modules, the latest 0.38) and the docs repo, discord/discord-api-docs `main` at b7cd95f (2026-12-10).

- **IS_COMPONENTS_V2 rules — correct.** Content, embeds, poll and stickers are forbidden with the flag (resources/message.mdx, Create Message). The flag can't be removed. `wireLayout` never sends content, embeds or poll. An interaction update of a v2 message with a legacy `Msg` throws before sending. A deferred reply sets the flag on the PATCH of `@original`, which is what the docs require: with type 5, "the only valid message flag you may use is EPHEMERAL … you must do that with the edit original response endpoint".
- **Limits — correct.**
    - 40 components and 4000 text characters per message.
    - Sections: 1–3 texts plus an accessory. Galleries: 1–10 items.
    - Legacy messages: 5 rows, 5 buttons per row or one select.
    - Selects: 25 options; 100 characters per label, value and description; 150 for the placeholder.
    - Modals: 1–5 components, title and label 45 characters, label description 100.
    - Embed limits as documented.

    The docs don't say what counts toward the 40. The framework counts every component at every depth, accessories included, which is the safe reading.

- **v1 → v2 upgrade on edit (`content: null, embeds: []`) — correct for PATCH channel message**: "For `content` and `poll` this is `null`. For `embeds` and `sticker_ids` this is `[]`." Follow-ups:
    - The webhook edit docs (used for `@original` after a deferred update) word it as "must be set to `null`" for embeds. Discord almost certainly accepts `[]` (it clears embeds on every edit). This is unverifiable here; try it once on a dev bot before the first port relies on a deferred upgrade.
    - **Polls:** the upgrade doesn't send `poll: null`. Upgrading a legacy message that has a poll will 400. No element sends a poll; document the limitation or refuse it in `upgradesMessage`.
    - **Attachments:** the docs don't say what happens to them. An edit keeps them unless `attachments` is sent, and a v2 message shows only attachments referenced by components, so earlier uploads stay on the message but hidden. That is harmless today; the port guide could say so.
    - Stickers: the bot never sends any.
- **Select menus — correct.**
    - `default_values` is `{id, type}`, with `user`/`role` on mentionable selects and only `user`, `role` or `channel` on the others.
    - String selects use `option.default`, not `default_values`.
    - `channel_types` is right.
    - `required` exists only in modals (Discord ignores it in messages), and `disabled` is excluded from modal selects.

    Not checked by the framework: whether the number of defaults is within `min`/`max`, and the rule that a modal select with `required` must have `min_values` ≥ 1. Discord would 400 on either.

- **Modal components — shapes correct**, and the submission parsing matches the documented Label response `{type: 18, component: {type, custom_id, value | values}}`:
    - Label (18): `label`, `description`, `component`.
    - Text Display (10) at the top level.
    - File Upload (19): `min_values`, `max_values`, `required`, `file_types`; its values are attachment ids resolved through `resolved.attachments`.
    - The legacy text input still goes in an action row. That is deprecated but allowed, and kept for byte-identity.
- **Radio group (21), checkbox group (22), checkbox (23) — released.** They are in components/reference.mdx with no preview, beta or experimental marking. The changelog entry is "Radio Groups, Checkbox Groups, and Checkboxes in Modals", **February 12, 2026**. The shapes match:
    - radio group: 2–10 options, its value is a string or `null`;
    - checkbox group: 1–10 options, `values` may be `[]`;
    - checkbox: `value` is a boolean, and it can't be required.

    No change needed.

- **integration_types / contexts / localizations / attachment — correct.**
    - Integration types 0 and 1, contexts 0, 1 and 2; both are sent only when set, so Discord's defaults hold otherwise.
    - Subcommands must agree, since these are top-level fields.
    - `name_localizations` and `description_localizations` are on the command and subcommands.
    - `file_types` on attachment options is documented (changelog of August 5, 2026).
- **Premium buttons (`skuId`)** were added without being in the brief. They match the types; no current use.

## 3. Safety

- **Escaping:** every new markdown surface takes `string | Text`, and a string goes through `escapeMarkdown`. That covers embed title, description and field names and values; layout text blocks and section texts; and modal text displays. Plain-text surfaces that Discord doesn't render as markdown or mentions are sent verbatim: embed footer and author name, select placeholder and option labels, labels, poll text, media alt text. Nothing new lets user text format, link or mention.
- **Pings:** `wireLayout` adds the pings of every `Text` it renders (top level, in containers, in sections) to `allowed_mentions`. Embed pings are dropped (Discord never pings from embeds). Text command layout replies put the author's ping in the prefix only when alerting, as legacy replies do. The `allowPings` guard in the scenario harness is untouched.
- **custom_ids:** selects go through the same `positioned(index, customId)` and `checkCustomId` as buttons, counted over the whole message or layout. Element `on` actions resolve through the same `resolveAction` and `customId(el, row, on)`. A select press takes the same `pressElement` path, so the stage compare-and-set is unchanged. Values are appended to the decoded parts as modal text inputs already were, never re-split, so a value containing `|` can't inject parts.

## 4. User install and DM rule

- The definition-time check refuses `requires.guild`, `fun`, `runner` (including `bot_owner`) and `bot`, and guild arguments, for both the slash and text requirement sets. No permission check is skipped: a command that would need one can't be declared.
- `ctx.guild` undefined: autocomplete and command runs both use `handlerGuildId` now. After the fix it is undefined in DMs and in servers without the bot. The definition rule means `checkRequires` never needs the guild for these commands. `ctx.schedule` already refuses outside a guild.
- Not covered, and fine for now: buttons on a reply sent in a DM or in a server without the bot answer "× DMs not supported." when pressed, because elements and routes don't opt in. Document this before a user-installed command posts components.

## 5. The fake Discord

It refuses the following, which is what Discord refuses:

- content, embeds or poll with the flag;
- removing the flag;
- setting it on an edit without clearing the content and embeds the message has (only the fields in use, matching "any of the used … fields");
- more than 40 components;
- v2 component types without the flag;
- more than 5 legacy rows.

It checks interaction replies, updates, followups, `@original` edits (against the source message after type 6/7) and channel messages. It isn't stricter than Discord anywhere I found. It is looser in a few places, none of which hides a framework bug, because the framework never sends these:

- `content: ""` passes with the flag;
- a poll isn't required to be nulled on upgrade;
- stickers aren't modelled;
- the webhook-edit `null` vs `[]` wording isn't modelled.

## 6. API for the ports

- The port guide in `plans/progress/cleanup-B4.md` is clear: embeds with `raw()` for byte-identity, the select examples with decode, and the `min: 1, max: 1` note for gamelib JSON. Two corrections:
    - "Such a command runs in DMs with `ctx.guild` undefined" should say "in DMs and in servers without the bot" (this branch).
    - Add the poll-upgrade and hidden-attachments notes above.
- **The required `DiscordFacade.edit`** breaks only hand-written facade fakes in ports in flight: a type error, fixed by spreading `testCtx().discord` or adding `edit`. That is acceptable and better than an optional method every caller must check. No fake on main needed changes beyond what B4 did.

## 7. Checks (at this branch's head)

- `npm test` on SQLite: 70 files, 680 passed and 1 skipped.
- `TEST_PG_URL=… npm test` on Postgres 16: 70 files, 681 passed.
- `npm run lint`, `npm run knip`, `npm run format:check`: pass.

Before the fixes, `npm test` at 4494a84 on SQLite gave 69 files, 678 passed and 1 skipped.
