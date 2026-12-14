// /preferences: a member's own choices on a server, only theirs. Today that's the questions
// they told the bot not to ask again (plans/ux-style.md D6): each question with whether the
// bot asks it, and a button to change that. A confirmation's "don't ask again" button skips
// it for 30 days; "Ask me again" here takes that back, "Stop asking" does it from here.

import {
	button,
	command,
	container,
	escapeNoPings,
	layout,
	onlyFor,
	raw,
	reply,
	route,
	section,
	textBlock,
	update,
	type GuildCtx,
	type Layout,
	type Response,
} from "../../framework";
import {
	ORDER,
	QUESTIONS,
	askAgain,
	isQuestion,
	skip,
	skipped,
	type Question,
} from "./storage";

/** A date as Discord shows it in the reader's time zone: "January 13, 2027". */
const date = (ms: number) => `<t:${Math.floor(ms / 1000)}:D>`;

function render(
	guildName: string,
	userId: string,
	skips: Map<Question, number>,
): Layout<never> {
	return layout([
		textBlock(
			raw(
				`## Your choices\n-# On ${escapeNoPings(guildName)}. They're yours alone: nobody else sees or changes them.`,
			),
		),
		container(
			{},
			ORDER.map((q) => {
				const until = skips.get(q);
				const about = QUESTIONS[q];
				return section(
					raw(
						`**${about.name}**\n-# ${until === undefined ? about.asks : `${about.skips}, until ${date(until)}.`}`,
					),
					button({
						label:
							until === undefined
								? "Stop asking"
								: "Ask me again",
						style: "secondary",
						customId: preferenceButton.id(
							until === undefined ? "skip" : "ask",
							q,
							userId,
						),
					}),
				);
			}),
		),
	]);
}

async function page(ctx: GuildCtx, userId: string): Promise<Layout<never>> {
	return render(
		ctx.guilds.guildName(ctx.guild.id) ?? "this server",
		userId,
		await skipped(ctx.guild.id, userId, ctx.now()),
	);
}

export const preferenceButton = route({
	prefix: "PREFS",
	requires: { guild: true },
	parse: ([what, q, user]) =>
		(what === "skip" || what === "ask") && isQuestion(q) && user
			? { what, q, user }
			: undefined,
	async handle(ctx, { what, q, user }): Promise<Response> {
		if (ctx.user.id !== user)
			return reply(
				onlyFor(
					user,
					"change these",
					raw("Use `/preferences` to see yours."),
				),
				{ visibility: "private" },
			);
		if (what === "skip") await skip(ctx.guild.id, user, q, ctx.now());
		else await askAgain(ctx.guild.id, user, q);
		return update(await page(ctx, user));
	},
});

export const preferencesCommand = command({
	name: "preferences",
	docs: {
		path: "/help/preferences",
		usage: "preferences",
		description:
			"Your own choices on this server, like the questions you told inter·punct not to ask again. Only you see them.",
		examples: [],
		noExamples: "The answer has buttons to change each choice.",
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		return reply(await page(ctx, ctx.user.id), { visibility: "private" });
	},
});
