# Demo

A local server that runs the real bot against the fake Discord the tests use (`tests/harness/fake-discord.ts`) and shows it in a Discord-like page in the browser. You can use the bot there as one of a few users with different permissions, play scripted **flows**, and run two builds of the bot (two git refs) side by side to compare them.

It runs on **Linux and WSL** only (not on Windows itself). It is local: it listens on `127.0.0.1`, needs no Discord account or token, hosts nothing and never deploys. Custom emoji are images from Discord's CDN, so the page shows them only when the browser is online; without that it shows their `:names:`.

## Running it

```bash
npm ci
npm run demo                                   # this checkout, the playground
npm run demo -- --flow connect4                # start with demo/flows/connect4.json
npm run demo -- --before origin/main           # origin/main next to this checkout
npm run demo -- --before v1 --after my-branch  # two refs
npm run demo -- --ux-samples --flow ux-purge   # the UX style guide's samples next to the bot as it is
npm run demo -- --help
```

Then open <http://127.0.0.1:4321/> (on WSL, in a browser on Windows: WSL forwards the port). Ctrl+C stops it.

| option                      | what                                                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--flow <name>`             | the flow to start with (default `playground`)                                                                                                                          |
| `--before <ref>`            | compare: this git ref on the left …                                                                                                                                    |
| `--after <ref>`             | … and this one on the right (default `.`, the working tree as it is)                                                                                                   |
| `--rest-ms`, `--gateway-ms` | the latency (below)                                                                                                                                                    |
| `--timer-scale <n>`         | make the bot's timers of 1 s or more n times shorter (`tests/harness/fast-timers.cjs`), e.g. to see an autoclose without waiting                                       |
| `--test-features`           | also load the test-only commands (`INTERPUNCT_TEST_FEATURE=1`): `fwnew flip` and `fwnew card` show components v2 layouts, selects and a modal of labelled inputs       |
| `--ux-samples`              | this checkout twice: as it is on the left, with the UX style guide's samples (`INTERPUNCT_UX_SAMPLES=1`, `plans/ux-style.md`) on the right; the `ux-…` flows play them |
| `--port <port>`             | default 4321                                                                                                                                                           |
| `--cache-dir <dir>`         | where the refs' worktrees go (default `~/.cache/interpunctbot-demo`)                                                                                                   |

Each side is a fake Discord with the bot connected to it, exactly as in the scenario tests: the edge (`src/edge`) with the token, a bot process behind it, a fresh SQLite database. The working tree is built with `tsc` at start. A ref is checked out as a detached `git worktree` in the cache directory (one per commit, kept for next time), with `node_modules` linked from this checkout when its `package-lock.json` is the same (`npm ci` otherwise), and built once. A ref must be from after the edge was added. `git worktree prune` after deleting the cache directory forgets them.

## The page

- **Left:** the server's channels (only those the current user can see) and the users you can act as. The default world has `owner` (the server owner), `admin` (a role with Administrator) and `member` (no roles); the playground adds `staff`.
- **Middle:** the channel, as the current user sees it: their ephemeral messages and nobody else's. Type a message and press Enter for a text command; type `/` to pick a slash command, then fill in its options (user, channel and role options are lists; autocompleted options ask the bot as you type). `@name`, `#channel`, `@Role` and `:emoji:` in what you type become real mentions. Click buttons, open selects, hover a message for **😀+** (add a reaction) and **Apps** (message commands; neither on ephemeral messages, as on Discord). A modal the bot opens appears over the page. With two sides, each side's channel is shown next to the other; what you do goes to both (untick "actions go to both sides" to act on one).
- **Right:** the flow (pick one, **Next step**, **Play**, **Restart** builds a new world), the latency, what you did as a flow (**Copy as a flow**, **Download**) and the log of each side: the steps, every REST call the bot made with its status, the gateway events it got, its output, and errors (a route the fake doesn't have, a response Discord would refuse).

Everything the page does reaches the bot as Discord would send it: a `MESSAGE_CREATE` for a message, an `INTERACTION_CREATE` for a slash command, button, select, modal submit, autocomplete or Apps command, a `MESSAGE_REACTION_ADD` for a reaction. The demo never uses the bot's own APIs (no `testCtx`), so any two commits can be compared.

## Latency

The fake delays every REST call by `restMs` before answering and every gateway event by `gatewayMs` before the bot gets it (`tests/harness/latency.ts`; events stay in order). The defaults, `DEMO_LATENCY`, are **150 ms per REST call** and **50 ms per gateway event**, about what a bot sees from real Discord: a command that makes three REST calls takes about half a second, as it would in production. They can be changed with `--rest-ms` and `--gateway-ms` or on the page while it runs. The tests run with none (`discord.latency.set(...)` to add some; `discord.latency.routes` sets a delay for one route).

## Flows

A flow is a JSON file in `demo/flows/`: a **world** and **steps**. The same file runs on the page (step by step, or played) and in vitest: `tests/scenarios/flows.test.ts` runs every flow against the real bot, fails if a step fails, and snapshots what each channel shows at the end.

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

**World.** Everything is optional; leaving out `roles`, `channels` or `users` gives the default world's (`DEFAULT_WORLD` in `demo/flow/runner.ts`: Admin, #general, owner/admin/member). Permissions are the names of `PermissionFlagsBits` (`ManageGuild`, `ViewChannel`, …); `botPermissions` defaults to everything but Administrator. An overwrite is `for` a role name, `@everyone`, `@bot` (the bot's role) or a user name. Channel `type` is `text` (default), `category` or `announcement`; `parent` puts a channel in a category. `messages` were there before the bot joined (no gateway event). Settings are what `setup` does: steps run before the flow, usually the owner configuring the bot with its own commands (there is no other way in at the protocol level).

**Steps.** Each step has one action. `as` (a user) and `in` (a channel) default to the previous step's; `note` is shown on the page; `"wait": false` doesn't wait for the bot; `"optional": true` on a `click`, `select`, `react` or `menu` skips the step, instead of failing it, when no message has what it needs (a button that only one of two builds shows).

| action                                           | what Discord sends                                                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `"send": "ip!help"`                              | the user's message                                                                                                                           |
| `"slash": "msgs send", "options": { "to": "!" }` | a slash command; the words after its name pick the subcommand (group); user, channel and role options take names                             |
| `"click": "Join Game"` or `"click": 2`           | a button press, by label (or emoji, or `":emoji: label"`, or custom_id) or by position in the message                                        |
| `"select": ["Admin"], "placeholder": "Roles"`    | a select menu choice: option labels or values, or users', roles' or channels' names for those selects                                        |
| `"submit": { "Message": "hi" }`                  | the modal the bot last opened for this user, submitted; fields by label or custom_id (text, choices as labels, `true` for a checkbox, files) |
| `"react": "👍"` or `"react": ":party:"`          | a reaction                                                                                                                                   |
| `"menu": "interpunct"`                           | a message command (Apps → interpunct)                                                                                                        |
| `"pause": 1000`                                  | nothing, for this long                                                                                                                       |
| `"expect": { "last": { … }, "channel": "name" }` | nothing: a check (below)                                                                                                                     |

`click`, `select`, `react` and `menu` act on a message in the channel: by default the newest one the user sees that has what the step needs (for `react` and `menu`, one that isn't ephemeral: Discord allows neither on those); `"on": { "from": "bot", "contains": "text", "last": 2 }` picks another (`last: 1` is the newest message).

After an action the runner waits for the bot: until it has made a REST call and then made none (and had none in flight) for a while (250 ms plus twice the latency), or for a second or so if it does nothing. A step whose bot is still busy after 15 s counts as timed out.

**Checks.** `expect.last` looks at the newest message the user sees in the channel: `from` (`"bot"` or a user), `contains` (a string or a list, matched against the message's text as the transcript shows it: `@member` for mentions, `:name:` for custom emoji), `ephemeral`, and `buttons` (every button's label, in order). `expect.channel` checks a channel with that name exists.

**Templates.** In any text: `{member}` is the user's mention and `{member.id}` their id, `{#general}` and `{#general.id}`, `{@Admin}` and `{@Admin.id}`, `{:party:}` a custom emoji, `{guild.id}`. Anything else in braces is left as it is (so the bot's own placeholders like `{Mention}` work). A channel name may use `*` to match any text.

**Adding a flow.** Write the JSON in `demo/flows/` (or record one on the page: **Copy as a flow** gives the world and what you did, with mentions as templates), add `expect` steps for what matters, and run `npx vitest run tests/scenarios/flows.test.ts -u` once to write its snapshot; check the snapshot reads right before committing it. Flows run in the bot test suite, so a flow that pings @everyone or a role needs `"allowPings": true`, and like the other tests it fails if the bot calls a route the fake doesn't have.

## Code

| file                             | what                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------- |
| `main.ts`                        | `npm run demo`: options, building the refs, starting the server                               |
| `worktree.ts`                    | a git ref as a built worktree                                                                 |
| `server.ts`                      | the sides (a fake Discord and a bot each), the HTTP and WebSocket server, flows on every side |
| `protocol.ts`                    | what the server and the page send each other                                                  |
| `flow/flow.ts`, `flow/runner.ts` | the flow format, and running it against a fake Discord                                        |
| `flow/slash.ts`, `flow/view.ts`  | slash command option trees; what a message shows and its text (shared with the page)          |
| `ui/`                            | the page: TypeScript without a build step (the server strips the types), no dependencies      |

The page's drawing is plain functions returning HTML (`ui/markdown.ts`, `ui/render.ts`), tested in `tests/unit/demo/render.test.ts`; the runner's parts in `tests/unit/demo/flow.test.ts`; the latency in `tests/unit/harness/latency.test.ts`.

To make the page look like Discord, capture Discord's real styles with `ip!styles`: see [`style-capture.md`](style-capture.md).
