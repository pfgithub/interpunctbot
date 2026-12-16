// The joke commands: botdev and notdev, load, play (a fake music player: nowPlaying), accept all,
// vdb (a pretend debugger), cube and snek.

import {
	arg,
	callOf,
	command,
	nameCommand,
	emoji,
	escapeNoPings,
	fail,
	loadCommandPrefix,
	noAnswer,
	raw,
	reply,
	type Command,
	funOn,
} from "../../framework";
import { sleep } from "../../../lib/sleep";

/** A joke: a fake "command not found" that points to the other one. */
function notFound(name: string, otherCommand: () => Command) {
	return command({
		name,
		slash: false,
		docs: {
			path: "/help/fun/" + name,
			description: "Ask for a list of commands (it's a joke).",
			examples: [name],
		},
		args: {},
		requires: funOn,
		run: async (ctx) =>
			fail(
				raw(
					`Command \`${name}\` not found, type ${(await callOf(ctx, otherCommand())).markdown} for a list of commands.`,
				),
			),
	});
}

export const botdev: Command = notFound("botdev", () => notdev);
export const notdev: Command = notFound("notdev", () => botdev);

export const load = command({
	name: "load",
	slash: false,
	docs: {
		args: { text: { label: "message", optional: true } },
		path: "/help/fun/load",
		description:
			"Show a fake loading message for about 30 seconds, then your message.",
		extendedDescription:
			"{Interpunct} deletes your command message if it can, then edits its reply a few times before showing your text.",
		examples: ["load done!"],
	},
	args: {
		text: arg.words({ description: "What to show when loading finishes" }),
	},
	requires: funOn,
	async run(ctx, { text }) {
		const start = `<@${ctx.user.id}>, ${emoji("loading")}`;
		const { id } = await ctx.discord.send(ctx.channelId, {
			text: raw(start),
		});
		if (ctx.textMessage)
			// without Manage Messages the command just stays
			void ctx.discord
				.deleteMessages(ctx.channelId, [ctx.textMessage.id])
				.catch(() => {});
		for (const [wait, step] of [
			[3000, " Just one moment..."],
			[6000, " This is taking a bit longer than expected..."],
			[9000, " Please wait, fetching results..."],
		] as const) {
			await sleep(wait);
			await ctx.discord.edit(ctx.channelId, id, {
				text: raw(start + step),
			});
		}
		await sleep(12000);
		await ctx.discord.edit(ctx.channelId, id, {
			text: raw(`<@${ctx.user.id}>, ${emoji("success")} ${text.trim()}`),
		});
		return noAnswer;
	},
});

export const nowPlaying = command({
	name: "play",
	slash: false,
	docs: {
		path: "/help/fun/play",
		description: "Show a fake music player for the song you name.",
		extendedDescription:
			"It doesn't play anything. Without a song, or with a game's name, it says how to start a game instead: {LinkDocs|/help/games}.",
		examples: ["play never gonna give you up"],
	},
	args: { song: arg.words({ description: "The song to pretend to play" }) },
	requires: funOn,
	async run(ctx, { song }) {
		// `ip!play` alone, or with the name of a game the games page lists, wants a game: that's /play
		const word = song.split(" ")[0]?.toLowerCase() ?? "";
		const games = ctx.docs.body("/help/games") ?? "";
		const game =
			/^\w+$/.test(word) &&
			(games.includes(`{Command|${word}}`) ||
				games.includes(`{CmdSummary|${word}}`));
		if (!song || game)
			return reply(
				raw(
					`To play a game, use ${(await nameCommand(ctx, { slash: "play" })).markdown}. To pretend to play a song, give its name: ${(await nameCommand(ctx, { text: "play", values: ["never gonna give you up"] })).markdown}`,
				),
			);
		await ctx.discord.send(ctx.channelId, {
			text: raw(`Now playing: ${escapeNoPings(song)}
󠀀󠀀󠀀0:01━━━━━━●─────── 0:02
󠀀󠀀󠀀⇆ㅤㅤㅤ◁ㅤㅤ❚❚ㅤㅤ▷ㅤㅤㅤ↻`),
		});
		return noAnswer;
	},
});

export const acceptAll = command({
	name: "accept all",
	slash: false,
	docs: {
		path: "/help/fun/accept-all",
		description: "Accept all cookies, in a manner of speaking.",
		examples: ["accept all"],
	},
	args: {},
	requires: funOn,
	run: () => reply(raw("You made the right choice!"), { tone: "success" }),
});

/** What the pretend debugger answers. */
function vdbAnswer(typed: string): string {
	if (typed === "help")
		return "Uh oh! VDB debugging mode is not enabled. Help is not enabled.";
	if (typed === "apropos word")
		return `if -- Execute nested commands once IF the conditional expression is non zero.
while -- Execute nested commands WHILE the conditional expression is non zero.
x -- Examine memory: x/FMT ADDRESS.`;
	if (typed === "quit") return "";
	return `Undefined command: "${escapeNoPings(typed)}". Try "help".`;
}

export const vdb = command({
	name: "vdb",
	slash: false,
	docs: {
		args: { typed: { label: "command", optional: true } },
		path: "/help/fun/vdb",
		description: "Run a command in a pretend debugger.",
		examples: [],
	},
	args: {
		typed: arg.words({
			description: "What to type at the debugger prompt",
		}),
	},
	requires: funOn,
	async run(ctx, { typed }) {
		const session = typed
			? `${escapeNoPings(typed)}\n${vdbAnswer(typed)}\n(vdb) quit`
			: "|";
		await ctx.discord.send(ctx.channelId, {
			text: raw(`\`\`\`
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
(vdb) ${session}\n\`\`\``),
		});
		return noAnswer;
	},
});

export const cube = command({
	name: "cube",
	slash: false,
	docs: {
		path: "/help/fun/cube",
		description:
			"Post a picture of a cube, with a link to the cube tutorial.",
		examples: ["cube"],
	},
	args: {},
	requires: funOn,
	run: async (ctx) =>
		reply(
			raw(
				"https://i.imgur.com/HXoUOPN.png\n\n> For more info on making cubes, " +
					(await loadCommandPrefix(ctx)) +
					"tutorial cube",
			),
		),
});

export const snek = command({
	name: "snek",
	slash: false,
	docs: {
		path: "/help/fun/snek",
		description: "Post a snake.",
		examples: ["snek"],
	},
	args: {},
	requires: funOn,
	run: () => reply(raw(emoji("snakehead") + " " + emoji("donotridesnake"))),
});
