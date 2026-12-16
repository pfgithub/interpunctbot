// Debug samples behind the fun setting: `ip!spooky` (a Boo! button that opens a sample
// select menu), `ip!inertmenu` (a menu of inert category buttons, the framework's inertButton), and
// TESTSAFEMODE buttons (an update that carries an invalid emoji, to try the interaction
// answerer's retry without it).

import {
	funOn,
	button,
	command,
	noAnswer,
	reply,
	route,
	select,
	update,
	type Command,
	type Plain,
	type Row,
	type Route,
	hiddenDocs,
	inertButton,
} from "../../framework";

/** `spooky`: posts a Boo! button (selectMenuSampleButton) */
export const selectMenuSample: Command = command({
	name: "spooky",
	docs: hiddenDocs(
		"/help/test/spooky",
		(t) => t.debug.samples.spookyDescription,
	),
	args: {},
	requires: funOn,
	slash: false,
	async run(ctx) {
		await ctx.discord.send(ctx.channelId, {
			text: ctx.t.debug.samples.spooky,
			embeds: [],
			rows: [
				[
					button({
						label: ctx.t.debug.samples.boo,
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
	handle: (ctx) =>
		reply(
			{
				text: ctx.t.debug.samples.ghost,
				rows: [
					[
						select({
							customId: selectMenuSamplePick.id(),
							options: [
								{ label: ctx.t.debug.samples.hi, value: "one" },
								{
									label: ctx.t.debug.samples.bye,
									description:
										ctx.t.debug.samples.byeDescription,
									value: "two",
								},
								{
									label: ctx.t.debug.samples.hmm,
									description:
										ctx.t.debug.samples.hmmDescription,
									value: "three",
								},
							],
							placeholder: ctx.t.debug.samples.placeholder,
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
	handle: (ctx, { values }) =>
		reply(ctx.t.debug.samples.youChose(values), {
			visibility: "private",
		}),
});

/** Two buttons whose update has a bad emoji (error) or none (success): the answerer retries without it */
export const badEmojiRetrySample: Route<{ which: string | undefined }> = route({
	prefix: "TESTSAFEMODE",
	parse: ([which]) => ({ which }),
	handle: (ctx, { which }) =>
		update({
			text: ctx.t.debug.samples.fancy(ctx.now()),
			rows: [
				[
					button({
						label: ctx.t.debug.samples.error,
						style: "danger",
						customId: badEmojiRetrySample.id("error"),
						// not a real emoji: Discord refuses the update
						...(which === "error"
							? { emoji: "<:dnjklancjkd:cdjnklanl>" }
							: {}),
					}),
					button({
						label: ctx.t.debug.samples.succeed,
						style: "success",
						customId: badEmojiRetrySample.id("success"),
					}),
				],
			],
		}),
});

const category = (label: Plain) =>
	button({ label, style: "secondary", customId: inertButton.id() });

/** `inertmenu`: a menu of inert category buttons */
export const inertMenuSample: Command = command({
	name: "inertmenu",
	docs: hiddenDocs(
		"/help/test/inertmenu",
		(t) => t.debug.samples.inertMenuDescription,
	),
	args: {},
	requires: funOn,
	slash: false,
	async run(ctx) {
		const rows: Row<never>[] = [
			...ctx.t.debug.samples.categories.map((labels) =>
				labels.map(category),
			),
			[
				button({
					label: ctx.t.debug.samples.fullHelp,
					url: "https://interpunct.info/help",
					disabled: false,
				}),
			],
		];
		await ctx.discord.send(ctx.channelId, {
			text: ctx.t.debug.samples.inertMenu,
			embeds: [],
			rows,
		});
		return noAnswer;
	},
});
