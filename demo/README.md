# Demo

A local server that runs the real bot against the fake Discord the tests use (`sim/fake-discord.ts`) and shows it in a Discord-like page in the browser. You can use the bot there as one of a few users with different permissions, play scripted **flows**, and run two builds of the bot (two git refs) side by side to compare them.

It runs on **Linux and WSL** only (not on Windows itself). It is local: it listens on `127.0.0.1`, needs no Discord account or token, hosts nothing and never deploys. Custom emoji are images from Discord's CDN, so the page shows them only when the browser is online; without that it shows their `:names:`.

## Running it

```bash
npm ci
npm run demo                                   # this checkout, the playground (no steps)
npm run demo -- --flow story-messages       # start with demo/flows/story-messages.json
npm run demo -- --before origin/main           # origin/main next to this checkout
npm run demo -- --before v1 --after my-branch  # two refs
npm run demo -- --ux-samples                   # the UX style guide's samples next to the bot as it is
npm run demo -- --help
```

Then open <http://127.0.0.1:4321/> (on WSL, in a browser on Windows: WSL forwards the port). Ctrl+C stops it.

| option                      | what                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--flow <name>`             | the flow to start with (default: the playground, no steps)                                                                                                     |
| `--before <ref>`            | compare: this git ref on the left …                                                                                                                            |
| `--after <ref>`             | … and this one on the right (default `.`, the working tree as it is)                                                                                           |
| `--rest-ms`, `--gateway-ms` | the latency (below)                                                                                                                                            |
| `--timer-scale <n>`         | make the bot's timers of 1 s or more n times shorter (`sim/start-bot/fast-timers.cjs`), e.g. to see an autoclose without waiting                               |
| `--test-features`           | also load the test-only commands (`tests/fixtures/features`): `fwnew flip` and `fwnew card` show components v2 layouts, selects and a modal of labelled inputs |
| `--ux-samples`              | this checkout twice: as it is on the left, with the UX style guide's samples (`demo/features/ux-samples`, `plans/ux-style.md`) on the right                    |
| `--port <port>`             | default 4321                                                                                                                                                   |
| `--cache-dir <dir>`         | where the refs' worktrees go (default `~/.cache/interpunctbot-demo`)                                                                                           |

Each side is a fake Discord with the bot connected to it, exactly as in the scenario tests: the edge (`src/edge`) with the token, a bot process behind it, a fresh SQLite database. The working tree is built with `tsc` at start. A ref is checked out as a detached `git worktree` in the cache directory (one per commit, kept for next time), with `node_modules` linked from this checkout when its `package-lock.json` is the same (`npm ci` otherwise), and built once. A ref must be from after the edge was added. `git worktree prune` after deleting the cache directory forgets them.

## The page

- **Left:** the server's channels (only those the current user can see) and the users you can act as. The default world has `owner` (the server owner), `admin` (a role with Administrator) and `member` (no roles). After a flow step, the page shows what that step's user sees, in its channel.
- **Middle:** the channel, as the current user sees it, with a chat box under each side (click one to type there; with "actions go to both sides" unticked, what you type goes to that side only): their ephemeral messages and nobody else's. Type a message and press Enter for a text command; type `/` to pick a slash command, then fill in its options (user, channel and role options are lists; autocompleted options ask the bot as you type). `@name`, `#channel`, `@Role` and `:emoji:` in what you type become real mentions. Click buttons, open selects and overflow menus (**⋯**), open collapsibles, hover a message for **😀+** (add a reaction), or right-click it (or its hover bar's **⋯**) for a menu with **Add Reaction** and **Apps** › the message commands (neither on ephemeral messages, as on Discord). A modal the bot opens appears over the page. With two sides, each side's channel is shown next to the other; what you do goes to both (untick "actions go to both sides" to act on one).
- **Right:** the flow (pick one, **Next step**, **Play**, **Restart** builds a new world), the latency, what you did as a flow (**Copy as a flow**, **Download**) and the log of each side: the steps, every REST call the bot made with its status, the gateway events it got, its output, and errors (a route the fake doesn't have, a response Discord would refuse).

Every message has a **{ }** in its hover bar, and a modal has two buttons in its head: **Copy JSON** (the message or modal as the bot sent it) and **Open in editor** (below).

Everything the page does reaches the bot as Discord would send it: a `MESSAGE_CREATE` for a message, an `INTERACTION_CREATE` for a slash command, button, select, modal submit, autocomplete or Apps command, a `MESSAGE_REACTION_ADD` for a reaction. The demo never uses the bot's own APIs (no `testCtx`), so any two commits can be compared.

## The components editor

`/editor` on the demo's page, or `npm run demo -- --editor` on its own (http://127.0.0.1:4322/editor, no bots): a message or a modal drawn as the demo draws it. Click any part (a text, a button, a container, a field, the title) to edit it in a popover beside it; its breadcrumbs select what it's in (or Esc). Drag a part to move it, and the palette on the left adds parts by drag or click. Where a part can go is what Discord allows (no container in a container, five buttons to a row, three texts to a section, ten images to a gallery), and some places reshape what's there:

- Drop a button to the right of a text and the two become a section; drag the button out, or delete it, and the section goes. Delete or drag out the section's last text and it becomes a row with the button.
- An image dropped on its own makes a gallery, and images move within and between galleries. Dropped to the right of a text, it becomes that section's thumbnail, and can be dragged back out.
- Click a string select to open its dropdown: its options are parts of their own, dragged in from the palette, reordered and edited one at a time. An overflow menu (**⋯**, components v2) opens the same way: its items, in groups, are dragged in from the palette while it's open, eight at most.
- A collapsible's parts each hold blocks, as a container does (no container or collapsible inside). Its parts are dragged in from the palette, and a part left empty stays, to drop into.

Each spot an item could land is laid out in full and the drag snaps to the nearest, so starting a drag moves nothing and the layout only changes to show where the item would go. The popover duplicates (Ctrl+D) and deletes (Delete). The JSON goes in by **Paste JSON** or Ctrl+V anywhere (a message, a modal, a list of components, an interaction response or a Discohook export) and out by **Copy JSON** or Ctrl+C with nothing selected; **{ }** shows it all, editable. The top bar says what Discord would refuse (40 components, a section without an accessory, …). The last document stays in the browser (localStorage), with undo and redo. Buttons do nothing: it's for the layout, not the actions. The canvas is React and SVG, dragged with [dragology](https://github.com/declarative-dragging/dragology); the server bundles it with esbuild at `/ui/editor.js` (all three are dev dependencies).

## Latency

The fake delays every REST call by `restMs` before answering and every gateway event by `gatewayMs` before the bot gets it (`sim/fake-discord/latency.ts`; events stay in order). The defaults, `DEMO_LATENCY`, are **150 ms per REST call** and **50 ms per gateway event**, about what a bot sees from real Discord: a command that makes three REST calls takes about half a second, as it would in production. They can be changed with `--rest-ms` and `--gateway-ms` or on the page while it runs. The tests run with none (`discord.latency.set(...)` to add some; `discord.latency.routes` sets a delay for one route).

## Flows

A flow is a JSON file in `demo/flows/`: a **world** and **steps**. The same file runs on the page (step by step, or played) and in vitest: `tests/scenarios/flows.test.ts` runs every flow against the real bot, fails if a step fails, and snapshots what each channel shows at the end.

A flow is a **user story**: what someone wants to get done, and how they do it on the bot before a change and after it, step by step, so the two can be watched side by side like a video. The story is a list of **rows**. Where the two ways differ, a row pairs what the user does on the bot before the change (`before`) with what they do after it to get to the same point (`after`), and the viewer steps through the left side's part, then the right side's equivalent, then the next row. A side's part is one step or a list of them, so "type `ip!builder`" on the left can stand against "right-click the message, pick the command, fill in the form" on the right. A row with a single step is shared: both sides do it (typically an `expect` that the outcome is the same). With two sides the left one plays `before`, the right one `after`; a single side plays `after`, and so do the tests: the `before` side is the bot before the change, which may no longer have its commands. Stories use slash commands, which are what a user finds (the text commands are for flows about them). A side can look things up in the bot (`/help`) where a command and its description in the slash menu aren't enough, and a side that can't get there at all gives up with `giveUp` (its later steps are skipped).

```json
{
	"note": "Writing the welcome message.",
	"before": {
		"slash": "msgs user_join set",
		"options": { "channel": "welcome", "message": "Welcome {Mention}!" }
	},
	"after": [
		{ "click": "Edit" },
		{
			"submit": {
				"Channel": ["welcome"],
				"Message": "Welcome {Mention}!"
			}
		}
	]
}
```

**Keeping the two sides in sync.** A row must have both `before` and `after`, or the flow doesn't load (and the flow tests, which load every flow, fail): a step can't sit on one side without saying what the other side does at the same point. When one side has nothing to match, it says why with `{ "nothing": "why" }`, which the page shows on that side. To split one action across rows, `"draft": true` on a `send` or `slash` types it without sending it (`{ "enter": true }` sends it later), and on a `submit` fills in the form without submitting it (a later `submit`, often `{}`, adds its own fields and submits). So "left types the command, right fills in the form, left sends, right saves" is two rows:

```json
[
	{
		"before": { "send": "ip!command add builder", "draft": true },
		"after": [
			{ "menu": "interpunct" },
			{ "click": "Save" },
			{ "submit": { "Name": "builder" }, "draft": true }
		]
	},
	{
		"before": { "enter": true },
		"after": { "submit": {} }
	}
]
```

In the page's step list a row shows each side's steps under it, its `note` above them.

**Playing a flow.** **Next step** (or → or Space) plays one step: in each row the left side's steps (before) one per press, then the right side's (after); a shared step plays once per side. When a side has several steps in a row, its caption counts them ("2/3") and the step list marks the one that plays next. The page plays it as the user would do it, and every change on the page is something the mouse does: it clicks the user under **Act as** and the channel when the step's are others, types into that side's chat box (a slash command picked from the command list, then its options) and shows Enter being pressed, opens a select and clicks its options, fills in a form field by field, right-clicks a message and goes through **Apps** to the command, and shows Discord's own Create Channel and Edit Channel dialogs for `createChannel` and `editPermissions`. A caption over each side says which step it is playing, then whether it worked (✓ or ✗, with the step's `note`), and **Next step** pulses when the next one can go; a check outlines the message or channel it looked at. **Next step** during an animation finishes it at once; **Play** plays the steps one after another.

**Taking over.** Click anything on the page, during an animation or between steps, and the flow stops for you: the step being animated doesn't run, and what's typed in a chat box or a form so far stays (click the box to carry on with it). Once you act, the page offers **Back to the flow here**, which rebuilds the world and plays the flow, without the animations, up to where it was. Click a step in the list to go to it the same way.

```json
{
	"name": "Open a ticket",
	"description": "Shown next to the flow on the page.",
	"world": {
		"guild": "Demo server",
		"botPermissions": "all",
		"roles": [{ "name": "Admin", "permissions": ["Administrator"] }],
		"channels": [
			{ "name": "general" },
			{
				"name": "TICKETS",
				"type": "category",
				"overwrites": [
					{ "for": "@everyone", "deny": ["ViewChannel"] },
					{ "for": "@bot", "allow": ["ViewChannel"] }
				]
			}
		],
		"users": [
			{ "name": "owner", "owner": true },
			{ "name": "admin", "roles": ["Admin"] },
			{ "name": "member" }
		],
		"emojis": ["party"],
		"messages": [
			{
				"in": "general",
				"from": "member",
				"content": "here before the bot"
			}
		],
		"setup": [
			{
				"as": "owner",
				"in": "general",
				"send": "ip!ticket category TICKETS"
			}
		]
	},
	"steps": [
		{ "as": "owner", "in": "general", "send": "ip!createticketbtn Ticket" },
		{ "as": "member", "click": "Ticket" },
		{ "expect": { "channel": "ticket-{member.id}" } },
		{
			"in": "ticket-{member.id}",
			"expect": { "last": { "from": "bot", "contains": "@member" } }
		}
	]
}
```

**World.** Everything is optional; leaving out `roles`, `channels` or `users` gives the default world's (`DEFAULT_WORLD` in `sim/flow/world.ts`: Admin, #general, owner/admin/member). In place of the object, `world` may name a preset (`WORLD_PRESETS` in `sim/flow/format.ts`): `"you"` is the default world with one user, `you`, its owner; `"alice and bob"` has `alice` (the owner) and `bob`. Most examples use one. Permissions are the names of `PermissionFlagsBits` (`ManageGuild`, `ViewChannel`, …); `botPermissions` defaults to everything but Administrator. An overwrite is `for` a role name, `@everyone`, `@bot` (the bot's role) or a user name. Channel `type` is `text` (default), `category` or `announcement`; `parent` puts a channel in a category. `messages` were there before the bot joined (no gateway event); one `from` `"@bot"` with `components` (as Discord sends them) is a message an older version of the bot posted, with its buttons. `systemChannel` names the channel where Discord posts "X joined the server" (the server has none by default). `external` answers the third-party sites the bot asks (a quote list's pastebin.com paste, trivia's opentdb.com, random word's dummyimage.com, speedrun.com; `sim/start-bot/no-network.cjs` lists the sites), by `"host/path?query"` (a key ending in `*` matches what starts with the rest): a JSON value is sent as JSON, a string as text. Settings are what `setup` does: steps run before the flow, usually the owner configuring the bot with its own commands (there is no other way in at the protocol level). When the bot before the change sets something up differently (a command it has replaced), a setup row pairs the two like a story's row: `{ "before": …, "after": [ … ] }`.

**Steps.** Each step has one action. `as` (a user) and `in` (a channel) default to the previous step's; `note` is shown on the page; `"wait": false` doesn't wait for the bot; `"draft": true` on a `send` or `slash` types it without sending it, and on a `submit` fills the form without submitting it (above); `"replyTo": { "contains": "text" }` on a `send` sends it as a reply to that message (picked like `on`, below); `"optional": true` on a `click`, `select`, `react`, `menu` or `submit` skips the step, instead of failing it, when no message has what it needs, or no form is open (a button that only one of two builds shows).

| action                                                             | what Discord sends                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"send": "ip!help"`                                                | the user's message                                                                                                                                                                                                                                               |
| `"slash": "msgs send", "options": { "to": "!" }`                   | a slash command; the words after its name pick the subcommand (group); user, channel and role options take names                                                                                                                                                 |
| `"click": "Join Game"` or `"click": 2`                             | a button press, by label (or emoji, or `":emoji: label"`, or custom_id) or by position in the message                                                                                                                                                            |
| `"select": ["Admin"], "placeholder": "Roles"`                      | a select menu choice: option labels or values, or users', roles' or channels' names for those selects                                                                                                                                                            |
| `"submit": { "Message": "hi" }`                                    | the modal the bot last opened for this user, submitted; fields by label or custom_id (text, choices as labels, `true` for a checkbox, `#RRGGBB` or `""` for a color picker, files); a required field left empty fails the step, as Discord won't submit the form |
| `"react": "👍"` or `"react": ":party:"`                            | a reaction                                                                                                                                                                                                                                                       |
| `"menu": "interpunct"`                                             | a message command (Apps → interpunct)                                                                                                                                                                                                                            |
| `"pause": 1000`                                                    | nothing, for this long                                                                                                                                                                                                                                           |
| `"join": "newbie"`                                                 | a new user with this name joins the server (`GUILD_MEMBER_ADD`)                                                                                                                                                                                                  |
| `"leave": "newbie"`                                                | the member leaves the server (`GUILD_MEMBER_REMOVE`)                                                                                                                                                                                                             |
| `"createChannel": { "name": "support", … }`                        | the user makes a channel in Discord's own settings, as a world channel (`CHANNEL_CREATE`)                                                                                                                                                                        |
| `"editPermissions": { "channel": "support", "overwrites": [ … ] }` | the user sets a channel's permissions in Discord's own settings; the overwrites replace its own (`CHANNEL_UPDATE`)                                                                                                                                               |
| `"enter": true`                                                    | the message or slash command a `"draft": true` step typed, sent                                                                                                                                                                                                  |
| `"nothing": "why"`                                                 | nothing: a row's side that has nothing to match the other side's steps; the page shows why                                                                                                                                                                       |
| `"giveUp": "why"`                                                  | nothing: on a row's side, the task can't be done this way; the side's later steps are skipped                                                                                                                                                                    |
| `"expect": { "last": { … }, "channel": "name" }`                   | nothing: a check (below)                                                                                                                                                                                                                                         |

`click`, `select`, `react` and `menu` act on a message in the channel: by default the newest one the user sees that has what the step needs (for `react` and `menu`, one that isn't ephemeral: Discord allows neither on those); `"on": { "from": "bot", "contains": "text", "last": 2 }` picks another (`last: 1` is the newest message).

After an action the runner waits for the bot: until it has made a REST call and then made none (and had none in flight) for a while (250 ms plus twice the latency), or for a second or so if it does nothing. A step whose bot is still busy after 15 s counts as timed out.

**Checks.** `expect.last` looks at the newest message the user sees in the channel: `from` (`"bot"` or a user), `contains` (a string or a list, matched against the message's text as the transcript shows it: `@member` for mentions, `:name:` for custom emoji), `ephemeral`, and `buttons` (every button's label, in order). `expect.channel` checks a channel with that name exists.

**Templates.** In any text: `{member}` is the user's mention and `{member.id}` their id, `{#general}` and `{#general.id}`, `{@Admin}` and `{@Admin.id}`, `{:party:}` a custom emoji, `{guild.id}`. Anything else in braces is left as it is (so the bot's own placeholders like `{Mention}` work). A channel name may use `*` to match any text.

**Adding a flow.** Write the JSON in `demo/flows/` (or record one on the page: **Copy as a flow** gives the world and what you did, with mentions as templates), add `expect` steps for what matters, and run `npx vitest run tests/scenarios/flows.test.ts -u` once to write its snapshot; check the snapshot reads right before committing it. Flows run in the bot test suite, so a flow that pings @everyone or a role needs `"allowPings": true`, and like the other tests it fails if the bot calls a route the fake doesn't have. A flow in `demo/flows/examples/` is a command's example on the website: `command` names the command, `form` (`"slash"` or `"text"`) the form it uses when the command has both, and `description` what the world has set up; `tests/scenarios/help-site.test.ts` plays it and draws each step as the member took it (`demo/ui/frames.ts`), and `plans/docs-style.md` says what makes a good one.

## Matching Discord's styling (`ip!styles`)

The demo's message styles (`demo/ui/style.css`) are the computed values of Discord's "midnight" dark theme, copied from a page of these samples saved from the Discord web client (2026-12-11; the saved page isn't in the repository). Menus, modals and the light theme aren't captured yet and are a best guess: `plans/demo-style-capture.md` lists what to copy and where it goes. To capture again (another theme, or after Discord changes), run the hidden fun command `ip!styles` in a real server with a test bot: it posts one labelled sample of every message feature the bot uses or plans to use, and its buttons, selects and forms work. The code is `src/bot/features/styles/`; the same commands work in the demo, so the two can be compared side by side.

### Commands

In the test bot's server, with fun on (the default), in a channel where the bot can send messages, embed links and attach files. With another prefix, use it instead of `ip!`.

```
ip!styles
ip!styles markdown
ip!styles mentions
ip!styles replies
ip!styles embeds
ip!styles buttons
ip!styles layouts
ip!styles interactions
ip!styles games
ip!styles errors
ip!styles errors failure
ip!styles errors permission
ip!styles errors internal
ip!styles errors oops
```

Then:

- On the `interactions` message, press every button and open the three forms. Then right-click the message (or tap and hold it), then **Apps → interpunct**: the message context menu, which answers privately with its actions.
- On the `games` boards, have a second account press a button (join, pick).
- On the `errors` message, press the three buttons.

Notes:

- The reply markers and game emojis are custom emojis on the production bot's emoji servers. A bot that isn't in those servers shows them as `:success:` text; the images in galleries, thumbnails and embeds load from Discord's CDN by id either way.
- Each topic posts 1 to 10 messages; Discord's rate limit spaces them out (a few seconds for the larger topics). The bot shows "typing" meanwhile.
- `replies` ends with two text command replies (warning, then success). Because other messages came in between, they alert: the bot pings you and reacts ⚠ and ✅ on your command. The `errors <kind>` replies alert only when they aren't the answer to the channel's latest message within 3 seconds, so send another message quickly to see the ❌ reaction.
- Nothing is reported by the internal error samples: they use the framework's error texts with a new code that no report has.

### Topics

| topic          | messages | samples                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdown`     | 6        | 1 headings `#`/`##`/`###` and `-#` subtext; 2 bold, italic, underline, strikethrough, combinations, inline code, spoilers, masked links (with and without preview), `<…>` and bare links; 3 code blocks with a language (`ts`), without one, and `diff`; 4 `>` and `>>>` quotes; 5 bulleted, numbered and nested lists; 6 a message of about 1990 characters                                                                                                                                                                                                                           |
| `mentions`     | 8        | 1 member, bot, role, channel, `@everyone`/`@here` mentions (all with `allowed_mentions` empty); 2 slash command mentions via `slashMention`, and the code fallback; 3 `<t:…>` in every format (t T d D f F R, none) and relative past/future; 4 the markers, the animated loading emoji, the rules emoji, paper soccer emojis; 5 unicode emoji; 6–8 emoji-only messages                                                                                                                                                                                                                |
| `replies`      | 10       | 1 a Discord reply to your command, no ping; 2 the same, with a ping; 3 an edited message ("(edited)"); 4 a silent message; 5 links with previews; 6 the same links with `SUPPRESS_EMBEDS`; 7 a poll; 8 a label; 9–10 the warning and success markers as a text command's replies                                                                                                                                                                                                                                                                                                       |
| `embeds`       | 4        | 1 every field (author with icon and link, title with link, description, color, 3 inline + 1 full-width + 1 inline field, thumbnail, image, footer with icon, timestamp); 2 description only; 3 no color; 4 two embeds in one message                                                                                                                                                                                                                                                                                                                                                   |
| `buttons`      | 3        | 1 the five styles; emoji-only, emoji + label, custom emoji + label, disabled, disabled link; an 80-character label; a full row of 5; 2 string (descriptions, emoji, default), member, role, channel, mentionable selects with placeholders, `max` and `default_values`; 3 a 0-to-3 select without a placeholder, a disabled string select and a disabled member select                                                                                                                                                                                                                 |
| `layouts`      | 6        | 1 a container with the blurple accent: heading, body, subtext, the four separators (small/large × divider or not), sections with a thumbnail, a button, three texts, a row inside; a row and text outside; 2 galleries of 1–5 in a container without accent, and of 10 outside; 3 a file, spoilered image, thumbnail, file and container, a select in a container; 4 no container; 5 the red destructive confirmation; 6 overflow menus (beside a text, with an emoji, a description and a danger group; in a row with a link) and collapsibles (one open, in a container, with a row) |
| `interactions` | 1        | the panel: Reply privately (ephemeral), Think, then reply (public "thinking…", 3 s), Think privately, Update this message (update in place), Update slowly (the button's loading state, then the update), Follow up (update + follow-up message), Form: text / pickers / choices (modals)                                                                                                                                                                                                                                                                                              |
| `games`        | 8        | a label before each board: 1 tic tac toe; 2 rock paper scissors; 3 connect 4 (its board shows after someone joins); 4 the calculator                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `errors`       | 1        | the panel; its buttons answer with the error a command reports, the permission error and the internal error, privately                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

The modals hold, between them, every input in `discord-api-types` 0.38.64 (the latest; installed): text display (10), text input short and paragraph (4), string, user, role, channel and mentionable selects (3, 5, 6, 8, 7), file upload (19), radio group (21), checkbox group (22), checkbox (23) and color picker (28), each in a label (18) with and without a description. Discord allows 5 items per modal, so they are three forms. Content inventory entries (16) are for activity cards, not bots.

## Code

| file                            | what                                                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `main.ts`                       | `npm run demo`: options, building the refs, starting the server                                  |
| `worktree.ts`                   | a git ref as a built worktree                                                                    |
| `server.ts`                     | the sides (a fake Discord and a bot each), the HTTP and WebSocket server, flows on every side    |
| `socket-messages.ts`            | what the server and the page send each other over the WebSocket                                  |
| `static.ts`, `editor-server.ts` | the page's files (types stripped); `--editor`: the editor without the demo                       |
| `editor-build.mts`              | the editor's esbuild options and stylesheets, for `static.ts` and `scripts/build-editor.mjs`     |
| `fonts.ts`                      | `--fonts`: Discord's fonts from a page you saved, for the page only                              |
| `features/ux-samples/`          | the UX style guide's samples, given to a side's bot with `--ux-samples`                          |
| `review.ts`, `review-api.ts`    | `npm run strings:review`: the string review (`plans/string-review.md`); its page is `ui/review/` |
| `ui/`                           | the page: TypeScript without a build step (the server strips the types)                          |
| `ui/editor/`, `ui/share.ts`     | the components editor (React and dragology, bundled by esbuild); handing it a message or modal   |

The flows themselves are run by `sim/flow/` (shared with the tests): `format.ts` (the flow format: a world, steps and a story's rows), `runner.ts` (running a flow against a fake Discord: `FlowSession`, `runFlow`), with its parts: `world.ts` (building the world), `steps.ts` (what each step sends Discord, and `expect`), `forms.ts` (modals and drafts), `target.ts` (the message a step acts on), `entities.ts` (names to ids for options and selects) and `message-view.ts` (a message as the page shows it), `modal-answers.ts` (what Discord sends for a submitted form), `slash.ts` (slash command option trees) and `view.ts` (what a message shows and its text, which the page also loads).

The page and the editor draw messages two ways on purpose: the page (`ui/app.ts`) is TypeScript the browser runs without a build step, so it draws with HTML strings; the editor needs React for its drag-and-drop canvas (`ui/editor/canvas.tsx`) and is bundled, and it lays out parts in React while drawing each one with `ui/render.ts`'s HTML, so a part looks the same in both.

The page's drawing is plain functions returning HTML (`ui/markdown.ts`, `ui/render.ts`), tested in `tests/unit/demo/ui/render.test.ts`; the runner's parts in `tests/unit/sim/flow.test.ts`; the latency in `tests/unit/sim/fake-discord/latency.test.ts`.
