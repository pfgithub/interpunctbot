// The fun feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	md,
	plain,
	pluralsOf,
	type Plain,
} from "../../framework/i18n";
import { Text } from "../../framework/markup";

const plural = pluralsOf("en");

/**
 * A number as the catalog writes it, put in markdown as it is: escaping would mark one
 * like "25.0%" as a list item.
 */
/** Text the catalog builds with markdown in it, as written (not escaped). */
const written = (n: Plain | string) =>
	typeof n === "string" ? new Text(n) : new Text(n.node);

/** `texts` one after another, with `gap` (no words: an invisible separator) between them. */
function joined(texts: readonly Text[], gap: string): Text {
	return texts.reduce((all, text) => md`${all}${gap}${text}`);
}

export const en = defineCatalog({
	award: {
		description:
			"Give someone a certificate-style award with your own text.",
		examples: ["award {Mention|@owner} best owner"],
		/** the certificate: who gets it, and the award (as they typed it) */
		certificate: (user: Text, award: Text) => md`## 🏅 Award
Congratulations ${user}, you have been granted the award
### ${award}
-# for all your dedication and hard work!`,
	},
	eval: {
		description: "Pretend to run JavaScript. It only knows a few inputs.",
		extendedDescription:
			"It doesn't run code. It answers 1 + 1, client.guilds.cache.size and a few others, and gives a syntax error for anything else.",
		examples: ["eval 1 + 1"],
		/** what client.token answers */
		no: "no",
		pending: (loading: Text) =>
			md`${loading} Promise { <state>: "pending" }`,
		/** the "resolved" Message, as JavaScript would print it */
		message: (author: Text, content: Text, createdAt: string) =>
			md`Message { author: ${author}, content: "${content}", createdAt: ${createdAt}, ...30 more }`,
		// prettier-ignore
		syntaxError: md`\`\`\`diff\n- SyntaxError: expected expression, got ')'\n\`\`\``,
	},
	members: {
		description:
			"Count the members of this server, or the members who have a role.",
		extendedDescription:
			"With a role, it also shows what share of the server has it. If several roles have that name, you get one line for each.",
		examples: ["members", "members {Mention|@cool}"],
		role: "Count only members with this role",
		count: (n: number) =>
			plural(n, {
				one: md`This server has ${n.toLocaleString("en-US")} member.`,
				other: md`This server has ${n.toLocaleString("en-US")} members.`,
			}),
		/** members with a role, and their share of the server (0 to 1) */
		withRole: (n: number, role: Text, share: number) => {
			const shown = share.toLocaleString("en-US", {
				style: "percent",
				minimumSignificantDigits: 3,
				maximumSignificantDigits: 3,
			});
			return plural(n, {
				one: md`This server has ${n.toLocaleString("en-US")} member with the role ${role} (${written(shown)}).`,
				other: md`This server has ${n.toLocaleString("en-US")} members with the role ${role} (${written(shown)}).`,
			});
		},
	},
	userinfo: {
		description:
			"Show when someone joined Discord and when they joined this server.",
		extendedDescription:
			"The slash form answers only you, and the text form answers in the channel. Mentions in the answer don't ping. Right-click a member (on a phone, hold their name), then Apps → **User info**, for the same answer, only to you.",
		examples: ["userinfo {Mention|@owner}"],
		user: "Who to look up",
		heading: (user: Text) => md`## Info about ${user}`,
		/** when, in seconds: Discord shows it relative and absolute, in each reader's time */
		joinedDiscord: (s: number) =>
			md`Joined Discord <t:${s}:R> · <t:${s}:D>`,
		joinedServer: (s: number) =>
			md`Joined this server <t:${s}:R> · <t:${s}:D>`,
		// prettier-ignore
		notAMember: md`-# Not a member of this server.`,
		avatar: "Their avatar",
	},
	stats: {
		description:
			"Show how many servers inter·punct is in, how long it has been running and how fast it answered.",
		examples: ["stats"],
		notReady: "not ready yet",
		/** the servers this bot process has, and its shard */
		here: (n: number, shard: number | undefined): Plain =>
			shard === undefined
				? plain`${n.toLocaleString("en-US")} on this shard`
				: plain`${n.toLocaleString("en-US")} on this shard (id ${shard})`,
		/** every process's servers and users, if known */
		servers: (
			here: Plain | string,
			all: { servers: number; users: number } | undefined,
		): Plain =>
			all
				? plain`${all.servers.toLocaleString("en-US")} total, ${here}. Serving about ${all.users.toLocaleString("en-US")} users.`
				: plain`${here}.`,
		/** each process's shards and servers: "0:1: 5, 2:3: 4" */
		shards: (
			processes: readonly {
				shardIds: readonly number[];
				guilds: number;
			}[],
		) =>
			md`\n**Shards**: ${processes.map((p) => p.shardIds.join(":") + ": " + p.guilds).join(", ")}`,
		text: (
			servers: Plain,
			uptime: Plain,
			shards: Text | string,
			ms: number,
		) =>
			md`## Statistics
**Servers**: ${servers}
**Uptime**: ${written(uptime)}${shards}
**Handled in**: ${ms}ms`,
		/** then how long Discord took to show it */
		took: (stats: Text, duration: Plain | string) =>
			md`${stats}\n**Took**: ${duration} to send this message.`,
	},
	inspirobot: {
		description: "Post a random inspirational poster from inspirobot.me.",
		extendedDescription: "The text form also answers to inspireme.",
		examples: ["inspireme"],
		/** the poster's alt text: its words are in the picture, which the bot can't read */
		poster: "A random inspirational poster from inspirobot.me",
	},
	jokes: {
		notFoundDescription: "Ask for a list of commands (it's a joke).",
		notFound: (name: string, other: Text) =>
			md`Command \`${name}\` not found, type ${other} for a list of commands.`,
		load: {
			description:
				"Show a fake loading message for about 30 seconds, then your message.",
			extendedDescription:
				"{Interpunct} deletes your command message if it can, then edits its reply a few times before showing your text.",
			examples: ["load done!"],
			label: "message",
			start: (user: Text, loading: Text) => md`${user}, ${loading}`,
			/** the loading message's later steps */
			steps: [
				(start: Text) => md`${start} Just one moment...`,
				(start: Text) =>
					md`${start} This is taking a bit longer than expected...`,
				(start: Text) => md`${start} Please wait, fetching results...`,
			],
			done: (user: Text, success: Text, text: Text) =>
				md`${user}, ${success} ${text}`,
		},
		play: {
			description: "Show a fake music player for the song you name.",
			extendedDescription:
				"It doesn't play anything. Without a song, or with a game's name, it says how to start a game instead: {LinkDocs|/help/games}.",
			examples: ["play never gonna give you up"],
			/** the song in the example of the text form */
			exampleSong: "never gonna give you up",
			howTo: (play: Text, example: Text) =>
				md`To play a game, use ${play}. To pretend to play a song, give its name: ${example}`,
			nowPlaying: (song: Text) => md`Now playing: ${song}
󠀀󠀀󠀀0:01━━━━━━●─────── 0:02
󠀀󠀀󠀀⇆ㅤㅤㅤ◁ㅤㅤ❚❚ㅤㅤ▷ㅤㅤㅤ↻`,
		},
		acceptAll: {
			description: "Accept all cookies, in a manner of speaking.",
			examples: ["accept all"],
			// prettier-ignore
			answer: md`You made the right choice!`,
		},
		vdb: {
			description: "Run a command in a pretend debugger.",
			label: "command",
			// prettier-ignore
			help: md`Uh oh! VDB debugging mode is not enabled. Help is not enabled.`,
			// prettier-ignore
			apropos: md`if -- Execute nested commands once IF the conditional expression is non zero.
while -- Execute nested commands WHILE the conditional expression is non zero.
x -- Examine memory: x/FMT ADDRESS.`,
			// prettier-ignore
			quit: md``,
			undefinedCommand: (typed: Text) =>
				md`Undefined command: "${typed}". Try "help".`,
			/** what was typed, the answer, and quitting */
			session: (typed: Text, answer: Text) =>
				md`${typed}\n${answer}\n(vdb) quit`,
			// prettier-ignore
			idle: md`|`,
			screen: (session: Text) => md`\`\`\`
GNU vdb (VDB) 2.4.1
Copyright (C) 2019 Free Software Foundation, Inc.
License GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>
This is free software: you are free to change and redistribute it.
There is NO WARRANTY, to the extent permitted by law.
Type "show copying" and "show warranty" for details.
This VDB was configured as "x86_64-pc-btw-i-use-arch".
Type "show configuration" for configuration details.
For bug reporting instructions, please see:
<http://www.gnu.org/software/vdb/bugs/>.
Find the VDB manual and other documentation resources online at:
    <http://www.gnu.org/software/vdb/documentation/>.

For help, type "help".
Type "apropos word" to search for commands related to "word".
(vdb) ${session}\n\`\`\``,
		},
		cube: {
			description:
				"Post a picture of a cube, with a link to the cube tutorial.",
			examples: ["cube"],
			/** the picture's alt text */
			picture: "A cube rendered in Blender",
			/** the link to the cube tutorial on the website */
			tutorial: "Making a cube in Blender",
		},
		snek: {
			description: "Post a snake.",
			examples: ["snek"],
			snake: (head: Text, body: Text) => md`${head} ${body}`,
		},
	},
	ping: {
		description:
			"Check that inter·punct is answering. It replies with Pong.",
		examples: ["ping"],
		// prettier-ignore
		pong: md`Pong!`,
	},
	pong: {
		description: "Reply Ping!, the other way around from ping.",
		extendedDescription: "One time in ten it misses instead.",
		examples: ["pong"],
		// prettier-ignore
		ping: md`Ping!`,
		// prettier-ignore
		miss: md`\\*misses\\*`,
	},
	needle: {
		description:
			"Find the one needle hidden among the spoiler-tagged haystacks.",
		extendedDescription:
			"Open the spoilers until you find the one that shows \\|\\|\\|\\|\\|.",
		examples: ["needle"],
		/** `count` haystacks, the needle at `at`, with `gap` between them */
		field: (at: number, count: number, gap: string) =>
			md`Find the needle (|):\n${joined(
				Array.from({ length: count }, (_, i) =>
					i === at ? md`|||||` : md`|| ||`,
				),
				gap,
			)}`,
	},
	bubblewrap: {
		description: "Post a sheet of bubble wrap to pop by opening spoilers.",
		extendedDescription: "One of the 80 bubbles says Pöp.",
		examples: ["bubblewrap"],
		/** a sheet `width` by `height`, the one that pops at `pop` */
		sheet: (width: number, height: number, pop: { x: number; y: number }) =>
			md`\u200B\n${joined(
				Array.from({ length: height }, (_, y) =>
					joined(
						Array.from({ length: width }, (_, x) =>
							x === pop.x && y === pop.y
								? md`||Pöp||`
								: md`||Pop||`,
						),
						" ",
					),
				),
				"\n",
			)}`,
	},
	tiny: {
		description: "Rewrite your text in tiny superscript letters.",
		examples: ["tiny Hello World"],
	},
	small: {
		description: "Rewrite your text in small capital letters.",
		examples: ["small Hello World"],
	},
	time: {
		description:
			"Show the current date and time, in each reader's own time zone.",
		extendedDescription:
			"{Interpunct} replies with a Discord timestamp, which Discord shows in each reader's time zone.",
		examples: ["time", "time ET"],
		noTimeZones:
			"Time zones aren't supported yet. Send it without one, and Discord shows the time in each reader's own time zone.",
		/** now, in seconds: Discord shows it in each reader's time zone */
		now: (s: number) => md`<t:${s}:F>`,
	},
	color: {
		description:
			"Show a color from its hex code, with its red, green and blue values.",
		examples: ["color #ff8800"],
		label: "hex code",
		notAColor: (typed: Text) =>
			md`${typed} isn't a hex color. Give one like #ff8800 or #f80.`,
		heading: (digits: string) => md`## #${digits}`,
		values: (r: number, g: number, b: number) =>
			md`Red ${r} · green ${g} · blue ${b}`,
		square: (digits: string): Plain => plain`A square of #${digits}`,
	},
	minesweeper: {
		description:
			"Post a minesweeper board made of spoilers, to open one square at a time.",
		extendedDescription: `Tap a square to open it. The top-left corner is open for you. By default the board is 13×15, medium, with emoji. Add any of, in any order:
- a difficulty: easy, medium, hard, veryhard, epic or ultra
- a mine percentage, like 20%
- a size, like 10x10 (at most 25x25)
- a theme: emojis, numbers or customemojis
- flag: a spoiler after each square, to mark mines
- group: empty squares next to each other open together

In the slash form, the difficulty and the theme are choices, and the other options are suggested as you type them. **New board** under a board posts another one like it.

### Common problems
- "That board doesn't fit in one message" → Pick the size it suggests, or a smaller one.`,
		examples: ["minesweeper 3x3 0%"],
		options:
			"Any of: a mine percentage like 20%, a size like 10x10, flag, group",
		difficulty: "How many of the squares are mines",
		themeOption: "What the squares show",
		/** the themes, as the slash command's choices */
		themes: {
			emojis: "Emojis",
			numbers: "Numbers",
			customemojis: "Custom emojis",
		},
		newBoard: "New board",
		unknownOption: (
			option: string,
			difficulties: readonly string[],
			themes: readonly string[],
		): Plain =>
			plain`There's no option ${option}. Options: a difficulty (${difficulties.join(", ")}), a mine percentage like 20%, a size like 10x10, a theme (${themes.join(", ")}), flag, group.`,
		/** the difficulties' names in the board's heading */
		difficulties: {
			easy: "easy",
			medium: "medium",
			hard: "hard",
			veryhard: "very hard",
			epic: "epic",
			ultra: "ultra",
		},
		custom: (percent: number): Plain => plain`${percent}% mines`,
		named: (difficulty: Plain | string, percent: number): Plain =>
			plain`${difficulty} (${percent}% mines)`,
		theme: (theme: string): Plain => plain`${theme} theme`,
		/** the board's heading: its size, difficulty, mines and options */
		heading: (
			width: number,
			height: number,
			kind: Plain,
			mines: number,
			extras: readonly (Plain | string)[],
		) =>
			extras.reduce<Text>(
				(heading, e) => md`${heading} · ${e}`,
				md`### 💣 Minesweeper\n-# ${width}×${height} · ${kind} · ${mines} ${mines === 1 ? "mine" : "mines"}`,
			),
		tooBig: (side: number): Plain =>
			plain`That board doesn't fit in one message. Try ${side}x${side} or smaller.`,
	},
	remindme: {
		description:
			"Get a DM from inter·punct with your message after the time you choose.",
		extendedDescription: `It works only in a server. Press Cancel reminder on the confirmation to cancel it (then Undo, to bring it back), or see and cancel your reminders with {Command|reminders}. The slash form works even when fun is turned off, and the text form doesn't.
- Slash form: the confirmation is shown only to you.
- Text form: the reminder links back to your message, and the message is optional.
- On any message: right-click it (on a phone, hold it), then Apps → **Remind me about this**. A form asks when (in 10 minutes, an hour, tomorrow, a week, or a time you type) and a note. The reminder links to that message.

The reminder is a DM with your message, when and where you set it, and a link back. For a day after it comes, its buttons snooze it for 10 minutes, an hour or a day. Reminders a minute or more ahead survive restarts. A reminder that comes due while {Interpunct} is offline is sent late, with a note saying so.

### Common problems
- "This needs a length of time", or "… isn't a time from now" → Give the time as a number and a unit, like 1h 10m. In the slash form, the time's suggestions say how long from now each one is.
- No DM arrived → Allow DMs from server members in a server you share with {Interpunct}.`,
		examples: ["remindme 1d stretch"],
		when: "How long from now, like 10m, 2h or 1d 12h",
		message: "What to remind you about",
		/** the usage line's placeholder for the time */
		whenLabel: "time",
		/** the confirmation: when the DM comes (in seconds) */
		set: (s: number) => md`⏰ You'll get a DM <t:${s}:R>, on <t:${s}:f>.`,
		cancel: "Cancel reminder",
		cancelWhat: "cancel this reminder",
		undo: "Undo",
		cantUndo: (remindme: Text) =>
			md`This reminder's time has passed, so it can't come back. To set a new one, use ${remindme}.`,
		// prettier-ignore
		sentAlready: md`-# This reminder was sent already.`,
		// prettier-ignore
		canceled: md`Reminder canceled. It won't be sent.`,
		/** the DM's note when it's sent late: when it was due (in seconds) */
		late: (s: number) =>
			md`\n-# Sent late. This reminder was due <t:${s}:R>, while inter·punct was offline.`,
		/** the DM's card: what to be reminded of, then when and where it was set */
		card: (body: Text, foot: Text) => md`## ⏰ Reminder\n${body}${foot}`,
		// prettier-ignore
		noMessage: md`-# (no message)`,
		/** when it was set (in seconds) and where, if known */
		setIt: (
			s: number | undefined,
			channel: Text | undefined,
			late: Text | string,
		) =>
			md`\n-# You set it${s === undefined ? "" : md` <t:${s}:R>`}${channel ? md` in ${channel}` : ""}.${late}`,
		/** Remind me about this (right-click a message, Apps): its form */
		formTitle: "Remind me about this",
		whenLabelForm: "When",
		/** the form's choices of when */
		presets: {
			"10m": "In 10 minutes",
			"1h": "In 1 hour",
			"1d": "Tomorrow, at this time",
			"1w": "In 1 week",
		},
		typedLabel: "Or a time from now",
		whenPlaceholder: "1h 30m",
		// prettier-ignore
		noWhen: md`Pick when, or type a time from now like \`10m\`, \`2h\` or \`1d 12h\`.`,
		/** a suggestion for /remindme's time: what's typed, then how long from now */
		readBack: (typed: string, inWords: Plain): Plain =>
			plain`${typed} → in ${inWords}`,
		noteLabel: "Note",
		noteAbout: "What to remind you about. Empty: the message's first line.",
		cantReadWhen: (typed: Text) =>
			md`${typed} isn't a time from now. Give a number and a unit, like \`10m\`, \`2h\` or \`1d 12h\`.`,
		goToMessage: "Go to the message",
		goToChannel: "Go to the channel",
		snoozeWhat: "snooze this reminder",
		/** the DM's snooze buttons */
		snooze10m: "Snooze 10 min",
		snooze1h: "Snooze 1 hour",
		snooze1d: "Snooze 1 day",
		/** under a snoozed reminder's card: when it comes again (in seconds) */
		snoozed: (s: number) =>
			md`-# Snoozed. It comes again <t:${s}:R>, on <t:${s}:f>.`,
		/** a snooze pressed after a day, or a second time */
		// prettier-ignore
		cantSnooze: md`This reminder can't be snoozed anymore. Its buttons work once, for a day after it comes. To be reminded again, set a new one.`,
	},
	reminders: {
		description: "See your reminders in this server, and cancel them.",
		extendedDescription:
			"It lists the reminders you set with {Command|remindme} in this server that haven't come yet, soonest first, five to a page, each with a Cancel button. The slash form is shown only to you.",
		examples: ["reminders"],
		/** the list's heading, with how many are waiting */
		heading: (n: number) => md`## ⏰ Your reminders here · ${n}`,
		none: (remindme: Text) =>
			md`You have no reminders waiting in this server. To set one, use ${remindme}.`,
		/** one reminder: when it comes (in seconds), then what it says */
		entry: (s: number, body: Text) =>
			md`<t:${s}:R>, on <t:${s}:f>\n${body}`,
		cancel: "Cancel",
		cancelWhat: "cancel these reminders",
		pageWhat: "page through these reminders",
	},
	/** the Fun and tutorial pages (docs text) */
	pages: {
		fun: {
			title: "Fun",
			summary: "Reminders, minesweeper and other small commands",
			short: `## Fun

{Interpunct} has small commands for your members: some useful, like reminders, and some just for fun. For games, see {LinkDocs|/help/games}.

### Turning fun off
Fun commands and games are on by default. To turn them off for the whole server:
1. Open {Command|settings}, then General, and press Turn off beside Fun commands and games. You need Manage Server.
2. Members who use a fun command or a game now get "Fun commands and games are turned off on this server. …"
3. Press Turn on there to turn them back on.

### Useful
{CmdSummary|remindme}
{CmdSummary|reminders}
{CmdSummary|members}
{CmdSummary|userinfo}
{CmdSummary|time}
{CmdSummary|calculator}
{CmdSummary|stats}

### Messages
{CmdSummary|send}
Right-click (or tap and hold) a message, then Apps: **Edit message** edits one of {Interpunct}'s messages, **View source** shows a message's source, **Delete from here down** deletes it and every message after it, and **Remind me about this** sets a reminder that links to it. Right-click (or tap and hold) a member, then Apps → **User info**, to see when they joined Discord and this server.

### Just for fun
{CmdSummary|ping}
{CmdSummary|needle}
{CmdSummary|bubblewrap}
{CmdSummary|minesweeper}
{CmdSummary|inspirobot}
{CmdSummary|award}
{CmdSummary|color}
{CmdSummary|tiny}
{CmdSummary|small}

### Common problems
- "Fun commands and games are turned off on this server." → Ask an admin to turn fun on in {Command|settings} → General.
- A reminder never arrived: {Interpunct} sends reminders by DM, so you need DMs from server members allowed in a server you share with {Interpunct}.`,
		},
		tutorials: {
			title: "Tutorials",
			summary: "Tutorials",
			short: `## Tutorials
{LinkSummary|/help/tutorial/cube}`,
		},
		cube: {
			title: "cube",
			summary: "making a cube in blender",
			short: `## Making a cube in blender
Making cubes in blender is easy and fun!

{Screenshot|https://i.imgur.com/HXoUOPN.png|A rendered white cube on a grey floor}

Start by downloading and installing blender (any version above 2.8). Open blender and create a new project. Next, switch to the cycles renderer.

{Screenshot|https://i.imgur.com/ukrXL1F.png|Blender's Render Engine menu, with Cycles picked}

Now it's time to modify your cube. Select your cube and navigate to the materials tab.

{Screenshot|https://i.imgur.com/0qMb8cO.png|The cube's material settings in the Material tab}

Try changing around some of the settings. You will notice that nothing changes. This is because your cube is being rendered in solid mode. To view the real material, switch to rendered mode.

{Screenshot|https://i.imgur.com/VLMgLkF.png|The viewport shading buttons, with Rendered mode on}

Now you can see the cube and material changes, but everything will be noisy. If you get tired of the noise, you can switch back to solid mode.

It's time to make a floor. Click the add button and select mesh > cube to add another cube or plane.

{Screenshot|https://i.imgur.com/bmkiRGL.png|The Add menu, at Mesh, then Cube}

Move and resize this cube into a floor using the tools on the side.

{Screenshot|https://i.imgur.com/5ouoDNF.png|A selected cube, with the move and scale tools on the side}

Congratulations, you have completed the tutorial. All that is left now is to render your cube by pressing F12. To preview how it will look before rendering, press Numpad0.

{Screenshot|https://i.imgur.com/KnYCPJW.png|A rendered green cube on a purple floor}

Looking a bit noisy? Enable denoise in the Layer Properties tab. Taking too long? Decrease the resolution in the Output Properties tab.`,
		},
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		fun: typeof en;
	}
}
