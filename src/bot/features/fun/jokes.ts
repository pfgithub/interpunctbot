// The joke commands: botdev and notdev, load, play (a fake music player: nowPlaying), accept all,
// vdb (a pretend debugger), cube and snek.

import {
	arg,
	button,
	callOf,
	docsUrl,
	gallery,
	layout,
	row,
	command,
	nameCommand,
	emoji,
	escapeNoPings,
	fail,
	fixedText,
	mention,
	noAnswer,
	reply,
	userMarkdown,
	type Catalog,
	type Command,
	type Text,
	funOn,
} from "../../framework";
import { sleep } from "../../../lib/sleep";
import { commandsNamed } from "../../framework";

/** The bot's own emoji, as markdown. */
const appEmoji = (name: string) => userMarkdown(emoji(name));

/** A member's text, escaped so it pings nobody. */
const noPings = (text: string) => userMarkdown(escapeNoPings(text));

/** A joke: a fake "command not found" that points to the other one. */
function notFound(name: string, otherCommand: () => Command) {
	return command({
		name,
		slash: false,
		docs: {
			path: "/help/fun/" + name,
			description: (t) => t.fun.jokes.notFoundDescription,
			// the command's own name
			examples: [fixedText(name)],
		},
		args: {},
		requires: funOn,
		run: async (ctx) =>
			fail(
				ctx.t.fun.jokes.notFound(
					name,
					await callOf(ctx, otherCommand()),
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
		args: {
			text: { label: (t) => t.fun.jokes.load.label, optional: true },
		},
		path: "/help/fun/load",
		description: (t) => t.fun.jokes.load.description,
		extendedDescription: (t) => t.fun.jokes.load.extendedDescription,
		examples: (t) => t.fun.jokes.load.examples,
	},
	args: {
		text: arg.words({}),
	},
	requires: funOn,
	async run(ctx, { text }) {
		const t = ctx.t.fun.jokes.load;
		const user = mention({ user: ctx.user.id, ping: false });
		const start = t.start(user, appEmoji("loading"));
		const { id } = await ctx.discord.send(ctx.channelId, {
			text: start,
		});
		if (ctx.textMessage)
			// without Manage Messages the command just stays
			void ctx.discord
				.deleteMessages(ctx.channelId, [ctx.textMessage.id])
				.catch(() => {});
		const waits = [3000, 6000, 9000];
		for (const [i, step] of t.steps.entries()) {
			await sleep(waits[i]!); // as many waits as steps
			await ctx.discord.edit(ctx.channelId, id, {
				text: step(start),
			});
		}
		await sleep(12000);
		await ctx.discord.edit(ctx.channelId, id, {
			// the member's own markdown
			text: t.done(user, appEmoji("success"), userMarkdown(text.trim())),
		});
		return noAnswer;
	},
});

export const nowPlaying = command({
	name: "play",
	slash: false,
	docs: {
		path: "/help/fun/play",
		description: (t) => t.fun.jokes.play.description,
		extendedDescription: (t) => t.fun.jokes.play.extendedDescription,
		examples: (t) => t.fun.jokes.play.examples,
	},
	args: {
		song: arg.words({}),
	},
	requires: funOn,
	async run(ctx, { song }) {
		// `ip!play` alone, or with the name of a game the games page lists, wants a game: that's /play
		const word = song.split(" ")[0]?.toLowerCase() ?? "";
		const games = ctx.docs.body("/help/games");
		const game = games !== undefined && commandsNamed(games).has(word);
		if (!song || game)
			return reply(
				ctx.t.fun.jokes.play.howTo(
					await nameCommand(ctx, { slash: "play" }),
					await nameCommand(ctx, {
						text: "play",
						values: [ctx.t.fun.jokes.play.exampleSong],
					}),
				),
			);
		await ctx.discord.send(ctx.channelId, {
			text: ctx.t.fun.jokes.play.nowPlaying(
				// the member's song, escaped so it pings nobody
				userMarkdown(escapeNoPings(song)),
			),
		});
		return noAnswer;
	},
});

export const acceptAll = command({
	name: "accept all",
	slash: false,
	docs: {
		path: "/help/fun/accept-all",
		description: (t) => t.fun.jokes.acceptAll.description,
		examples: (t) => t.fun.jokes.acceptAll.examples,
	},
	args: {},
	requires: funOn,
	run: (ctx) => reply(ctx.t.fun.jokes.acceptAll.answer, { tone: "success" }),
});

/** What the pretend debugger answers. */
function vdbAnswer(t: Catalog, typed: string): Text {
	const vdb = t.fun.jokes.vdb;
	if (typed === "help") return vdb.help;
	if (typed === "apropos word") return vdb.apropos;
	if (typed === "quit") return vdb.quit;
	return vdb.undefinedCommand(noPings(typed));
}

export const vdb = command({
	name: "vdb",
	slash: false,
	docs: {
		args: {
			typed: { label: (t) => t.fun.jokes.vdb.label, optional: true },
		},
		path: "/help/fun/vdb",
		description: (t) => t.fun.jokes.vdb.description,
		examples: [],
	},
	args: {
		typed: arg.words({}),
	},
	requires: funOn,
	async run(ctx, { typed }) {
		const session = typed
			? ctx.t.fun.jokes.vdb.session(
					noPings(typed),
					vdbAnswer(ctx.t, typed),
				)
			: ctx.t.fun.jokes.vdb.idle;
		await ctx.discord.send(ctx.channelId, {
			text: ctx.t.fun.jokes.vdb.screen(session),
		});
		return noAnswer;
	},
});

/** The cube, as the tutorial's first picture shows it. */
const CUBE_PICTURE = "https://i.imgur.com/HXoUOPN.png";

export const cube = command({
	name: "cube",
	slash: false,
	docs: {
		path: "/help/fun/cube",
		description: (t) => t.fun.jokes.cube.description,
		examples: (t) => t.fun.jokes.cube.examples,
	},
	args: {},
	requires: funOn,
	run: (ctx) =>
		reply(
			layout([
				gallery([
					{
						url: CUBE_PICTURE,
						description: ctx.t.fun.jokes.cube.picture,
					},
				]),
				row(
					button({
						label: ctx.t.fun.jokes.cube.tutorial,
						url: docsUrl("/help/tutorial/cube"),
					}),
				),
			]),
		),
});

export const snek = command({
	name: "snek",
	slash: false,
	docs: {
		path: "/help/fun/snek",
		description: (t) => t.fun.jokes.snek.description,
		examples: (t) => t.fun.jokes.snek.examples,
	},
	args: {},
	requires: funOn,
	run: (ctx) =>
		reply(
			ctx.t.fun.jokes.snek.snake(
				appEmoji("snakehead"),
				appEmoji("donotridesnake"),
			),
		),
});
