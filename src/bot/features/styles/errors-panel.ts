// The errors topic: a message whose buttons answer with each error as a press gets it,
// and the text commands that show each error as a text command's reply.

import {
	button,
	code,
	element,
	noAnswer,
	type Ctx,
	type GuildCtx,
	type InServer,
	type Text,
	typedCommand,
} from "../../framework";
import { samplesRequire, sampleLabel, type Topic } from "./topic";
import { errorButton } from "./route";

type State = { prefix: string };

const typed = (prefix: string, words: string) =>
	code(typedCommand(prefix, words));

function intro(ctx: Ctx, prefix: string): Text {
	const t = ctx.guildT;
	return t.styles.errorsPanel.intro(
		sampleLabel(t, "errors", 1, t.styles.errorsPanel.label),
		{
			failure: typed(prefix, "styles errors failure"),
			permission: typed(prefix, "styles errors permission"),
			internal: typed(prefix, "styles errors internal"),
			oops: typed(prefix, "styles errors oops"),
		},
	);
}

export const errorsPanel = element<State, never, InServer>({
	kind: "STYLESERRORS",
	requires: samplesRequire,
	encode: () => [],
	decode: () => undefined,
	render: (state, ctx) => {
		const t = ctx.guildT.styles.errorsPanel;
		return {
			text: intro(ctx, state.prefix),
			rows: [
				[
					button({
						label: t.error,
						customId: errorButton("failure"),
					}),
					button({
						label: t.permission,
						customId: errorButton("permission"),
					}),
				],
				[
					button({
						label: t.internal,
						customId: errorButton("internal"),
					}),
				],
			],
		};
	},
	update: () => ({}),
});

export const errorsTopic: Topic = {
	summary: (t) => t.styles.errorsPanel.summary,
	// the panel has its own label
	samples: (t) => [
		{
			what: t.styles.errorsPanel.label,
			async post(ctx: GuildCtx) {
				const prefix = await ctx.guild.settings.loadPrefix(); // the command requires a server
				await errorsPanel.post(ctx, { prefix });
				return noAnswer;
			},
		},
	],
};
