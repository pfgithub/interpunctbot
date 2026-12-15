# Demo

A local server that runs the real bot against the fake Discord the tests use (`tests/harness/fake-discord.ts`) and shows it in a Discord-like page in the browser. You can use the bot there as one of a few users with different permissions, play scripted **flows**, and run two builds of the bot (two git refs) side by side to compare them.

It runs on **Linux and WSL** only (not on Windows itself). It is local: it listens on `127.0.0.1`, needs no Discord account or token, hosts nothing and never deploys. Custom emoji are images from Discord's CDN, so the page shows them only when the browser is online; without that it shows their `:names:`.

## Running it

```bash
npm ci
npm run demo                                   # this checkout, the playground (no steps)
npm run demo -- --flow proposal-messages       # start with demo/flows/proposal-messages.json
npm run demo -- --before origin/main           # origin/main next to this checkout
npm run demo -- --before v1 --after my-branch  # two refs
npm run demo -- --ux-samples                   # the UX style guide's samples next to the bot as it is
npm run demo -- --help
```

Then open <http://127.0.0.1:4321/> (on WSL, in a browser on Windows: WSL forwards the port). Ctrl+C stops it.

| option                      | what                                                                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--flow <name>`             | the flow to start with (default: the playground, no steps)                                                                                                       |
| `--before <ref>`            | compare: this git ref on the left …                                                                                                                              |
| `--after <ref>`             | … and this one on the right (default `.`, the working tree as it is)                                                                                             |
| `--rest-ms`, `--gateway-ms` | the latency (below)                                                                                                                                              |
| `--timer-scale <n>`         | make the bot's timers of 1 s or more n times shorter (`tests/harness/fast-timers.cjs`), e.g. to see an autoclose without waiting                                 |
| `--test-features`           | also load the test-only commands (`INTERPUNCT_TEST_FEATURE=1`): `fwnew flip` and `fwnew card` show components v2 layouts, selects and a modal of labelled inputs |
| `--ux-samples`              | this checkout twice: as it is on the left, with the UX style guide's samples (`INTERPUNCT_UX_SAMPLES=1`, `plans/ux-style.md`) on the right                       |
| `--port <port>`             | default 4321                                                                                                                                                     |
| `--cache-dir <dir>`         | where the refs' worktrees go (default `~/.cache/interpunctbot-demo`)                                                                                             |

Each side is a fake Discord with the bot connected to it, exactly as in the scenario tests: the edge (`src/edge`) with the token, a bot process behind it, a fresh SQLite database. The working tree is built with `tsc` at start. A ref is checked out as a detached `git worktree` in the cache directory (one per commit, kept for next time), with `node_modules` linked from this checkout when its `package-lock.json` is the same (`npm ci` otherwise), and built once. A ref must be from after the edge was added. `git worktree prune` after deleting the cache directory forgets them.

## The page

- **Left:** the server's channels (only those the current user can see) and the users you can act as. The default world has `owner` (the server owner), `admin` (a role with Administrator) and `member` (no roles). After a flow step, the page shows what that step's user sees, in its channel.
- **Middle:** the channel, as the current user sees it, with a chat box under each side (click one to type there; with "actions go to both sides" unticked, what you type goes to that side only): their ephemeral messages and nobody else's. Type a message and press Enter for a text command; type `/` to pick a slash command, then fill in its options (user, channel and role options are lists; autocompleted options ask the bot as you type). `@name`, `#channel`, `@Role` and `:emoji:` in what you type become real mentions. Click buttons, open selects, hover a message for **😀+** (add a reaction), or right-click it (or its hover bar's **⋯**) for a menu with **Add Reaction** and **Apps** › the message commands (neither on ephemeral messages, as on Discord). A modal the bot opens appears over the page. With two sides, each side's channel is shown next to the other; what you do goes to both (untick "actions go to both sides" to act on one).
- **Right:** the flow (pick one, **Next step**, **Play**, **Restart** builds a new world), the latency, what you did as a flow (**Copy as a flow**, **Download**) and the log of each side: the steps, every REST call the bot made with its status, the gateway events it got, its output, and errors (a route the fake doesn't have, a response Discord would refuse).

Every message has a **{ }** in its hover bar, and a modal has two buttons in its head: **Copy JSON** (the message or modal as the bot sent it) and **Open in editor** (below).

Everything the page does reaches the bot as Discord would send it: a `MESSAGE_CREATE` for a message, an `INTERACTION_CREATE` for a slash command, button, select, modal submit, autocomplete or Apps command, a `MESSAGE_REACTION_ADD` for a reaction. The demo never uses the bot's own APIs (no `testCtx`), so any two commits can be compared.

## The components editor

`/editor` on the demo's page, or `npm run editor` on its own (http://127.0.0.1:4322/editor, no bots): a message or a modal drawn as the demo draws it. Click any part (a text, a button, a container, a field, the title) to edit it in a popover beside it; its breadcrumbs select what it's in (or Esc). Drag a part to move it, and the palette on the left adds parts by drag or click. Where a part can go is what Discord allows (no container in a container, five buttons to a row, three texts to a section, ten images to a gallery), and some places reshape what's there:

- Drop a button to the right of a text and the two become a section; drag the button out, or delete it, and the section goes. Delete or drag out the section's last text and it becomes a row with the button.
- An image dropped on its own makes a gallery, and images move within and between galleries. Dropped to the right of a text, it becomes that section's thumbnail, and can be dragged back out.
- Click a string select to open its dropdown: its options are parts of their own, dragged in from the palette, reordered and edited one at a time.

Each spot an item could land is laid out in full and the drag snaps to the nearest, so starting a drag moves nothing and the layout only changes to show where the item would go. The popover duplicates (Ctrl+D) and deletes (Delete). The JSON goes in by **Paste JSON** or Ctrl+V anywhere (a message, a modal, a list of components, an interaction response or a Discohook export) and out by **Copy JSON** or Ctrl+C with nothing selected; **{ }** shows it all, editable. The top bar says what Discord would refuse (40 components, a section without an accessory, …). The last document stays in the browser (localStorage), with undo and redo. Buttons do nothing: it's for the layout, not the actions. The canvas is React and SVG, dragged with [dragology](https://github.com/declarative-dragging/dragology); the server bundles it with esbuild at `/ui/editor.js` (all three are dev dependencies).

## Latency

The fake delays every REST call by `restMs` before answering and every gateway event by `gatewayMs` before the bot gets it (`tests/harness/latency.ts`; events stay in order). The defaults, `DEMO_LATENCY`, are **150 ms per REST call** and **50 ms per gateway event**, about what a bot sees from real Discord: a command that makes three REST calls takes about half a second, as it would in production. They can be changed with `--rest-ms` and `--gateway-ms` or on the page while it runs. The tests run with none (`discord.latency.set(...)` to add some; `discord.latency.routes` sets a delay for one route).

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

**World.** Everything is optional; leaving out `roles`, `channels` or `users` gives the default world's (`DEFAULT_WORLD` in `demo/flow/runner.ts`: Admin, #general, owner/admin/member). Permissions are the names of `PermissionFlagsBits` (`ManageGuild`, `ViewChannel`, …); `botPermissions` defaults to everything but Administrator. An overwrite is `for` a role name, `@everyone`, `@bot` (the bot's role) or a user name. Channel `type` is `text` (default), `category` or `announcement`; `parent` puts a channel in a category. `messages` were there before the bot joined (no gateway event). Settings are what `setup` does: steps run before the flow, usually the owner configuring the bot with its own commands (there is no other way in at the protocol level). When the bot before the change sets something up differently (a command it has replaced), a setup row pairs the two like a story's row: `{ "before": …, "after": [ … ] }`.

**Steps.** Each step has one action. `as` (a user) and `in` (a channel) default to the previous step's; `note` is shown on the page; `"wait": false` doesn't wait for the bot; `"draft": true` on a `send` or `slash` types it without sending it, and on a `submit` fills the form without submitting it (above); `"optional": true` on a `click`, `select`, `react`, `menu` or `submit` skips the step, instead of failing it, when no message has what it needs, or no form is open (a button that only one of two builds shows).

| action                                                             | what Discord sends                                                                                                                                                                                                         |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"send": "ip!help"`                                                | the user's message                                                                                                                                                                                                         |
| `"slash": "msgs send", "options": { "to": "!" }`                   | a slash command; the words after its name pick the subcommand (group); user, channel and role options take names                                                                                                           |
| `"click": "Join Game"` or `"click": 2`                             | a button press, by label (or emoji, or `":emoji: label"`, or custom_id) or by position in the message                                                                                                                      |
| `"select": ["Admin"], "placeholder": "Roles"`                      | a select menu choice: option labels or values, or users', roles' or channels' names for those selects                                                                                                                      |
| `"submit": { "Message": "hi" }`                                    | the modal the bot last opened for this user, submitted; fields by label or custom_id (text, choices as labels, `true` for a checkbox, files); a required field left empty fails the step, as Discord won't submit the form |
| `"react": "👍"` or `"react": ":party:"`                            | a reaction                                                                                                                                                                                                                 |
| `"menu": "interpunct"`                                             | a message command (Apps → interpunct)                                                                                                                                                                                      |
| `"pause": 1000`                                                    | nothing, for this long                                                                                                                                                                                                     |
| `"join": "newbie"`                                                 | a new user with this name joins the server (`GUILD_MEMBER_ADD`)                                                                                                                                                            |
| `"leave": "newbie"`                                                | the member leaves the server (`GUILD_MEMBER_REMOVE`)                                                                                                                                                                       |
| `"createChannel": { "name": "support", … }`                        | the user makes a channel in Discord's own settings, as a world channel (`CHANNEL_CREATE`)                                                                                                                                  |
| `"editPermissions": { "channel": "support", "overwrites": [ … ] }` | the user sets a channel's permissions in Discord's own settings; the overwrites replace its own (`CHANNEL_UPDATE`)                                                                                                         |
| `"enter": true`                                                    | the message or slash command a `"draft": true` step typed, sent                                                                                                                                                            |
| `"nothing": "why"`                                                 | nothing: a row's side that has nothing to match the other side's steps; the page shows why                                                                                                                                 |
| `"giveUp": "why"`                                                  | nothing: on a row's side, the task can't be done this way; the side's later steps are skipped                                                                                                                              |
| `"expect": { "last": { … }, "channel": "name" }`                   | nothing: a check (below)                                                                                                                                                                                                   |

`click`, `select`, `react` and `menu` act on a message in the channel: by default the newest one the user sees that has what the step needs (for `react` and `menu`, one that isn't ephemeral: Discord allows neither on those); `"on": { "from": "bot", "contains": "text", "last": 2 }` picks another (`last: 1` is the newest message).

After an action the runner waits for the bot: until it has made a REST call and then made none (and had none in flight) for a while (250 ms plus twice the latency), or for a second or so if it does nothing. A step whose bot is still busy after 15 s counts as timed out.

**Checks.** `expect.last` looks at the newest message the user sees in the channel: `from` (`"bot"` or a user), `contains` (a string or a list, matched against the message's text as the transcript shows it: `@member` for mentions, `:name:` for custom emoji), `ephemeral`, and `buttons` (every button's label, in order). `expect.channel` checks a channel with that name exists.

**Templates.** In any text: `{member}` is the user's mention and `{member.id}` their id, `{#general}` and `{#general.id}`, `{@Admin}` and `{@Admin.id}`, `{:party:}` a custom emoji, `{guild.id}`. Anything else in braces is left as it is (so the bot's own placeholders like `{Mention}` work). A channel name may use `*` to match any text.

**Adding a flow.** Write the JSON in `demo/flows/` (or record one on the page: **Copy as a flow** gives the world and what you did, with mentions as templates), add `expect` steps for what matters, and run `npx vitest run tests/scenarios/flows.test.ts -u` once to write its snapshot; check the snapshot reads right before committing it. Flows run in the bot test suite, so a flow that pings @everyone or a role needs `"allowPings": true`, and like the other tests it fails if the bot calls a route the fake doesn't have.

## Matching Discord's styling (`ip!styles`)

The demo's message styles (`demo/ui/style.css`) are the computed values of Discord's "midnight" dark theme, copied from a page of these samples saved from the Discord web client (2026-12-11; the saved page isn't in the repository). Menus, modals and the light theme aren't captured yet and are a best guess. To capture again (another theme, or after Discord changes), run the hidden fun command `ip!styles` in a real server with a test bot: it posts one labelled sample of every message feature the bot uses or plans to use (`plans/ux-style.md` section 1 and DF1–DF14), and its buttons, selects and forms work. The code is `src/bot/features/fun/styles/`; the same commands work in the demo, so the two can be compared side by side.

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

- On the `interactions` message, press every button and open the three forms. Then right-click the message (or tap and hold it), then **Apps → interpunct**: the message context menu (DF7), which answers privately with its actions.
- On the `games` boards, have a second account press a button (join, pick).
- On the `errors` message, press the four buttons.

Notes:

- The reply markers and game emojis are custom emojis on the production bot's emoji servers. A bot that isn't in those servers shows them as `:success:` text; the images in galleries, thumbnails and embeds load from Discord's CDN by id either way.
- Each topic posts 1 to 10 messages; Discord's rate limit spaces them out (a few seconds for the larger topics). The bot shows "typing" meanwhile.
- `replies` ends with two text command replies (warning, then success). Because other messages came in between, they alert: the bot pings you and reacts ⚠ and ✅ on your command. The `errors <kind>` replies alert only when they aren't the answer to the channel's latest message within 3 seconds, so send another message quickly to see the ❌ reaction.
- Nothing is reported by the internal error samples: they use the framework's error texts with a new code that no report has.

### Topics

| topic          | messages | samples                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdown`     | 6        | 1 headings `#`/`##`/`###` and `-#` subtext; 2 bold, italic, underline, strikethrough, combinations, inline code, spoilers, masked links (with and without preview), `<…>` and bare links; 3 code blocks with a language (`ts`), without one, and `diff`; 4 `>` and `>>>` quotes; 5 bulleted, numbered and nested lists; 6 a message of about 1990 characters                                                          |
| `mentions`     | 8        | 1 member, bot, role, channel, `@everyone`/`@here` mentions (all with `allowed_mentions` empty); 2 slash command mentions via `slashMention`, and the code fallback; 3 `<t:…>` in every format (t T d D f F R, none) and relative past/future; 4 the markers, the animated loading emoji, the rules emoji, paper soccer emojis; 5 unicode emoji; 6–8 emoji-only messages                                               |
| `replies`      | 10       | 1 a Discord reply to your command, no ping; 2 the same, with a ping; 3 an edited message ("(edited)"); 4 a silent message; 5 links with previews; 6 the same links with `SUPPRESS_EMBEDS`; 7 a poll; 8 a label; 9–10 the warning and success markers as a text command's replies                                                                                                                                      |
| `embeds`       | 4        | 1 every field (author with icon and link, title with link, description, color, 3 inline + 1 full-width + 1 inline field, thumbnail, image, footer with icon, timestamp); 2 description only; 3 no color; 4 two embeds in one message                                                                                                                                                                                  |
| `buttons`      | 3        | 1 the five styles; emoji-only, emoji + label, custom emoji + label, disabled, disabled link; an 80-character label; a full row of 5; 2 string (descriptions, emoji, default), member, role, channel, mentionable selects with placeholders, `max` and `default_values`; 3 a 0-to-3 select without a placeholder, a disabled string select and a disabled member select                                                |
| `layouts`      | 5        | 1 a container with the blurple accent: heading, body, subtext, the four separators (small/large × divider or not), sections with a thumbnail, a button, three texts, a row inside; a row and text outside; 2 galleries of 1–5 in a container without accent, and of 10 outside; 3 a file, spoilered image, thumbnail, file and container, a select in a container; 4 no container; 5 the red destructive confirmation |
| `interactions` | 1        | the panel: Reply privately (ephemeral), Think, then reply (public "thinking…", 3 s), Think privately, Update this message (update in place), Update slowly (the button's loading state, then the update), Follow up (update + follow-up message), Form: text / pickers / choices (modals)                                                                                                                             |
| `games`        | 8        | a label before each board: 1 tic tac toe; 2 rock paper scissors; 3 connect 4 (its board shows after someone joins); 4 the calculator                                                                                                                                                                                                                                                                                  |
| `errors`       | 1        | the panel; its buttons answer with the emoji-style error, the `× Error:` style, the permission error and the internal error, privately                                                                                                                                                                                                                                                                                |

The modals hold, between them, every input in `discord-api-types` 0.38.62 (the latest; installed): text display (10), text input short and paragraph (4), string, user, role, channel and mentionable selects (3, 5, 6, 8, 7), file upload (19), radio group (21), checkbox group (22) and checkbox (23), each in a label (18) with and without a description. Discord allows 5 items per modal, so they are three forms. The overflow menu (25, 26) is marked "not publicly released, in preview" in `discord-api-types`, so it isn't sampled; content inventory entries (16) are for activity cards, not bots.

### What to capture

For each topic: which element to inspect in Discord (desktop app or browser, Ctrl+Shift+I where developer tools are on), the CSS properties to copy, and where they go in the demo. Capture each in the **dark** theme (the demo's) and in the **light** theme; the demo has only dark variables today (`:root` in `demo/ui/style.css`), so light values go into a new theme block there. Capture with Discord's default chat font scaling (16px) and zoom (100%).

Properties to copy for any element: `font-family`, `font-size`, `font-weight`, `line-height`, `color`, `background-color`, `border` (width, style, color), `border-radius`, `padding`, `margin`, `gap`, `width`/`max-width`/`height`, and the `:hover`, `:active` and focus states where the element has them. Discord's colors are CSS variables (`--background-…`, `--text-…`, `--interactive-…`): copy the computed value and the variable name, so the demo can use the same names.

**Message layout (every topic): cozy and compact.** Discord's Settings → Appearance → Message display. In both modes: the message row's padding, the avatar's size and position, the author name, the timestamp next to it, the gap between messages, grouped messages (`.msg.grouped`), the hover background (`.msg:hover`), the mentioned message (`.msg.mentioned`: background and left bar; the `replies` reply with a ping shows it), and the "APP" tag (`.app-tag`). Demo: `.msg`, `.msg-main`, `.avatar`, `.avatar-space`, `.msg-body`, `.msg-head`, `.author`, `.app-tag`, `.msg-tools` in `demo/ui/style.css`; `renderMessage` in `demo/ui/render.ts` has the structure. The demo has no compact mode: compact values go into a new `.compact` variant.

| topic          | element in Discord                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | properties that matter                                                                                                                                                                                                                                                                                                                                                                                                                                                       | where in the demo                                                                                                                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markdown`     | message content; `h1`/`h2`/`h3` in content; subtext; inline code; code block; syntax-highlighted tokens; block quote (its bar); `ul`/`ol` and nested lists; links; spoiler (hidden, hover, revealed); strikethrough and underline                                                                                                                                                                                                                                                                                                    | font sizes and margins of each heading; subtext size and color; code font, size, background, padding, radius; code block border and padding; token colors; quote bar width, color, radius; list indent and marker; link color and hover underline; spoiler background and radius in each state                                                                                                                                                                               | `.content`, `.text-display h1`–`h3` (check that content headings use the same rules), `.subtext`, `code`, `pre.codeblock`, `blockquote`, `ol`, `a`, `.spoiler`; syntax highlighting would be new in `demo/ui/markdown.ts`                                                                                                                   |
| `mentions`     | member, role (in the role's color), channel (with its icon) and `@everyone` mentions; slash command mention; timestamp (and its hover tooltip); custom emoji inline and in a sentence; animated emoji; unicode emoji; jumbo emoji                                                                                                                                                                                                                                                                                                    | mention background, color, radius, padding, hover background; role mention colors (from the role color); timestamp background and radius; emoji size (inline 22px, jumbo 48px), vertical alignment, margins                                                                                                                                                                                                                                                                  | `.mention`, `.mention.me`, `.timestamp`, `img.emoji`, `.content img.emoji:only-child` (jumbo; unicode emoji jumbo too); mention parsing in `demo/ui/markdown.ts`                                                                                                                                                                            |
| `replies`      | the reply bar above a reply (the curved line, the small avatar, the replied text); "(edited)"; the silent message's icon; link embeds (a preview of interpunct.info); poll (question, answers, emoji, bars, footer); reactions on your command                                                                                                                                                                                                                                                                                       | reply bar color, width, radius, position; replied text size and color; "(edited)" size and color; poll card background, border, radius, answer row height and hover, check boxes; reaction pill background, border, radius, count                                                                                                                                                                                                                                            | the reply bar, silent icon and link previews are new in `renderMessage`; `.edited`; `.poll`, `.poll-question`, `.poll-answer`, `.poll-radio`, `.poll-footer`; `.reactions`, `.reaction`, `.reaction.mine`                                                                                                                                   |
| `embeds`       | embed card; author line and icon; title; description; fields (inline grid of 3, full width); thumbnail; image; footer icon, text and timestamp; the color bar, and the gray bar without a color                                                                                                                                                                                                                                                                                                                                      | card max-width, padding, radius, background, left border width; author icon size and gap; title size and weight; field grid columns and gap; thumbnail and image sizes and radius; footer size and color; gap between two embeds                                                                                                                                                                                                                                             | `.embed`, `.embed-body`, `.embed-author`, `.embed-title`, `.embed-fields`, `.embed-field`, `.embed-field.inline`, `.embed-field-name`, `.embed-field-value`, `.embed-thumbnail`, `.embed-image`, `.embed-footer`; `renderEmbed`                                                                                                             |
| `buttons`      | each button style (normal, hover, active, disabled); link button's icon; emoji in a button; the 80-character label (where it cuts off); the row gap; each select (closed, hover, open menu, chosen options as chips with avatars or role colors, disabled)                                                                                                                                                                                                                                                                           | button height, min-width, padding, radius, font size and weight, colors per style and state, disabled opacity; emoji size in buttons; row gap; select height, padding, background, border, radius, chevron, placeholder color; menu option height and hover; chip styles                                                                                                                                                                                                     | `.row`, `.btn`, `.btn-primary`, `.btn-plain`, `.btn-success`, `.btn-danger`, `.btn:disabled`, `.btn:not(:disabled):hover`, `.btn-link:hover`, `.ext`, `.btn img.emoji`; `.select`, `.placeholder`; `#popover .option` for the open menu; `renderButton`, `renderSelect`                                                                     |
| `layouts`      | container (with and without accent); text displays in and out of a container; separators (small, large, with and without divider); section with a thumbnail and with a button; galleries of 1, 2, 3, 4, 5 and 10; file component; spoilered media, thumbnail, file and container; rows in and out of a container                                                                                                                                                                                                                     | container padding, radius, background, border, accent bar width; gap between components; separator heights and divider color; section grid and accessory alignment; thumbnail size and radius; each gallery's grid (columns, rows, aspect ratios, gaps, radii, max height); file card background, border, icon, name and size; spoiler blur and the "SPOILER" pill                                                                                                           | `.components.v2`, `.container`, `.text-display`, `.separator`, `.separator.large`, `.separator.divider`, `.section`, `.section-texts`, `.thumbnail`, `.gallery`, `.gallery.n1` (and new `.n2`…`.n10` rules), `.gallery-img`, `.file`, `.file-icon`, `.file-name`, `.file-size`, `.spoiler-media`; `renderComponents`                        |
| `interactions` | the line above an interaction reply (who pressed, what); "Only you can see this · Dismiss message"; a private message's background; "inter·punct is thinking…" (public and private); the pressed button's loading state (Update slowly); a follow-up's reply line; each modal: title, close button, text display, label and description, short and paragraph inputs (focused, filled), selects, file upload area, radio group, checkbox group, checkbox, the Submit and Cancel buttons; the message context menu (Apps → interpunct) | the interaction line's avatar size, font size and color; the ephemeral note's icon, size, color and link color; "thinking" dots animation; the button spinner; modal width, padding, radius, background, overlay color; label size and weight; description size and color; input height, padding, background, border, radius and focus ring; radio and checkbox sizes and checked colors; file upload border (dashed) and icon; context menu width, item height, hover color | `.reply-line`, `.thinking`, `.ephemeral-note`, `.msg.ephemeral` (the spinner is new); `#modal`, `.modal`, `.modal-head`, `.modal-title`, `.modal-close`, `.modal-fields`, `.field`, `.field-label`, `.field-description`, `.field select`, `.choices`, `.choice`, `.modal-foot`, `textarea`; `#popover` for the context menu; `renderModal` |
| `games`        | a v2 board in a container; today's boards (button grids, emoji-only buttons, disabled cells, the emoji board of connect 4 after joining)                                                                                                                                                                                                                                                                                                                                                                                             | the same as `buttons` and `layouts`; emoji-only button width; grid gaps                                                                                                                                                                                                                                                                                                                                                                                                      | as `buttons` and `layouts`                                                                                                                                                                                                                                                                                                                  |
| `errors`       | the text command reply (`@you, <marker> text`), the ❌ reaction, the internal error's quoted support lines; the private error answers                                                                                                                                                                                                                                                                                                                                                                                                | as `markdown`, `mentions` and `interactions`                                                                                                                                                                                                                                                                                                                                                                                                                                 | as above                                                                                                                                                                                                                                                                                                                                    |

## Code

| file                             | what                                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------- |
| `main.ts`                        | `npm run demo`: options, building the refs, starting the server                                     |
| `worktree.ts`                    | a git ref as a built worktree                                                                       |
| `server.ts`                      | the sides (a fake Discord and a bot each), the HTTP and WebSocket server, flows on every side       |
| `protocol.ts`                    | what the server and the page send each other                                                        |
| `flow/flow.ts`, `flow/runner.ts` | the flow format, and running it against a fake Discord                                              |
| `flow/slash.ts`, `flow/view.ts`  | slash command option trees; what a message shows and its text (shared with the page)                |
| `static.ts`, `editor.ts`         | the page's files (types stripped); `npm run editor`, the editor without the demo                    |
| `ui/`                            | the page: TypeScript without a build step (the server strips the types); the editor uses SortableJS |
| `ui/editor.ts`, `ui/share.ts`    | the components editor; handing it a message or modal from the demo                                  |

The page's drawing is plain functions returning HTML (`ui/markdown.ts`, `ui/render.ts`), tested in `tests/unit/demo/render.test.ts`; the runner's parts in `tests/unit/demo/flow.test.ts`; the latency in `tests/unit/harness/latency.test.ts`.
