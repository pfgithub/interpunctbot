# DOC1 review

Reviewer's report on `claude/cleanup-DOC1` (35aca88), 2026-12-11. Review branch `claude/cleanup-DOC1-review`.

## Verdict: BETTER

The docs are clearly better than on `main`. The `/help` overview and the new `/help/start` page tell a server admin what each topic is for and what permissions to give, and the error replies now say what's wrong and how to fix it. `plans/docs-content.md` is accurate everywhere I checked. Nothing must be fixed before merging. I fixed two small gaps in `/help/start` (below).

## Checks

On 35aca88 and on the review head: `npm test` (50 files, 511 tests), `npm run lint`, `npm run knip`, `npm run format:check` and `npm run website:build` (link checker: 247 pages OK) all pass. I read the built `/`, `/help/`, `/help/start/`, `/errors/perm/`, `/help/autoban/` and `/help/slash-commands/` pages.

## 1. Accuracy

Checked against the code, `help.ts`:

- Invite: `website/redirects.json:4` asks for `permissions=3072` (View Channels + Send Messages). Correct.
- Permissions each feature needs: purge and autodelete need Manage Messages (channelmanagement.ts:295, fancy autodelete checks); slowmode needs Manage Channels; emoji restrict needs Manage Expressions (emoji.ts:138); role buttons and quickrank need Manage Roles and a higher role (`permWeCanManageRole`); autoban needs Ban Members and must outrank the member (index.ts:563-572). All correct.
- Tickets said only "Manage Channels". `ticket invitation` also needs Add Reactions and Manage Messages in the invitation message's channel (ticket.ts:661-676). **Fixed** in 5cc5eba.
- "Who can change settings": `manage_bot` means Manage Server or the bot manager role (Info.ts, requires.ts:116). Correct.
- Mentioning the bot works as a prefix (index.ts:802-804). Fun is on by default (Database.ts:570). Both correct.
- "To hide error messages from members, use set showerrors" claimed too much: `Info.error` ignores the setting for slash commands (Info.ts:483). **Fixed**: the page now says "text command error messages". I didn't claim that slash errors are always private, because once an interaction has been acknowledged, `errorAlways` replies in the channel.
- Autoban page: the name used is nick → global name → username (index.ts:545-550), matching is case-insensitive, and a failed ban is silent because `addError` does nothing (Database.ts:597). Correct.
- Error pages: the new replies match when they fire. `memberCanManageRole` also accepts a role at the same position as yours and gives Administrators a pass, so "isn't below your highest role" is true whenever the error shows.

`plans/docs-content.md`: I spot-checked 25 entries against the code and tests, and all were accurate:

- autodelete add, channel, prefix, user, role, textonly, list and remove (including the different text and slash permission checks, the limit of 30, and textonly skipping bots)
- ticket category (the "must be empty" check is commented out at ticket.ts:541), ticket invitation, ticket welcome
- set prefix (alias, replies), set managebotrole, set showerrors (alias `set show errors`, text commands only)
- purge ("messages" is always plural: messages.ts:607), slowmode set, send
- rank (the sub-N rule, manager-role bypass, cache-only lookup)
- grantrolebtn, newpanel, editpanel, sendpanel
- command add, command remove (not lowercased: quote.ts:351)
- remindme (the slash form has no fun check), vote (ends 60 s after the last reaction: fun.ts:1171)

## 2. Writing

- The rewritten pages are short, in the second person, slash-first, and use Discord's names for permissions. The before/after examples in the style guide are good.
- `plans/docs-style.md` (88 lines) is sensible and not over-long. One small tension: it says to write out "Who can use it" only when there's more to say, but many entries in docs-content.md spell it out anyway. That's fine for now, because the generated permission line doesn't yet cover text and slash forms that check different things.
- Nit: `{Interpunct}` renders as a mention in Discord, so "Add @inter·punct with the invite link" reads a little oddly in `/help start`. This is the existing convention, so I left it.
- Nit: the `/404` docs page isn't the site's 404 (Astro's `404.html` is), so that rewrite changes nothing users see.

## 3. Behaviour

The `help.ts` diff changes only text. It adds one new page (`/help/start`) and deletes a dead comment. No command, route, id or custom_id changed. `sitegen.ts` only reorders the sidebar and adds "getting started". The test diffs only update expected text (the new overview, error texts and the `help` description); some inline snapshots were re-indented by vitest. `help start` works: `/help/start` is found through `autoResolution` before any command lookup, and no command is named `start`.

## 4. Privacy policy and terms

The `/privacy` and `/tos` page sources are byte-identical to `main` (I compared hashes of each page block).

## 5. The worker's findings

All seven are real:

1. **Subcommands shown as text-only:** real. `/set prefix` has no `route` (SlashCommandManager.ts:1058), so `collectSlashForms` records it as `prefix` (SlashCommandManager.ts:1438), and `set prefix` renders as `ip!set prefix` even on `/help/start`. `/set fun` → `fun` happens to be correct.
2. **libfancy commands not linked to docs:** real. They are registered through `registerFancylib` and never go into `slashFormOfTextCommand`. The built `/help/start` and command pages show `autodelete`, `remindme` and `spoiler` with only their text form.
3. **Ticket welcome placeholders:** real. The slash option promises "Mention and Name in curly brackets work" (SlashCommandManager.ts:1205), but the welcome is sent as is (ticket.ts:902-907). Only the doublejoin and selfassign templates replace `{Mention}`/`{Name}` (ticket.ts:835-849).
4. **Panel name ignored:** real. `search` is passed in (tictactoe.ts:2715, 2738) but never read in `PanelEditor.init` (paneleditor.ts:1862-1870).
5. **Battleship:** real. The Ready button's callback returns the unchanged state (battleship.ts:355-362), so the game never leaves setup.
6. **Purge example:** real. The text-form recorder takes the first bot message (tests/scenarios/docs-examples.test.ts:177-185), which for purge is the "Deleting N messages..." progress message (channelmanagement.ts:122). The hand-written example "deleted 1 message." is also wrong: the reply always says "messages".
7. **Log files kept when the bot leaves:** real. Guild deletion calls `Database.deleteAllData` (guildDeletion.ts:116), which doesn't touch `logs/<guild>.log`. Only `log disable`/`log reset` delete those files (logging.ts:45-50). This matters for the privacy policy only if such files still exist in production: worth one `ls` on the server.

## Not must-fix, for the ports

- The tickets entry already says this, and it's worth carrying into the port: creating a ticket copies the category's permission overwrites, and Discord rejects overwrites that grant permissions the bot doesn't have unless the bot has Manage Roles. Real servers can therefore need more than Manage Channels.

## Commits on the review branch

- 5cc5eba Getting started: tickets' invitation permissions; showerrors is text-only
- (this file)
