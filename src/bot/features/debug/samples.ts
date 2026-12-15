// Debug and placeholder components: spooky (a Boo! button that opens a sample select menu),
// help2 (a menu of inert category buttons), NONE (inert buttons: help2's and the panels'
// buttons with no action), and TESTSAFEMODE (a button whose update carries an invalid
// emoji, to try the interaction answerer's retry without it).

import {
	button,
	command,
	none,
	raw,
	reply,
	route,
	select,
	update,
	type Command,
	type Row,
} from "../../framework";

const OLD_DOCS = (path: string, name: string) => ({
	path,
	usage: name,
	description: name,
	examples: [],
	hidden: true as const,
});

export const spooky: Command = command({
	name: "spooky",
	docs: OLD_DOCS("/help/test/spooky", "spooky"),
	args: {},
	requires: { fun: true },
	slash: false,
	async run(ctx) {
		await ctx.discord.send(ctx.channelId, {
			text: raw("spooky"),
			embeds: [],
			rows: [
				[
					button({
						label: "Boo!",
						style: "primary",
						customId: "boo_btn",
					}),
				],
			],
		});
		return none;
	},
});

export const booButton = route({
	prefix: "boo_btn",
	parse: () => ({}),
	handle: () =>
		reply(
			{
				text: raw("👻"),
				rows: [
					[
						select({
							customId: "dropdown",
							options: [
								{ label: "Hi!", value: "one" },
								{
									label: "Bye",
									description: "desc",
									value: "two",
								},
								{
									label: "Hmm",
									description: "woah",
									value: "three",
								},
							],
							placeholder: "default",
							min: 1,
							max: 3,
						}),
					],
				],
			},
			{ visibility: "private" },
		),
});

/** inert: the press is acknowledged and nothing changes */
export const noneButton = route({
	prefix: "NONE",
	parse: () => ({}),
	handle: () => none,
});

export const testSafeMode = route({
	prefix: "TESTSAFEMODE",
	parse: ([which]) => ({ which }),
	handle: (ctx, { which }) =>
		update({
			text: raw("fancy! a message! neat! " + ctx.now()),
			rows: [
				[
					button({
						label: "× error :/",
						style: "danger",
						customId: "TESTSAFEMODE|error",
						// not a real emoji: Discord refuses the update
						...(which === "error"
							? { emoji: "<:dnjklancjkd:cdjnklanl>" }
							: {}),
					}),
					button({
						label: "✓ succeed :)",
						style: "success",
						customId: "TESTSAFEMODE|success",
					}),
				],
			],
		}),
});

const category = (label: string) =>
	button({ label, style: "secondary", customId: "NONE" });

export const help2: Command = command({
	name: "help2",
	docs: OLD_DOCS("/help/test/help2", "help2"),
	args: {},
	requires: { fun: true },
	slash: false,
	async run(ctx) {
		const rows: Row<never>[] = [
			["Configuration", "Games", "Tickets", "Emoji", "Messages"].map(
				category,
			),
			["Channels", "Administration", "Custom Commands", "Log", "Fun"].map(
				category,
			),
			["speedrun.com", "Quickrank", "Autodelete"].map(category),
			[
				button({
					label: "Full Help",
					url: "https://interpunct.info/help",
					disabled: false,
				}),
			],
		];
		await ctx.discord.send(ctx.channelId, {
			text: raw("help2"),
			embeds: [],
			rows,
		});
		return none;
	},
});
