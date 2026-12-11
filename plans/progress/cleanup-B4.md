# B4: the framework ready for current Discord features

Branch `claude/cleanup-B4`. The message model now covers what the old code sends (embeds, select menus, uploads) and what Discord added since (components v2 layouts, modal labels with selects, file uploads, radio groups and checkboxes, user install and command contexts, localizations, polls). **Nothing user-facing changed:** every existing command, route and element sends byte-identical JSON (pinned first), and the new capabilities are used only by a test-only feature. The research is in `plans/framework.md` §2.16 "Discord features".

## Commits

1. **Wire snapshot** (`tests/unit/framework/wire-snapshot.test.ts`, `__snapshots__/wire.json`): every slash and text command of autodelete and fwtest (with and without arguments, as owner and member, alerting), every counter button, its modal, the route, autocomplete and a DM go through the framework with a fake runtime, and everything sent is recorded as JSON, plus `wireMessage`/`wireModal` of message features the commands don't use. Written before any change, and unchanged by every later commit (error codes, which are random, are normalised).
2. **§2.16 research** (Discord docs at 2026-12-10, discord-api-types 0.38.62, the latest 0.38: no upgrade needed).
3. **Pure move:** `Text` and its helpers to `markup.ts` (re-exported by `message.ts`).
4. **Embeds, uploads, polls, silent** on `Msg` (`embed.ts`). Sent only when set; `embeds: []` clears them on an update.
5. **Select menus**, and `ctx.input` (`input.ts`).
6. **Components v2 layouts** (`layout.ts`), `View = Msg | Layout` (`view.ts`), `ctx.discord.edit`, the format rule (legacy → layout upgrades; layout → legacy refused).
7. **`InteractionHelper`** (`SlashCommandManager.ts`, its own commit): filling a deferred reply keeps `IS_COMPONENTS_V2`.
8. **Modals of labelled inputs** (`modal.ts`).
9. Merge of `main` (B2.2: facade calls and `schedule` next to mine in `context.ts`/`index.ts`).
10. **`command()` options:** `install`, `localizations`, `arg.attachment()`; DMs for commands that opt in; the definition-time rule.
11. Merge of `main` (B3: `runtime.ts` imports).
12. **Scenario tests and the fake Discord:** the fake enforces the v2 rules; `fwtest/discord.ts` and `tests/scenarios/framework-discord.test.ts`.
13. Docs: §2.2 file list, §2.8 selects, §2.16 format rule; this report.
14. Merge of `main` (G7, F1: the features list and `index.ts` exports).

## What a port uses

Everything below is exported from `src/bot/framework` (`index.ts`).

### Embeds (for the code that builds `EmbedBuilder`/`APIEmbed` today)

```ts
import { embed, md, raw, reply } from "../../framework";

// quote.ts today: setDescription(`*${quoteFull}*`), setAuthor / setTitle, setFooter, setColor
return reply({
	text: raw("​"),
	embeds: [
		embed({
			description: md`*${quoteFull}*`, // the quote is user text: escaped
			...(author ? { author } : { title: "Quote" }),
			footer: `${line + 1}/${total}`,
			color: 3092790,
		}),
	],
});
```

- **Plain strings are escaped** in `title`, `description` and field names and values, like `md` interpolation. To keep an embed byte-identical where the old code sent its text raw (markdown it builds itself, or text it already escaped), pass `raw(text)`; for user text inside markdown, `md`.
- `footer` and `author` (name) are plain strings sent verbatim: Discord shows them without markdown. `timestamp` takes a `Date` or an ISO string.
- Embeds never ping: mentions in them don't go into `allowed_mentions`.
- The old games and panels send `embeds: []` on every edit to clear embeds: `{ ...msg, embeds: [] }` does the same. Leaving `embeds` out leaves an edited message's embeds as they are, which is what every framework message did before (so their JSON is unchanged).
- Discord's limits (10 embeds, 6000 characters, 25 fields, field 256/1024, title 256, description 4096, footer 2048, author 256) throw when rendered.

### Select menus (gamelib's `kind: "select"`, the panel editor, role/emoji pickers)

```ts
// in an element's render: one select alone in its row, carrying an element message
rows: [[
	select<TriviaMsg>({ placeholder: "Answer", options: answers.map((a, i) => ({ label: a, value: String(i) })), on: { t: "answer", choice: "" } }),
]],
// encode({ t: "answer" }) → ["a"]; the chosen values are appended to the parts:
decode: ([tag, value]) => (tag === "a" && value !== undefined ? { t: "answer", choice: value } : undefined),

// or with a route: the values come after the custom_id's parts
roleSelect({ customId: pick.id(panelId), max: 5, defaults: currentRoles })
route({ prefix: "PICK", parse: ([panelId, ...roles]) => ({ panelId, roles }), handle(ctx, { roles }) {
	const names = roles.map((id) => ctx.input?.role(id)?.name); // what Discord resolved
	…
} })
```

- `select({ options })`, `userSelect`, `roleSelect`, `channelSelect({ channelTypes })`, `mentionableSelect({ defaults: [{ user }, { role }] })`; all take `placeholder`, `min`, `max`, `disabled`, `defaults` (ids), and `on` or `customId`, positioned (`#i#`) like buttons.
- `ctx.input.selected` is the chosen values; `ctx.input.user(id)`, `.member(id)`, `.role(id)`, `.channel(id)` what Discord resolved.
- The old gamelib always sends `min_values: 1, max_values: 1`; Discord's defaults are the same, so leaving them out changes nothing Discord does (pass `min: 1, max: 1` if a test pins the JSON).

### Uploads, polls, silent

`{ text, files: [{ name: "board.png", data, description: "alt" }] }` uploads with the message (multipart; `attachment://board.png` in an embed image or a layout). `poll: { question, answers: [{ text, emoji }], hours, multiselect }`. `silent: true` posts without notifying (SUPPRESS_NOTIFICATIONS).

### Layouts (components v2: for the UX work, not for ports, which keep today's output)

```ts
import {
	button,
	container,
	layout,
	md,
	reply,
	row,
	section,
	textBlock,
	thumbnail,
} from "../../framework";

return reply(
	layout([
		container({ accent: 0x5865f2 }, [
			textBlock(md`## ${game.title}`),
			section(
				md`Turn: ${mention({ user: turn, ping: false })}`,
				thumbnail(avatarUrl),
			),
			row(button({ label: "Join", on: { t: "join" } })),
		]),
	]),
);
```

- Blocks: `textBlock`, `section(texts, button | thumbnail)`, `container({ accent, spoiler }, blocks)`, `gallery(urls)`, `file(name)`, `separator({ spacing })`, `row(...buttons | select)`. Texts and pings work as in legacy messages; 40 components and 4000 characters are checked.
- An element may render a `Msg` in one state and a `Layout` in another. **A legacy message becomes a layout** on the next press (or a deferred press, or `ctx.discord.edit`): the framework clears its content and embeds as Discord requires, so a game posted today as a legacy message keeps working after it is re-styled. **A layout can't become a legacy message** (Discord refuses it): an interaction update that tries throws before sending; an edit is refused by Discord.
- On text commands a layout reply gets the `<@author>, <marker>` prefix in its first text block (a new block if it doesn't start with text) and isn't split.

### Modals

```ts
// today's modals are unchanged:
modal({
	title: "Rename",
	fields: [{ label: "Name", value: state.label }],
	on: { t: "name", value: "" },
});

// the new kind: labels and text; text inputs are appended to the parts in order as before
modal({
	title: "Panel",
	items: [
		modalText("Choose what the button gives."),
		labelled({
			label: "Role",
			key: "role",
			input: selectInput({ type: "roleSelect" }),
		}),
		labelled({
			label: "Label",
			key: "label",
			input: textInput({ maxLength: 80 }),
		}),
		labelled({
			label: "Image",
			key: "image",
			input: fileUpload({ fileTypes: ["image"], required: false }),
		}),
		labelled({ label: "Ephemeral", key: "eph", input: checkbox() }),
	],
	on: { t: "saved", label: "" },
});
// in update/handle: ctx.input.chosen("role"), .text("label"), .files("image"), .checked("eph"),
// .choice(key) for a radioGroup, .ticked(key) for a checkboxGroup
```

### Commands

- `install: { integrationTypes: ["guild", "user"], contexts: ["guild", "botDm", "privateChannel"] }` and `localizations: { fr: { name, description } }` go into the slash payload only when set; `arg.attachment({ description, fileTypes })` needs `text: false`.
- Opting into user install or DMs refuses `requires.guild`, `fun`, `runner`, `bot` and guild arguments at definition (§2.16): a user-installed command can run where the bot isn't. Such a command runs in DMs with `ctx.guild` undefined.

### Facade and tests

- `ctx.discord.send(channel, view)` takes a `Msg` or a `Layout`; `ctx.discord.edit(channel, message, view)` is new. `testCtx()` records edits in `ctx.edited`.
- Reading `r.message.text` / `.rows` on a reply still type-checks (a `Layout` declares them as `never`). `Msg` has `layout?: never`, so a layout can't pass for a legacy message.
- Fake Discord: `chooseInSelect(message, user, customId, values, resolved?)`, `submitLabelledModal(channel, user, customId, { key: { type, value | values } }, { message, resolved })`. It now refuses what Discord refuses for v2 messages (content or embeds with the flag, removing the flag, setting it without clearing, more than 40 components) and more than 5 action rows.
- `tests/unit/framework/fwharness.ts`: a framework with a fake runtime that records every response (with files), send and edit.

## For ports already running

No port has to change code. `{ text, rows }`, `button()`, `modal({ fields })`, `message()` work as before. Two things can touch a port's own code:

- **`DiscordFacade` gained `edit`** (required). A port that wrote its own facade fake must add it (or spread `testCtx().discord`), and a port that added its own `edit` to the facade should use this one: it takes a `View`.
- A port with its own `Runtime` fake in a unit test needs nothing new from B4.

## Checks

At the branch head (after merging `main` with G7 and F1): `npm test` on SQLite 69 files, 678 passed and 1 skipped; on Postgres (`TEST_PG_URL`) 69 files, 679 passed; `npm run lint`, `npm run knip`, `npm run format:check` pass. One earlier Postgres run failed once in `edge-shards.test.ts` with EADDRINUSE on the edge's metrics port (the harness's port choice, not B4's code); that file passed on rerun, and the full run above is clean.

## Found, not done

- **The runtime builds at import** (`runtime.ts`: `new Framework(features, runtime)`, help pages registered, and `SlashCommandManager.ts` iterates `framework.slashCommands()` at module load), which causes the features → ticket.ts → runtime cycle the orchestrator worked around. Making it lazy changes startup order in `SlashCommandManager.ts`, `dispatcher.ts` and `ticket.ts`, so it isn't small; left in the follow-ups.
- `ctx.discord.edit` can't refuse a layout → legacy edit before sending (it doesn't know the message's format without a GET); Discord's 400 then reaches the handler as an error. Interaction updates do refuse it before sending.
- Not built (notes in §2.16): `with_response` (the reply's message id in one request), forwarding and message snapshots, poll votes (needs an intent), entitlements, entry points, per-context requirements for user-installed commands that need guild checks (read `app_permissions` and the member's `permissions` instead of `GuildState`), localizations for options, choices and slash groups.
- A Discord error from a handler's effect on a text command reads as the "missing permissions" text (`text.ts`, today's behaviour) even when it was a 400.
