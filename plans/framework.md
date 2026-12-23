# The command framework

How `src/bot/framework/` works, and the rules for writing a feature on it. Every feature is in `src/bot/features/`. The section numbers (2.1 to 2.16) are kept from the original design document, so references in code comments stay valid.

The design was written before the port (task A2, 2026-12-11) and updated as it was built. Notes like "(B4)" or "(E1)" name the task that built or changed a part; the audit of the old code and the port plan were removed once the port was done (they are in git history).

One framework under `src/bot/framework/`, replacing the old router (`NewRouter.ts`, `argumentparser.ts`, `Info.ts`, the slash bridge in `SlashCommandManager.ts`, `messageActions.ts`, `RequestManager.ts`) and libfancy v1. It runs on `core` (`@discordjs/core`) and `GuildState`, never on discord.js's `Client`.

### 2.1 What it takes from each side

| from                   | kept                                                                                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| libfancy               | responses are values; message values with explicit pings (`AtMention` → exact `allowed_mentions`); typed args with autocomplete; `SlashCommandArgDuration`; persistent elements (state + render + update)       |
| old router             | one definition gives text and slash; declared permissions with today's error texts; docs metadata → help/website/slash descriptions; usage results; the argument parser's text parsing (ported to `GuildState`) |
| button games           | the `games`-table storage, `stage` stale-click check, `last_used` retention, the per-element lock, the declarative re-render-on-click model (`renderResultToHandledInteraction`), "This game no longer exists." |
| `InteractionResponder` | one ack, auto-defer, visibility swap after a defer, no-pings default (`withNoPingsDefault`)                                                                                                                     |

### 2.2 Files

`src/bot/framework/`:

```
index.ts         what features import (importing it starts no bot)
command.ts       command(), slashGroup(), runCommand: requires → arguments → bot-in-channel → run, the same on every surface
args.ts          argument kinds: slash option + text parser + autocomplete (the `arg` table)
args/            core.ts (Arg, ArgError, shared parsing); the kinds: entities.ts (channel, user, emoji, attachment), roles.ts, values.ts (words, choices, numbers, durations), combinators.ts
duration.ts      text and slash durations
requires.ts      permission requirements and their texts
roles.ts         whether someone may give or take a role
role-display.ts  a role named in a message: @name, or a mention when it can't be pinged
markup.ts        Text (markup`…` escaped, raw(), mention())
i18n.ts          catalogs: Plain, the Catalog interface, md`…`, plain`…`, Localized texts, the user* helpers (2.17)
strings.en.ts    the framework's English texts and the locale's formats (t.framework)
message.ts       LegacyMessage (legacy: text, embeds, files, poll, rows), button(), select menus, modal(), Discord JSON, the custom_id position prefix
embed.ts         embed() and its limits
layout.ts        components v2 layouts and their blocks; the legacy → layout upgrade
view.ts          View = LegacyMessage | Layout: what replies, updates and sends take
design.ts        designs: a components v2 message as a code, made on the website's editor (the design JSON and what is in one)
design/          check.ts (checkDesign), code.ts (the code, editor links), render.ts (as a Layout), forms.ts (a form's message box), posted.ts (a posted message as a design)
design-code.ts   a design code's prefix and parts, shared with the demo's editor (no node:zlib)
sensitive.ts     pictures Discord marks as sensitive in the bot's own messages
modal.ts         modals of labelled inputs and text
input.ts         ctx.input: a select's values, a modal's fields, typed
response.ts      Response values and their constructors
asking.ts        confirmations of destructive actions, with when they expire
paging.ts        paged lists: a page of items and the Previous / Next row
card-list.ts     a panel's list of items as cards (cardList, itemCard): states, pages, jump, empty
area-button.ts   a settings area's Open button (areaButton), its route and its permission check
naming.ts        how a reply names a command for the surface it answers, and a call to one with arguments (callOf)
usage-fail.ts    usageFail: a command's own usage error, for arguments it finds wrong
notices.ts       what a command typed by an old name answers (renamed, removed, moved, with the area's Open button)
limits.ts        Discord's limits on what a message holds
errors.ts        UserError, the two interaction error styles, internal-error texts
context.ts       Ctx (what handlers get) and Runtime (what the framework needs)
discord-facade.ts the Discord calls handlers make (ctx.discord), over the bot's REST client
elements.ts      persistent elements: element(), their types
elements/        store.ts (ElementStore: rows, lock, stage compare-and-set), custom-id.ts (the codec), press.ts (a press), forms.ts (kept forms: Keep editing)
routes.ts        stateless component routes (prefix → handler)
timers.ts        timed event kinds, ctx.schedule
feature.ts       Feature and the FeatureRegistry (duplicates refused at startup)
interactions.ts  slash commands, autocomplete, component and modal presses (handleInteraction)
interactions/    target.ts (the handler for an interaction), presser.ts, names.ts (usage names), run.ts, autocomplete.ts, send.ts (sending responses)
text.ts          text commands: prefixes, the one TextRegistry (longest match), argument parsing, the reply style
events.ts        feature message/reaction/member hooks (feature-list order), transient collectors
payloads.ts      the gateway payloads hooks and collectors get, with branded ids
menu.ts          the message context menu ("interpunct") and its MSGACT buttons
mentions.ts      what a stored text may ping, decided from its setter
slash.ts         slash payloads from the registry
docs.ts          docs pages and usage-error texts from command definitions
usage.ts         the usage counters' names
framework.ts     the Framework object that src/bot/app.ts and src/bot/interactions/listen.ts call
runtime.ts       the real runtime (core, GuildState, the guild rows, knex, the docs registry, reportError); features never import it
```

Unit tests build a fake `Ctx` with `testCtx()` (`tests/unit/helpers/test-ctx.ts`).

A feature is a folder `src/bot/features/<name>/` that exports a `Feature`:

```ts
export type Feature = {
	name: string;
	commands?: Command[];
	slashGroups?: SlashGroup[]; // descriptions of /<group> and /<group> <subgroup>
	elements?: AnyElement[];
	routes?: AnyRoute[]; // stateless and legacy custom_id prefixes
	timedEvents?: AnyTimedEvent[]; // B2.2 (timers.ts)
	events?: FeatureEvents; // B3, member hooks G9 (events.ts)
	messageActions?: MessageAction[]; // G9 (menu.ts)
	docsPages?: DocsPage[]; // pages that aren't a command's (G11)
	textFallback?: TextFallback; // text no command name matched: custom commands (G4)
	setupCounts?: SetupCount[]; // what counts as set up in a server, for the product stats
};
```

`src/bot/features/list.ts` is a plain array of features (static imports; no `require()`, no HMR). The framework builds every surface from it. Event hooks (B3) run in feature-list order and return `handled: boolean`; the list's order is documented where it matters (today: tickets before quickrank for reactions; message hooks: ticket transcripts, then pinbottom, then command dispatch; member joins: autoban's ban, then the welcome message). The message actions are offered in feature-list order. `/msgs` is split over three features (welcome, pinbottom, msgtools); its subcommands keep their order because the features are listed in that order.

**One owner per top-level name:** a top-level slash command with all its subcommands, a text command group and a custom_id prefix each belong to one feature. A name defined twice is an error at startup (`feature.ts`'s `FeatureRegistry`).

### 2.3 Declaring a command

`slowmode`, as built:

```ts
// src/bot/features/channels/slowmode.ts
export const slowmode: Command = command({
	name: "slowmode", // text: ip!slowmode; slash: /slowmode
	docs: {
		args: { duration: (t) => t.channels.slowmode.labels.duration, … },
		path: "/help/channels/slowmode",
		description: (t) => t.channels.slowmode.description,
		examples: (t) => t.channels.slowmode.examples,
	},
	args: {
		duration: arg.duration({ description: (t) => t.channels.slowmode.args.duration }),
		channel: arg.optional(arg.channel({ description: (t) => t.channels.slowmode.args.channel })),
	},
	requires: managing,
	async run(ctx, { channel: given, duration }) {
		const channel = given ?? ctx.guilds.channel(ctx.channelId);
		if (!channel || channel.type !== ChannelType.GuildText) return fail(ctx.t.channels.slowmode.textOnly);
		const seconds = Math.ceil(duration / 1000);
		await setSlowmode(ctx, channel.id, seconds);
		return reply(message(ctx.t.channels.slowmode.isNow(channelMention(channel.id), shown(ctx, seconds))), { tone: "success" });
	},
});
```

Its texts are in `src/bot/features/channels/strings.en.ts` (2.17).

- `name` gives the text path and the slash path (`group`/`subcommand` split on spaces, max 3 levels). `slash: false` / `text: false` turn a form off; `slash: { name: "logs_transcripts" }` and `text: { aliases: [...] }` rename where today's names differ (the slash table has such renames, e.g. `/msgs user_join set` ↔ `messages set welcome`). The renames are data on the command, so the current slash names don't change.
- `text: { requires }`: where today's text and slash forms check different things, a port keeps both; unifying them is a pinned, reported behaviour change in the group's own commit.
- `text: { ignoreRest: true }` (B2.3): words after the arguments are ignored instead of being a usage error, as the old router's `passthroughArgs` commands did (`ip!connect4 anything` starts a game).
- `run(ctx, args)` returns a `Response` (2.6). `fail(text)` is a `UserError` response (2.9).
- The text path parses args positionally from the message; the slash path reads options by name. The same `run` serves both, through `runCommand`.
- `requires` is the one place a command's permissions are declared; nothing checks them by hand.
- `docs: { page: false, description }`: a slash-only command whose help is another page (needs `text: false`; its argument errors give only the reason, with no page to link).

### 2.4 Arguments

Each kind in `args.ts` has: the slash option it produces (type, `channel_types`, autocomplete), a text parser over the remaining string (ported from `argumentparser.ts`, resolving against `GuildState`), the value type, and the `/arg/*` docs page used in its error. B1 has `channel({types})`, `user`, `word`, `words` (rest of line; must be last when there is a text form), `duration` (with libfancy's autocomplete suggestions) and `optional(kind)` (`T | undefined`; no required argument after an optional one). B2.1 added `refine(kind, { parse })` (the value parsed further; `undefined` is an argument error), e.g. the rule number at the start of `/autodelete remove`'s option. Autocomplete answers no choices to someone the command's `requires` (all but `bot`) refuses. G7 added `oneOf({ values: { value: choiceName } })` (argumentparser.ts's enum: one word in any case on text, slash choices; errors on `/arg/enum/not-found`, with `Expected a | b, got c` when a word was typed). G8 added `number({ integer })` (text reads any number as the old router did, so the command can say what's wrong; slash registers an integer or number option), `attachment` (slash only: a command with one needs `text: false`; a text command reads its message's files from `ctx.textMessage`) and `duration({ autocomplete: false })` (a plain string option, for a slash registration that had no suggestions). G11 added `emoji` (one of the server's custom emojis by the emoji or its id; `{ id }`; GuildState keeps the ids). G5 added `channelByName({ types })` (a channel of those types by mention, ID or name in any case, the rest of the text; a channel option limited to the types on slash; none found is `undefined`, so the command answers in its own words: `ticket category`). G4 added `backtick` (argumentparser.ts's kind for names with spaces: text in backticks with something after it on the same line, else one word; markdown inside is `/arg/backtick/unsafe`; on slash the option as typed). G1 added `tagged({ kinds: { keyword: kind } })` (text only, needs `slash: false`: a keyword in any case, then the argument it selects, for `autodelete add 1s channel #general`; value `{ tag, value }`; keyword errors are `oneOf`'s) and `refine`'s `page` (the docs page of its text errors, the inner argument's included, e.g. `/arg/number/not-found` for a rule number read from a word). G10 added `roles({ fuzzy })` (argumentparser.ts's manyRoles: every role with the name, or with `fuzzy`, when no name is exact, every similar name by fuse.js, highest role first; one role by mention or id, and on slash). G6 added `oneOf`'s `noSpace` (argumentparser.ts's enumNoSpace: in text the value may run into what follows, `<10m`) and `before(separator, kind, { page })` (in text, `kind` is the text up to `separator` and the next argument the text after it, `quickrank add provides @a -> @b`; no separator is an argument error on `page`; on slash it is `kind`). G9 added:

- `textOnly(kind)`: an argument only the text command takes (not in the slash payload, `undefined` on slash), e.g. `send`'s channel mentions and text.
- `description` is the slash option's description, so only an argument that becomes a slash option has one: a `slash: false` command's arguments and `textOnly` ones leave it out, and registering a slash option without one throws (`src/bot/framework/slash.ts`).

Ports add what they need: `member` (user + roles: interaction data or a REST fetch), `integer`.

- Per-command validation (`purge` 1-100, `slowmode` range) is `fail()` in `run`, or a `postprocess` option on the kind when a second command needs the same.
- Text parse errors keep today's message: usage line, the arg error page's summary, "Command Help" and "Error Details" links (`argumentparser.ts:670-700`; a B1 scenario test pins an old-router error next to a framework one); result `usage`. Slash errors: the same text. Since the UX pass (plans/ux-style.md rule 11) the text is what went wrong, the usage, an example on text, and one "Help" link.
- **`GuildState` (B1):** guild names, role names and `mentionable`, channel names, topics and categories (the category since G5), the bot's user id. Members are never cached: `member` args fetch over REST. Custom emoji ids per guild (G11, `hasEmoji`) for `arg.emoji`; the emoji's name and roles are fetched with `ctx.discord.emoji`. `shardOf(guild)` for /diagnose and stats; `memberCount(guild)` (GUILD_CREATE's count, followed on joins and leaves) and `size` (the guilds of this process) for members, stats and the eval joke (G10).
- Commands that parse passthrough text by hand today (`members`, `remindme`, `minesweeper`, `quickrank add provides`, `autoban add`) declare real args when ported, keeping their text syntax (pinned by tests first).

### 2.5 Permissions (`requires`)

```ts
type Requires = {
	guild?: true; // "This command cannot be used in a PM"
	fun?: true; // guild has fun enabled (messages.fun.fun_disabled)
	runner?: RunnerPerm[]; // manage_server | manage_channels | manage_emoji | manage_messages (server-wide) | manage_messages_here | ban_members | bot_owner
	bot?:
		| BotPerm[] // here
		| { in: ArgName; perms: BotPerm[] } // in a channel argument
		| { guildWide: true; perms: BotPerm[] }; // in the server (commands acting on every channel)
	textOnly?: true; // a text command with no slash form (needs slash: false), for its help page
};
```

- Checked before the arguments (except `bot.in`, after them), in the order the old router checked them (`NewRouter.ts:265-351`), with the old `Info.theirPerm`/`ourPerm`'s exact texts (in `requires.ts`). Result `denied`. `dm_only` has no user and isn't there yet.
- Scopes are in the names: runner permissions are guild-wide, as the old `Info.authorGuildPerms` was (Manage Server, Manage Channels, Manage Emojis, Ban Members), except `manage_messages_here`, in the channel. They come from `GuildState` with the member's roles (interaction data or the message's member) on every surface, so the results match the old router's; unknown guild state denies. `manage_server` = Manage Server (the stored bot manager role no longer counts: a member who has it and lacks Manage Server is told the role was removed, with every permission the requirement needs that they lack; the "admins" audiences of errors and unknown commands are members with Manage Server too).
- Bot permissions are the bot's in the channel (`GuildState.botPermissionsFor`), or in the channel argument for `bot.in`; unknown allows (Discord decides), as `Info.myPerms` did.
- **Role helpers** (`roles.ts`, G6): `canManageRole(ctx, roleId, "runner" | "bot")` replaces `permTheyCanManageRole`/`permWeCanManageRole`/`memberCanManageRole`: `true`, or why not (`permission`: no Manage Roles in the server; `position`: the role isn't strictly below their highest role, ties to the lower id, so their own highest role can't be given; only the owner skips the position check; Administrator gives Manage Roles but keeps the role order, as Discord does). Unknown guild state refuses the runner and lets the bot through (Discord decides). `manageRoleError(ctx, who, refusal)` answers with the old error pages. `ctx.discord.member` gives the member's `roles` too (G3), for checking a stored user.
- **Components and modals check too:** an element or route declares `requires`, evaluated on every press against the presser (fixes the "nothing re-checked" class: GRANTROLE, CONFIRM, panel buttons). The check uses the current state of the guild, not the state at creation.
- **A requirement checked by hand:** `denial(ctx, requires)` (G6) is what `requires` would answer, in its words, for a handler that checks a requirement only sometimes (`quickrank list`: the quickrank role also allows it). Not for `bot_owner` or `bot.in`.
- **Checking a stored user:** `checkRequires` reads only the ctx's user, guild and channel, so a route checks someone other than the presser by passing a ctx with that user (and their roles, fetched over REST). G3 uses this for role buttons.
- **Role buttons** (owner decision 2026-12-11): buttons posted from now on (`grantrolebtn`, sent panels) carry the sender: `GRANTROLE|<role>|<sender>`. On press the route checks that the sender is still in the server and may still grant the role (Manage Roles and the role below their highest role, as at creation), and that the bot can; otherwise it answers with the reason and changes nothing. Buttons already posted (`GRANTROLE|<role>`, no sender) keep today's behaviour.
- Slash registrations hide a command from members who lack its permissions: a top-level command's `default_member_permissions` is its subcommands' `runner` permissions when they all share them (none for `bot_owner`, or when they differ), and its `contexts` is guilds only when every subcommand `requires.guild` (`slash.ts`).

### 2.6 Responses are values

```ts
type Response =
	| {
			kind: "reply";
			message: LegacyMessage;
			visibility: "public" | "private";
			tone?: Tone;
			deleteAfter?: number;
	  }
	| { kind: "update"; message: LegacyMessage } // edit the clicked message (type 7)
	| { kind: "modal"; modal: Modal }
	| {
			kind: "defer";
			visibility: "public" | "private";
			later: () => Promise<Response>;
	  }
	| { kind: "none" } // ack only (type 6)
	| { kind: "error"; error: UserError }
	| { kind: "warned"; warnings: Text[]; response: Response }; // G9
```

- `withWarnings(warnings, response)` (G9): each warning is its own message with the warning marker, then the answer, as the old router's `info.warn` before `info.success` or `info.error` (welcome, goodbye and pinbottom warn about removed mentions). On text each warning is a reply (⚠ reaction when alerting); on interactions the warnings are the first answers (public) and the answer is a followup. Without warnings it is `response` itself.

- `later`, not `then`: a value with a `then` method is a thenable, and `await`ing it would call it.
- `answerFirst(answer, rest)` (B2.3): sends `answer`, then runs `rest`, work the user shouldn't wait for (`/play trivia` answers ✓ and the game is played in the channel, as the old slash bridge answered ✓ before the game). An error in `rest` is reported and answered like one in the handler (an interaction gets the internal-error followup).
- Each response is sent per surface: slash/component → interaction callback through `InteractionResponder` (one ack, auto-defer after ~2 s, visibility swap after a defer, followups after the first answer); text → a channel message in today's reply style (author mention prefix, ❌ reaction on the user's message and a ping when `shouldAlert`, emoji fallback without Use External Emojis, the guild's `commandErrors` setting; `Info.ts:417-580`). `visibility: "private"` on text is a normal reply; `noAnswer` on text sends no reply (the command's effects were its answer). `update` and `modal` on text are programming errors.
- A `Msg` may carry `files` (name, bytes, content type, alt text): uploaded with channel messages, edits and interaction replies (G8's `/spoiler`). B4 extends the message model further.
- A `defer` on a text command shows typing while `later` runs (G11), as `Info.typing()` did.
- `reply(…, { onSent })` (G10): runs once a text command's reply is posted, with its channel and message id, so the command can edit it later (stats adds how long sending took). `Msg.replyTo` sends a `message_reference` (a reply to the user's message). Both are for messages sent to a channel; on an interaction answer they throw, since the answer has no message id there and can't reply to a message.
- `docsUsage(ctx, path)` (G10) does what the old `Info.docs(path, "usage")` did: a command page's usage line as the error, for a command that finds its arguments incomplete itself (award, play).
- `reply(…, { deleteAfter: ms })` (G4): a text command's reply is deleted that long after it's sent (quote lists' `quickread`); an interaction reply with it is a programming error.
- **Messages** (`message.ts`): `md` tagged template escapes interpolated strings by default; `raw(text)` for trusted markdown; `mention({user | role, ping})` decides `allowed_mentions`; nothing pings unless asked (review #9). No `u()`.
- **Effects beyond the response** go through `ctx` (2.7) and are awaited in `run`: messages to other channels, DB writes, timers. This is the "await-style effect runner" option from the review: one style everywhere, no continuations.

### 2.7 Context

```ts
interface Ctx {
	surface: "text" | "slash" | "component" | "modal";
	channelId: string;
	user: { id: string; roles: readonly string[] }; // roles empty outside guilds
	guild: { id: string; settings: GuildSettings } | undefined;
	guilds: GuildLookup; // read-only GuildState: names, roles, channels, permissions
	discord: DiscordFacade; // the REST calls handlers make
	elements: ElementStore; // for element.create
	textMessage?: { id; content; attachments }; // text surface only: the command's own message
	docs: DocsLookup; // docs pages, for docsError (G7)
	now(): number;
}
```

`docsError(ctx, path)` does what the old `Info.docs(path, "error")` did: an error answer that is an `/errors/…` page's summary, rendered for the surface with the server's prefix, and then one small `-# [More info](<link>)` line (G7's `autoban add` with no words). `docsUsage(ctx, path)` does what the old `Info.docs(path, "usage")` did: `Usage: <the page's usage>` with a Help button (B2.3, randomword's text form given a word). A usage error (`usageErrorText`) joins what is missing and what the argument needs in one line; on text commands `-# Usage:` and `-# For example:` follow, and on slash commands neither (Discord's form shows the options). Its Help button (`helpButton`, `HELP_PAGE|<path>`, help's `helpPageButton` route) opens the help page privately for whoever presses it.

`DiscordFacade` (`discord-facade.ts`) is a small, typed wrapper over the bot's REST client (`src/transport/discord-rest.ts`); B1 has `send` and `react`, B2.2 added `createChannel` and `fetchChannel`, G8 `messages` (a channel's latest), `deleteMessages` (one alone, several in bulk), `edit` and `setSlowmode`, G11 `typing`, `emoji` and `setEmojiRoles` (each with an audit log reason), G5 `editChannel` (name, topic, audit log reason), `deleteChannel`, `reactionUsers`, `removeReaction`, the reactions on `fetchMessage` and the user's discriminator and avatar URL on `user` (for the old ticket logs notice), G10 `dm` (opens the DM, then sends), `member` and `user` (undefined when Discord has none) and `roleMemberCounts` (one request for every role's member count), G9 `fetchMessage` (undefined when it's gone or the bot can't read it) and `editText` (only a message's content and pings: its embeds and buttons stay), G3 the member's `roles` on `member` and `addRole`/`removeRole` (one role, with an audit log reason; the caller checks the role first; D1 moved quickrank onto them and removed G6's `setMemberRoles`), G6 `unreact` (the bot's own reaction, no Manage Messages needed), and it grows with each port (create/edit channel, roles, ban: whatever the port needs, no more). It is the one place that talks to Discord, so the edge refusal metric and the fake Discord see every call. `GuildSettings` has what the framework reads (prefix, manage-bot role, fun, command errors); a feature reads and writes its own settings through its `storage.ts`. No feature imports `core`; a feature's database access is in its `storage.ts` (2.12). `ctx.schedule` (B2.2) queues a timed event; `ctx.collect` (B2.3) starts a transient collector (2.11); `ctx.user.name` is the username on interactions; `ctx.user.displayName` is the name the server shows (nickname, else display name, else username) on text commands and (since G6) in guilds' interactions, for audit log reasons. `GuildLookup` has the system messages channel (G9: old welcome configs post there). `ctx.isScheduled(key)` (G5) says whether a stored event, or a timer of this process, with that key is waiting. `followUp`, cancelling timed events and a logger come with their first users.

**Stored texts' pings** (G9, `mentions.ts`): a text a member stores for the bot to send later (welcome and goodbye messages, pinbottom; the ticket texts when G5 moves them) may ping only what its setter could: `setterMentions(ctx, text)` decides it when the text is set (everything with Mention Everyone; otherwise the users and the mentionable roles), `hasMentionEveryone(ctx)` is the setter's permission, and `textWithMentions(markdown, stored)` sends the text with what was stored.

### 2.8 Components and their state

**Persistent elements** generalise the button games and libfancy's persistent elements:

```ts
const ticTacToe = element<TttState, TttMsg>({
	kind: "TTT", // stored kind; also the usage counter key
	usageKey: "GAME", // ported games keep today's counter name
	requires: { guild: true }, // checked on every press
	encode(msg): string[], decode(parts): TttMsg | undefined, // the message in the custom_id
	render(state, ctx): Msg<TttMsg>, // pure; buttons carry messages: button({ label, on: { t: "place", x, y } })
	update(state, msg, ctx): Update, // { state?, response? } | { modal } — no state = unchanged
});
// start: return ticTacToe.create(ctx, initialState, { visibility: "public" })
```

- **Storage:** table `elements` (`id` bigint, starting at 2^31; `kind` varchar(20); `state` JSON as **text** (the same on SQLite and Postgres); `stage` int; `last_used`, indexed). `guild_id` is added by the first feature that must delete its elements when the bot leaves a guild. `panels` (saved panels) stays a feature table.
- **custom_id:** `E|<kind>|<id base36>|<stage>|<msg>`, `msg` the element's comma-separated parts (no `|` or `,` in a part), at most 100 characters with the position prefix; render throws if longer. **Uniqueness:** Discord refuses duplicate custom_ids in one message, and boards repeat buttons (inert cells, two buttons for one role), so every custom_id is sent as `#<index>#…`, its position in the message (deterministic). Dispatch strips `^#.+?#` before looking anything up, which old buttons need too: every posted `GRANTROLE`/`NONE`/`GAME` custom_id carries it.
- **Press path:** decode → lock (per element, in process) → load row → missing: the "stopped working" text (`goneText`, naming the element's `openedBy` command) → kind mismatch: the "out of date" text (`inactive`, naming it too). Both carry "Open a new one" when the element has a `home`: its `FRESH|<kind>` button opens the element's first page privately for the presser, after its `requires` → stage mismatch or a message that doesn't decode: **redraw** (below) → `requires` → `update` → if a new state: **`UPDATE … SET state, stage = stage + 1, last_used WHERE id = ? AND stage = ?`**, 0 rows (another process stored first): reload and redraw → respond (type 7 render at the new stage, then the update's response as a followup); no new state: touch `last_used`, send the response (default: ack). The lock is the real guarantee (each guild's presses come to one process: the edge shards by guild); the stored stage check is the backstop across processes. `update` runs before the write can still fail, so effects that can't be undone belong after it (in the response, or a later step).
- **Retention:** `last_used` set on every press that finds the row, a press on an older render included (as the games did); `src/jobs/retention.ts` purges `elements` after 90 days, as `games`.
- **Element routes** (`elementRoute({ prefix, parse })`, B2.3): an old custom_id format whose buttons press elements. `parse(parts)` gives the element kind, the row id, the stage and the element message's parts; the press then goes the element's way (lock, stage check, `requires`, `update`) and the message is rendered again with `E|…` ids. An id whose row and kind parse but whose stage doesn't gives `stage: undefined` and redraws; parts `parse` rejects are "no longer active"; so is a kind that isn't a registered element (since G3 no old code has such kinds; the panel editor's `PANL` was the last). The games' `GAME|<id>|<KIND>|<stage>|<name>` is one: their element messages are the old button names (`name.split(",")`), so an old button and an element button with the same name do the same thing. Usage is counted under the route's prefix. `fancylib` custom_ids say the game ended when the bot restarted, with the command for a new one.
- **Plain messages:** `element.post(ctx, state, channelId?)` stores a new element and posts its first render as a plain channel message (the old game commands post the board without a reply); the command then answers `noAnswer` on text (no reply) or whatever it answers on slash.
- **Ephemeral copies** (play against yourself): `create(ctx, state, { visibility: "private", first })`, same table; `first(state)` is another first message whose buttons are already the new element's ("You are already in the game." with a Play against yourself button).
- **Errors:** an element's errors look as every interaction error does: the error marker, privately (plans/ux-style.md rule 9; the `× Error:` style is gone).
- **Redraw on stale** (owner, E1): a press that can't act (an older render's button or select, a modal opened from one, a custom_id whose message the current code can't decode, the loser of two presses at once) updates the pressed message to the element's current state (type 7) and does nothing else: `update` doesn't run, a select's values and a modal's fields are dropped. Pressing again then acts, so buttons keep working across deploys that change an element's messages, a refused or failed edit (battleship's public message, a 10062), and restarts. Discord allows type 7 for every component interaction and for a modal submit that carries the message it was opened from; a modal without one is refused. The redraw checks `requires` against the presser (a denial answers as a press would); who sees it is whoever sees the message (an ephemeral board only its player), as custom_ids can't be forged (CLAUDE.md). It is refused with "This message is out of date, and I couldn't update it." when there is nothing to redraw into: a kind mismatch, no message, a layout message whose current render is a legacy message, or a stored state whose render throws (that error is reported, source `el:<kind>`). Counted as the usage event `element_stale` (`redrawn` / `refused`).
- **Retired elements**: an element kind a redesign replaced, whose buttons are still on posted messages (the old panel editor, `PANL`), is listed in its feature's `retiredElements` with where its job is done now (a `MovedTo`, as `moved()` takes). A press of one answers privately "These buttons have a new home." and that, and leaves the message as it is; counted as `element_stale` `retired`.
- **One game, several messages** (B2.3, battleship): a press knows the message it was on (`ctx.message.id`) and the pressed element's row (`ctx.element`: id and stage), so an element can store its public message and hand its id to the elements it opens; another element (a player's private board) changes that row with `ctx.elements.load`/`advance` and edits the public message with `element.viewAt(ctx, row)`, the render of a stored row with its custom_ids.
- **DMs:** components and commands in DMs answer "This only works in a server." (and a slash command that requires a server isn't offered in DMs at all, `slash.ts`), except a command whose `install` offers it in DMs (2.16); user install will be used deliberately.

**Stateless routes** for components whose data is in the custom_id:

```ts
route({ prefix: "GRANTROLE", parse: (parts) => ({ role: parts[0], sender: parts[1] }), requires: { guild: true },
        async handle(ctx, { role, sender }) { … } })
```

Existing prefixes stay byte-for-byte (`GRANTROLE`, `CREATETICKET`, `EDITMSG`, `SENDMSG`, `MSGACT`, `NONE`, `CONFIRM`). Prefix lookup through a `Map` (`safekeys` rule). Parts that don't parse answer the "out of date" text (`inactive`).

**Modals:** `{ modal }` from an element's `update` (its custom_id is the element's, so the submit goes to `update(state, decode([...parts, ...values]))`), or a `Response` `modal` from a command or route, whose submit goes to the route by prefix. Route modals keep their prefixes (`SENDMSG`, `EDITMSG`). A form's submit is the only copy of what was typed, so a form that stores something saves it as typed, problems and all, answers with a warning naming them (`savedWarning`, or a reply with `saved`, where that warning is the submit's first answer: it then gets no "Keep editing"), and shows them where the stored value is shown (its panel); what uses the value (a post, a reply) skips one with a problem. A form isn't refused for what was typed in it. A form that does something once (Send, Edit message, a ticket's answer) can't do that: every form the bot opens is kept (`elements/forms.ts`), and a refused submit's answer gets "Keep editing", which opens it again with what was typed.

**Selects** (B4): `select()` and the user, role, channel and mentionable menus go alone in a row and carry a custom_id or an element message like buttons; the chosen values are appended to the message parts like a modal's, and `ctx.input` has them typed with what Discord resolved (2.16).

A modal field's `key` sets its text input's custom_id (G9: the message tools keep `value`); submits are read in field order either way.

**Context menu** (G9, `menu.ts`): a feature lists `messageActions: [messageAction({ id, label, offer(ctx, message), run(ctx, message) })]`. The framework owns the one message command, "interpunct" (registered with the slash commands when any feature has actions), and the `MSGACT|<action>|<channel>|<message>` buttons (no route may take the prefix). The menu fetches the right-clicked message (`ctx.discord.fetchMessage`), answers privately with a button for each action whose `offer` says yes, or "There's nothing I can do with this message."; a button fetches the message again and returns `run`'s Response (a modal, a reply), so each action checks its permissions again. Usage: `context_menu|interpunct`, `component|MSGACT`. Errors as the old menu: "I can't find that message.", "That action is no longer available.", "I can't find that message any more."

### 2.9 Errors

- `fail(text, buttons?)` / `throw new UserError(text, buttons?)`: shown to the user, with a row of buttons under it when given (a usage error's Help, a stale press's Open a new one), result `ok` (today's convention for errors the command reports itself). Rendered per surface as today: text → `info.error` style, which honours the guild's `commandErrors` setting (`Info.ts:482-497`); interaction → ephemeral `<:error:…> text` for old-router commands and `× Error: text` for ex-libfancy commands. The UX pass unified the two styles: every interaction error is `<:error:…> text`.
- Anything else thrown: `reportError(guild, "cmd:<name>" | "el:<kind>" | "route:<prefix>", err, ctx)` and today's internal-error reply (`messages.failure.generic_internal_error` with the error code on text; "Uh oh! Something went wrong…" on interactions). Result `error`. Expected Discord errors (`isExpectedDiscordError`) in effects are logged, not reported.
- No `settle`/`runInBackground` in features; no empty catches.

### 2.10 Text commands and the dispatcher (B1 lookup, B3 dispatcher)

- B3 (done): `src/bot/dispatcher.ts` owns `MESSAGE_CREATE` on `core`, with the raw payload. Order: the collectors watching the channel; every feature's message hook in feature-list order (`events.message`; one with `ignored: true` also sees bots' messages: ticket transcripts, then pinbottom; a `background: true` hook, autodelete's, runs beside the others and the command); bots and webhooks stop here unless `testing.users` lists them; then `parsePrefix` (`text.ts`: the mention, `ip!` or nothing in DMs, the guild prefix); then the longest match over **one `TextRegistry`** of framework commands; then the features' **text fallbacks** in feature-list order (`Feature.textFallback: { usageName, run(ctx, commandText) }`, `text.ts`; G4): the first that answers (a `Response`; `undefined` passes it on) is sent as a text command's answer and counted under `usageName`, never the text typed. Custom commands are the one fallback. Then the docs-page fallback and the unknown-command reply (`unknownCommandFallbacks` in `src/bot/features/help/unknown-command.ts`). The prefix matches in any case (`Q!` works as `Q!` and `q!`), and the longest command name that ends at a space or at the end of the text wins, so `ip!warn eventuallyx` runs `warn` (D4.2 fixed both; `tests/scenarios/dispatcher.test.ts`).
- A framework command wins nothing by tie-breaking: a name defined by both is refused at startup (B1). Usage is counted under the command's own name, aliases merged.
- Usage counting uses today's keys: text name (aliases merged), `slash|/path`, `component|<kind or prefix>`, `modal`, `context_menu` (`src/observability/command-usage.ts`). Ported games keep the component key `GAME` (via the element's `usageKey: "GAME"`) so the counters stay comparable.
- There is no `Info` and no discord.js `Message`: the dispatcher works on the raw `MESSAGE_CREATE` payload and gives framework commands a `Ctx`. D1 removed the old router's entries and `src/legacy.ts`, D2 discord.js's `Client`.

### 2.11 Reactions, collectors, timers

- **Reaction hooks** (`events.reactionAdd(raw)`, returns handled): `src/bot/dispatcher.ts` listens to `core` `MESSAGE_REACTION_ADD` and, for people's reactions in guilds, runs the hooks in feature-list order until one returns true: tickets (invitation, 🗑️, 📝), then quickrank. No REST fetch per reaction: hooks get the raw payload (with `message_author_id`, and the reacting `member` with their roles). Since G5 a reaction hook gets a `BackgroundCtx` for the reaction's guild (`framework.reactionHooks`); since G6 a `ReactionCtx`, which adds the reaction's `channelId` and `collect` there, so a hook can wait for more reactions (quickrank's ✅). Every hook is a framework feature's since G6 (tickets: 🗑️, 📝 and the invitation; quickrank: rank emojis).
- **Message and member hooks get a `BackgroundCtx`** (G9): a message hook gets one for the message's guild (none in a DM), so pinbottom posts through `ctx.discord`; `framework.messageHooks` runs them for the dispatcher. **Member hooks** (`events.memberAdd(raw, ctx)`, `events.memberRemove(raw, ctx)`, raw GUILD_MEMBER_ADD / GUILD_MEMBER_REMOVE) all run in feature-list order from `src/bot/app.ts` (`framework.memberAdded`, `framework.memberRemoved`), after autoban on a join; the welcome feature posts the welcome and goodbye messages there.
- **Transient collectors** (`Collectors` in `events.ts`, the process's instance made by its `createCollectors`): one message's reactions or one channel's messages, in memory, per process, ended by hand, by time (at most 15 minutes) or, with `idle`, once nothing has arrived for that long, lost on restart. Trivia and randomword use `ctx.collect` since B2.3 (`Info.handleMessages` went with them), quickrank's 60 s window since G6 (`Info.handleReactions` went with it). They rely on the edge sharding by guild; in tests a collector for a guild this process doesn't get events for is an assertion failure, which fails the test (`tests/scenarios/collectors.test.ts` runs two processes). Framework features use `ctx.collect.reactions(messageId, { time, idle, on, end })` and `ctx.collect.messages({ … })` on the ctx's channel (B2.3): the callbacks get the raw gateway payloads (people's and bots' events alike), `end` runs once when the collector has ended (a game's last edit), and what they throw or reject with is reported (`reportError`, source `collect`), not lost; the collector goes on. A handler can return its answer while its collector runs (trivia answers `/play trivia` at once and plays on in the channel). `testCtx()` exposes its `collectors` so unit tests can feed events.
- **Durable timers** (`timers.ts`, B2.2): a feature declares `timedEvent({ kind, parse, run })` and lists it in `timedEvents`; `ctx.schedule(event, payload, { in, key })` queues it on the timed events scheduler (`src/jobs/timed-events.ts`) as content `{ kind: "feature", event, guild, data }` (the guild is in the content too; G5 made `for_guild` text, so SQLite no longer reads it back as a lossy number). An event a minute or more ahead is a row and survives restarts; a sooner one is an in-memory timer, as for autodeletes. `run(ctx, payload, { due })` gets a `BackgroundCtx` (guild, guilds, discord, schedule, isScheduled, now: no user or channel) and when the event was due (the row's time, so a reminder can say it's late: G10); a stored event runs in the scheduler's process (the first bot process), which may not hold the guild, so `run` must not rely on `ctx.guilds` or the discord.js cache knowing it; `parse` validates the stored JSON, since rows outlive code. `ticket_autoclose` is the first kind and reminders (`send_pm`, G10; a migration moved the rows of the old `{ kind: "send_pm" }` shape) the second; `ticket_delete` (G5) the third. Events are not routed to the process that holds the guild: G5's runs read Discord over REST and the database only, and the one thing that needed cross-process agreement (a 🗑️ in the owner process while process 0's autoclose waits to delete) asks the scheduler with `ctx.isScheduled` instead of an in-memory flag. Routing by shard stays open for the first event whose run needs the guild's gateway state.
- Quickrank's emojis are the server's own (`arg.emoji`, since G11's port of the emoji argument); `quickrank list` fetches an emoji's name with `ctx.discord.emoji` (G6).

### 2.12 Storage

Each feature owns `features/<name>/storage.ts` over the shared DB handle; settings are read through the cached guild row (`GuildRow.loadRow`) and written per field. Phase 7 replaces the handle. Element state goes through `elements/store.ts` only.

### 2.13 Docs

`command.docs` produces the command's help page (`helpPage` body and summaries, as the old `NewRouter.ts:151-195` built it), its `DocsCommand` in the docs registry (`src/bot/framework/docs/registry.ts`, built once by `runtime.ts` and passed to what reads it) and slash description (`slashPlainText`), so help, the website (`src/bot/site/sitegen.ts`), `docs-output.test.ts` and `slash-forms.ts` don't change. Docs text is Discord markdown with helper calls (`{Command|purge}`: `src/bot/framework/docs/helpers.ts`), bound for each place it shows: Discord, the website, top.gg's Markdown, plain text. `Feature.docsPages` covers pages that aren't commands (G11): `{ path, title, summary, body }` for a guide or topic page, `{ path, error: { overview, detail, mainPath } }` for an error page; the runtime makes them `webPage`/`errorPage` pages of the registry (two pages at one path are refused when the registry is built). Help, the website, argument errors and the text docs fallback find them there. `ctx.docs` is the docs lookup (G7's `docsError` uses it too): a page's summaries (`page`) and whole text (`body`), the help page of a text command by any of its names (`commandPath`; every text command has one, as `command()` refuses `page: false` without `text: false`), and the docs text as a surface shows it (`toDiscord`). The help command (`features/help`) is built on it.

### 2.14 Testing

- **Scenario tests stay unchanged** for every port (they talk Discord protocol). A port that has to change one says why in its commit message.
- **Every persistent element gets a restart test:** create, `t.bot.restart()`, click, assert the update (as `timed-events.test.ts:148` does for timers).
- **Unit tests** under `tests/unit/bot/framework/` for the codec (custom_id round trip, 100-char limit), text arg parsing (ported from today's behaviour, table-driven), `requires` decisions (permission matrices from `GuildState`), the click path (stage race with two concurrent updates), and per feature for pure `render`/`update` with `testCtx()` (`tests/unit/helpers/test-ctx.ts`).
- B1 adds a framework scenario test file (`tests/scenarios/framework.test.ts`) with a test-only feature (`tests/fixtures/features/fwtest`, given to the bot by the tests: a counter element with a modal, a route, text+slash commands, errors, a deferred answer) so the framework is covered before the first port.

### 2.15 What the framework will NOT do

- No discord.js: no `Client`, structures, collectors or caches. No member or message caches of its own.
- No hot reloading and no `require()`-based registration.
- No buttons found by position, and no in-memory component state (except the bounded transient collectors).
- No JSX, no `u()`/localization layer.
- No guild-specific slash commands.
- No generic "effects as data" interpreter: effects are awaited calls on `ctx`.
- No user-install support in features yet: `command()` has the `install` option (2.16), and no feature sets it until that work starts.
- No behaviour changes inside a port beyond what a task names (buttons over reactions, durable ticket timers), each pinned first.
- It doesn't keep old reaction UIs alive for new messages: once a feature has buttons, only messages posted before keep their reaction handlers.

### 2.16 Discord features

What Discord offers in December 2026 that the bot was written without, and what each needs from the framework (B4). Sources: the Discord developer docs (`github.com/discord/discord-api-docs`, `developers/`, changelog up to 2026-12-10) and `discord-api-types` 0.38.64 (the latest 0.38, installed). "Built" means B4 added it to the framework, unused by features until a port or the UX work needs it; "notes" means nothing is built.

| feature                                                          | matters here                                                                                        | framework                                                 |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Embeds                                                           | yes, now: quote, ticket logs, speedrun, panel/game messages clearing them (`embeds: []`)            | built: `embed()` on `Msg`                                 |
| Select menus (string, user, role, channel, mentionable)          | yes: gamelib selects, panel editor (roles/emoji), trivia answers, role pickers instead of reactions | built: `select()`, `userSelect()` …, values to handlers   |
| Components v2 (layouts)                                          | later (UX work): panels, game boards, help, ticket panels                                           | built: `layout()` and its blocks                          |
| Modal label, text display, selects, file upload, radio, checkbox | later: panel editor, ticket forms, settings                                                         | built: `modal({ items })`, `ctx.input`                    |
| Collapsible (24), overflow menu (25, 26), color picker (28)      | later: help pages, small print and error details folded; per-item actions in the panel builder      | built: `collapsible()`, `overflowMenu()`, `colorPicker()` |
| User install, command contexts                                   | later, deliberate (owner decision); DMs refuse today                                                | built: `install` option, rule below; not used             |
| Attachments (upload), attachment option                          | some: transcripts, exports; an attachment argument for e.g. importing quotes                        | built: `files` on messages, `arg.attachment()`            |
| Localized names and descriptions                                 | yes: every text is in a locale's catalog (2.17); English is the only one                            | built: another catalog fills the `*_localizations`        |
| Polls                                                            | maybe (`vote` could use one; today reactions)                                                       | built: `poll` on `Msg` (small)                            |
| `silent` (SUPPRESS_NOTIFICATIONS), SUPPRESS_EMBEDS               | yes for bulk notices (autodelete, logs)                                                             | built: `silent` on `Msg`                                  |
| Premium (SKU) buttons, entitlements                              | no (no paid features)                                                                               | built: `button({ skuId })` (tiny); entitlements: notes    |
| Forwarding, message snapshots                                    | little: autodelete/pinbottom see forwards (`HAS_SNAPSHOT`) as messages without content              | notes                                                     |
| Interaction callback `with_response`                             | useful later: an element learning its message id without a second request                           | notes                                                     |
| Entry point commands, activities                                 | no                                                                                                  | notes                                                     |
| Voice messages, soundboard, onboarding                           | no                                                                                                  | notes                                                     |

**Components v2** (`components/reference.mdx`, `resources/message.mdx`)

- Flag `IS_COMPONENTS_V2` (1 << 15). With it a message has only `components`: `content`, `embeds`, `poll` and stickers are refused (400), and attachments show only where a component references them (`attachment://name`).
- Top level: action row, section, text display, media gallery, file, separator, container. A container (`accent_color` 0–0xFFFFFF or null, `spoiler`) holds rows, text displays, sections, galleries, separators and files (no container in a container). A section has 1–3 text displays and one accessory, a button or a thumbnail. Thumbnail and gallery items take a media URL (or `attachment://`), alt text (≤1024) and `spoiler`; a gallery has 1–10 items. A file component takes only `attachment://name`. Separator: `divider` (default true), `spacing` 1 small / 2 large.
- Collapsible (24, top level or in a container): 1–10 parts, each a `label` ≤100, optional `description` ≤100 and `expanded`, holding rows, sections, texts, galleries, files and separators. Opening one is local to each member (no interaction). Overflow menu (25, v2 only, in a row beside buttons or as a section's accessory): groups with an optional `label`, 1–8 menu action items (26) in all, each a `label`, `description`, `emoji`, `disabled`, and style default, danger (both with a `custom_id`, pressed as a button is) or link (`url`). Color picker (28, in a modal's label): optional `default` 0–0xFFFFFF, submitted as `value`, an integer or null. `discord-api-types` marks all four unstable.
- Limits: 40 components per message counting nested ones; 4000 characters over all text displays in a message (or modal). Legacy messages keep their limits: 5 rows, 2000 characters of content, 10 embeds.
- Component `id`: optional 32-bit integer, unique in the message, filled in sequentially when left out (legacy components report `id: 0`), returned in interactions. The framework doesn't need it (custom_ids carry everything) and leaves it out.
- Mentions in text displays ping according to `allowed_mentions`, as content does. An edit without `allowed_mentions` falls back to the defaults, so the framework sends the allowlist on every edit (as it already does).
- **No switching back:** the flag can't be removed. On edit, `flags` accepts setting `IS_COMPONENTS_V2` but never clearing it, and an edit that sets it must reset whichever of `content` (to `null`), `embeds` (`[]`), `sticker_ids` (`[]`) and `poll` (`null`) the message uses (Edit Message, `resources/message.mdx`). Attachments aren't mentioned: ones the layout doesn't reference stop being shown. A poll message can't be edited at all.
- **The framework's rule** (owner decision 2026-12-11: games posted today as legacy messages must keep working when they are re-styled as layouts): rendering a layout onto a legacy message upgrades it. An interaction update that turns a legacy message into a layout sends `content: null, embeds: []` with the flag (the interaction's `message.flags` tell which it is; a layout already gets nothing extra); a `ctx.discord.edit` with a layout always sends them, since it doesn't know the message. Element code doesn't need to know a message's history. A layout never becomes a legacy message: an interaction update that tries throws before anything is sent; `ctx.discord.edit` can't know, and Discord refuses it (400). The fake Discord enforces all of it (`tests/scenarios/framework-discord.test.ts`).
- Works in interaction replies, followups and edits, ephemeral too. A deferred reply's callback accepts only `EPHEMERAL`, so the flag goes on the edit that fills it (the slash bridge keeps it there).
- Text commands answer with a Discord reply to the command's message (`message_reference` with `fail_if_not_exists: false`, so the answer still posts if the command was deleted meanwhile), legacy or v2; the marker (`<:error:…>`) starts the first text display, and the reply pings the author (`replied_user`) only when the answer wouldn't be noticed otherwise. Where it can't be a reply, the answer starts with `<@author>, ` instead: the command deletes its own message first (purge: `progress(…, { commandDeleted })`), the view replies to another message, or the bot lacks Read Message History.

**Select menus**

- Types 3 (string: up to 25 options, `label`/`value`/`description` ≤100, `emoji`, `default`), 5 user, 6 role, 7 mentionable, 8 channel (`channel_types`). Common: `custom_id`, `placeholder` ≤150, `min_values` 0–25 (default 1), `max_values` ≤25 (default 1), `disabled` (messages only). User/role/channel/mentionable take `default_values: [{ id, type: "user" | "role" | "channel" }]`, within min/max.
- In messages a select is alone in its action row (a row is up to 5 buttons or one select). In modals it goes in a label, with `required` (default true).
- A press comes as a component interaction with `data.values` (strings; snowflakes for entity selects) and `data.resolved` (`users`, partial `members`, `roles`, partial `channels`). The framework appends the values to the custom_id's parts (as modal fields are) and gives them typed on `ctx.input`.

**Modals** (`components/reference.mdx`, `interactions/receiving-and-responding.mdx`)

- Title ≤45, custom_id ≤100, 1–5 top-level components: label, text display, or (deprecated) an action row with a text input. Today's modals use the deprecated form; they keep it so their payload doesn't change, and new modals use labels.
- Label: `label` ≤45, `description` ≤100, exactly one component: text input, any of the five selects, file upload, radio group, checkbox group or checkbox.
- File upload: `min_values` 0–10, `max_values` ≤10, `required`, `file_types`; the files come back as attachment ids with objects in `data.resolved.attachments`, limited by the user's upload size (`attachment_size_limit` on the interaction).
- Radio group (2–10 options, `required`), checkbox group (1–10 options, `min_values`/`max_values`, `required`), checkbox (`default`, can't be required): released in the 2026 changelog, not preview; built.
- Submission: `data.components` mirrors the modal; each label has `component: { type, custom_id, value | values }` (text: string; selects, checkbox group, file upload: string[]; radio: string | null; checkbox: boolean); text displays come back as `{ type: 10, id }`. A modal can't answer a modal submit; `UPDATE_MESSAGE` can, when the modal came from a message.

**User-installable apps and contexts** (`resources/application.mdx`, `interactions/application-commands.mdx`)

- A command's `integration_types` (0 guild install, 1 user install) and `contexts` (0 guild, 1 the bot's DM, 2 other DMs and group DMs) decide where it shows. Left out, Discord uses the app's defaults: guild install, and every context unless the framework limits it to guilds (2.5). `dm_permission` is deprecated in favour of `contexts`.
- Interactions carry `context`, `app_permissions` (the bot's permissions in the channel, always present) and `authorizing_integration_owners` (`"0"`: the guild id, or "0" in the bot's DM, present when the guild installed the app; `"1"`: the user who installed it).
- **A user-installed command can run in a guild the bot isn't in.** Then `authorizing_integration_owners` has no `"0"`, there is no bot member, `GuildState` knows nothing about the guild, channel REST calls fail, and at most 5 followups are allowed. `USE_EXTERNAL_APPS` denied makes the response ephemeral. The bot's permissions there are `app_permissions`, never computed ones.
- **Rule (built as a definition-time check):** a command that opts into user install (`install.integrationTypes` includes `"user"`) or into DM contexts can't declare guild requirements: `requires.guild`, `fun`, `runner` permissions (they need the guild's roles), `bot` permissions (`bot.in`, `guildWide`, or here), and guild-reading arguments (`channel`, `role`) are refused by `command()` with an error at startup, so opting in can't silently skip a check. Such a command gets `ctx.guild` undefined outside guilds that installed the bot. When a feature needs guild checks in a user-installed command, the framework grows per-context requirements that read `app_permissions` (the bot) and the interaction member's `permissions` (the runner) instead of `GuildState`.

**Other features**

- Attachments: uploads are multipart, `files[n]` plus `attachments: [{ id: n, filename, description (alt text) }]` in the JSON; referenced as `attachment://filename` from embeds (images) and v2 files/media. Default limit 20 MiB per file, 25 MiB per request. On edit, `attachments` lists the files to keep. The `ATTACHMENT` option (type 11) gives an id resolved in `data.resolved.attachments`. The framework sends `files` through `core` (REST) and the interaction responder (`InteractionHelper` already takes files).
- Polls: `poll: { question: { text ≤300 }, answers ≤10 × { poll_media: { text ≤55, emoji } }, duration (hours, ≤32 days), allow_multiselect }`; not editable, not in v2 messages, bots can't vote; votes arrive as `MESSAGE_POLL_VOTE_ADD/REMOVE` with the `GUILD_MESSAGE_POLLS` intent. `poll` on `Msg` covers sending; reading votes would need the intent (notes).
- Forwarding: a message with `message_reference: { type: 1, message_id, channel_id }` forwards; received forwards have `HAS_SNAPSHOT` and `message_snapshots[0].message` (content, embeds, attachments, no author). Features that read content (autodelete's text-only rule, pinbottom) see a forward as a message without content: a port that cares checks the snapshot (notes).
- `with_response=true` on the interaction callback returns the created message (`resource.message`) instead of 204: lets a reply learn its message id in the same request (notes; the responder would grow a return value).
- Entry point commands (type 4, activities) and `LAUNCH_ACTIVITY`: not for this bot.
- Premium buttons: style 6 with `sku_id` only; the `PREMIUM_REQUIRED` callback is deprecated. Interactions carry `entitlements`.
- Localization: `name_localizations` / `description_localizations` on commands, options and (names) choices, same limits as the base field; interactions have `locale` and `guild_locale` and always use default names. Built on `command()` as `localizations`; options and choices can follow when a feature has translations.
- Message flags: `SUPPRESS_NOTIFICATIONS` (1 << 12) as `silent`, `SUPPRESS_EMBEDS` (1 << 2). Embed limits: title 256, description 4096, 25 fields (name 256, value 1024), footer 2048, author 256, 6000 over all embeds of a message (checked by `embed()`'s render).
- Without the `MESSAGE_CONTENT` intent content, embeds, attachments, components and polls arrive empty except in DMs, mentions and the bot's own messages (the bot has the intent today).
- Channel obfuscation: channels the bot can't view arrive named `___hidden___` with `CHANNEL_OBFUSCATED` (1 << 17); interactions aren't obfuscated. `GuildState` treats them as channels the bot can't see, which the permission checks already do.
- New permissions `PIN_MESSAGES` (1 << 51), `BYPASS_SLOWMODE` (1 << 52), `USE_EXTERNAL_APPS` (1 << 50): pinbottom needs `PIN_MESSAGES` where Discord has split it from Manage Messages (G-port that owns pinbottom checks).

### 2.17 Text and locales

Every text a user sees comes from a locale's catalog. English is the only locale; the rest is how another would be added.

- **Catalogs.** `src/bot/framework/i18n.ts` has the types and the helpers. Each area has its part in a `strings.<locale>.ts` file: the framework's in `src/bot/framework/strings.en.ts` (`t.framework`, with `t.framework.format` for numbers, durations, lists, plurals, ordinals and audit-log reasons), each feature's in `src/bot/features/<name>/strings.en.ts` (`t.<name>`, which the file adds to the `Catalog` interface). `src/bot/catalogs.ts` puts them together and picks a locale's catalog (`catalogFor`). Another locale is a `strings.<locale>.ts` per area and one more object in catalogs.ts typed `Catalog`, so it can't miss a text or take other values.
- **What a catalog holds.** A plain string is a `Plain`: shown as it is in labels, titles and descriptions, escaped where it goes into markdown. md`…` is markdown (its values escaped, a `Text` value kept with its pings); plain`…` is a Plain with values. A text with values is a function of them, and the whole sentence is in the catalog (word order differs between languages); plurals use the locale's rules (`pluralsOf`). Docs text is a Plain whose helper calls each place binds (`src/bot/framework/text-tree.ts` bindCalls).
- **Trees until sent.** A `Text` or a `Plain` is a tree (`src/bot/framework/text-tree.ts`): a catalog's text keeps its key, a template its own text and its values. It is rendered to a string only where the framework puts it into what it sends Discord (`plainField`, `markdownField` in `wire-text.ts`) or stores (`markdownOf`, `plainOf`); `toString` throws, so lint (`no-base-to-string`) finds a join or a template that would make one a string. Pass a catalog's text to another catalog function as a Plain (`joinPlain` puts several together), not as a string, so the string review can tell its parts apart (`plans/string-review.md`).
- **Which locale.** `ctx.t` is the locale of whoever the answer is for (the interaction's `locale`; a text command's server's); `ctx.guildT` the server's (`guild_locale`), for what is posted for everyone: welcomes, logs, ticket messages, reposts, audit-log reasons. A timed event or event hook has the server's. Definitions (commands, arguments, docs pages, slash groups, settings areas, message actions) hold `Localized` texts, `(t) => t.area.text`, read in the locale they're shown in: the docs registry and the slash payloads are built from the default catalog.
- **Not translated.** Command names and aliases, the text syntax (`channel`, `->`), custom_ids, docs paths, and what users and servers wrote. A user's or a server's own text goes through `userText` (escaped), `userPlain` (a label) or `userMarkdown` (shown as written), so it reads as such where it's used; `fixedText` is text that is the same in every language (emoji, digits, symbols).
- **Enforcement.** Only catalogs make `Plain` and `Text`, and every framework parameter a user sees takes one (`TextLike`, `PlainLike`, `MarkdownLike`, `LocalizedPlain`), so a bare string doesn't compile. The tests turn on `TextOptions`' `unlocalizedText` (`tests/unlocalized-text.ts`, also in the test build for the test features), which lets a bare string stand for text there (`Unlocalized`); the bot's own build doesn't. The lint rule `local/no-unlocalized-text`, on all of src/bot, refuses text made outside a catalog (`markup`, `md`, `plain`, `raw`), words given to the `user*` and `fixedText` helpers, `as Plain`, and src/lib's English-only helpers.
- **The pseudo-locale.** With `INTERPUNCT_TEST_PSEUDO_LOCALE` (tests only), every locale's catalog is English, and each catalog text is rendered in ⟦ ⟧ (`setRenderOptions` in `src/bot/catalogs.ts`). `tests/scenarios/pseudo-locale.test.ts` runs every slash command that needs no options, each button and first menu choice of their replies, each command typed and its help page, and reads the slash descriptions: what a user sees outside ⟦ ⟧ may only be mentions, links, names and numbers.
