// Debug samples behind the fun setting: `ip!spooky` (a Boo! button that opens a sample
// select menu), `ip!inertmenu` (a menu of inert category buttons, panels' inertButton), and
// TESTSAFEMODE buttons (an update that carries an invalid emoji, to try the interaction
// answerer's retry without it).

import {
	button,
	command,
	noAnswer,
	raw,
	reply,
	route,
	select,
	update,
	type Command,
	type Row,
	type Route,
} from "../../framework";
import { inertButton } from "../panels/buttons";
import { hiddenDocs } from "../../framework/hidden-docs";

/** `spooky`: posts a Boo! button (selectMenuSampleButton) */
export const selectMenuSample: Command = command({
	name: "spooky",
	docs: hiddenDocs("/help/test/spooky", "spooky"),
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
						customId: selectMenuSampleButton.id(),
					}),
				],
			],
		});
		return noAnswer;
	},
});

/** Boo!: answers with a sample select menu only the presser sees */
export const selectMenuSampleButton = route({
	prefix: "boo_btn",
	parse: () => ({}),
	handle: () =>
		reply(
			{
				text: raw("👻"),
				rows: [
					[
						select({
							customId: selectMenuSamplePick.id(),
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

/** The sample select's choices: says them back to the chooser */
export const selectMenuSamplePick = route({
	prefix: "boo_pick",
	// the select's values come after the prefix
	parse: (values) => ({ values }),
	handle: (_ctx, { values }) =>
		reply(raw(`You chose: ${values.join(", ")}`), {
			visibility: "private",
		}),
});

/** Two buttons whose update has a bad emoji (error) or none (success): the answerer retries without it */
export const badEmojiRetrySample: Route<{ which: string | undefined }> = route({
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
						customId: badEmojiRetrySample.id("error"),
						// not a real emoji: Discord refuses the update
						...(which === "error"
							? { emoji: "<:dnjklancjkd:cdjnklanl>" }
							: {}),
					}),
					button({
						label: "✓ succeed :)",
						style: "success",
						customId: badEmojiRetrySample.id("success"),
					}),
				],
			],
		}),
});

const category = (label: string) =>
	button({ label, style: "secondary", customId: inertButton.id() });

/** `inertmenu`: a menu of inert category buttons */
export const inertMenuSample: Command = command({
	name: "inertmenu",
	docs: hiddenDocs("/help/test/inertmenu", "inertmenu"),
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
			text: raw("inertmenu"),
			embeds: [],
			rows,
		});
		return noAnswer;
	},
});
