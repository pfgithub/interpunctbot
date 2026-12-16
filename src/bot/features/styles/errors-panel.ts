// The errors topic: a message whose buttons answer with each error as a press gets it,
// and the text commands that show each error as a text command's reply.

import {
	button,
	code,
	element,
	markup,
	noAnswer,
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

function intro(prefix: string): Text {
	return markup`${sampleLabel("errors", 1, "errors and status messages: press a button, or send a command below")}
**Errors as the bot sends them today**
The buttons answer as a press does, privately. To see each error as a text command's reply, send:
- ${typed(prefix, "styles errors failure")}: an error a command reports
- ${typed(prefix, "styles errors permission")}: a permission error
- ${typed(prefix, "styles errors internal")}: an internal error with its code (a sample: nothing is reported)
- ${typed(prefix, "styles errors oops")}: a usage error, because oops isn't one of these`;
}

export const errorsPanel = element<State, never, InServer>({
	kind: "STYLESERRORS",
	requires: samplesRequire,
	encode: () => [],
	decode: () => undefined,
	render: (state) => ({
		text: intro(state.prefix),
		rows: [
			[
				button({ label: "Error", customId: errorButton("failure") }),
				button({
					label: "Permission error",
					customId: errorButton("permission"),
				}),
			],
			[
				button({
					label: "Internal error",
					customId: errorButton("internal"),
				}),
			],
		],
	}),
	update: () => ({}),
});

export const errorsTopic: Topic = {
	summary:
		"a failure, a permission error and an internal error, as text command replies and as answers to a press",
	async post(ctx: GuildCtx) {
		const prefix = await ctx.guild.settings.loadPrefix(); // the command requires a server
		await errorsPanel.post(ctx, { prefix });
		return noAnswer;
	},
};
