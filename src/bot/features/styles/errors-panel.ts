// The errors topic: a message whose buttons answer with each error as a press gets it,
// and the text commands that show each error as a text command's reply.

import {
	button,
	element,
	md,
	none,
	type GuildCtx,
	type Text,
	type InServer,
} from "../../../framework";
import { code, beforeCommand } from "../../../framework/naming";
import { funOn, label, type Topic } from "./common";
import { sampleRoute } from "./route";

type State = { prefix: string };

const typed = (prefix: string, words: string) =>
	code(beforeCommand(prefix) + words);

function intro(prefix: string): Text {
	return md`${label("errors", 1, "errors and status messages: press a button, or send a command below")}
**Errors as the bot sends them today**
The buttons answer as a press does, privately. To see each error as a text command's reply, send:
- ${typed(prefix, "styles errors failure")}: an error a command reports
- ${typed(prefix, "styles errors permission")}: a permission error
- ${typed(prefix, "styles errors internal")}: an internal error with its code (a sample: nothing is reported)
- ${typed(prefix, "styles errors oops")}: a usage error, because oops isn't one of these`;
}

const error = (name: string) => sampleRoute.id("e", name);

export const errorsPanel = element<State, never, InServer>({
	kind: "STYLESERRORS",
	requires: funOn,
	encode: () => [],
	decode: () => undefined,
	render: (state) => ({
		text: intro(state.prefix),
		rows: [
			[
				button({ label: "Error", customId: error("failure") }),
				button({
					label: "Permission error",
					customId: error("permission"),
				}),
			],
			[button({ label: "Internal error", customId: error("internal") })],
		],
	}),
	update: () => ({}),
});

export const errorsTopic: Topic = {
	summary:
		"a failure, a permission error and an internal error, as text command replies and as answers to a press",
	async post(ctx: GuildCtx) {
		const prefix = await ctx.guild.settings.getPrefix(); // the command requires a server
		await errorsPanel.post(ctx, { prefix });
		return none;
	},
};
