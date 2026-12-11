// The errors topic: a message whose buttons answer with each error as a press gets it,
// and the text commands that show each error as a text command's reply. An element so
// that one button can answer in the "× Error:" style, which some commands and games use.

import {
	button,
	element,
	fail,
	md,
	none,
	type Ctx,
	type Text,
} from "../../../framework";
import { code, beforeCommand } from "../../uxsamples/style";
import { funOn, label, type Topic } from "./common";
import { failureText } from "./errors";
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

export const errorsPanel = element<State, "cross">({
	kind: "STYLESERRORS",
	requires: funOn,
	// the style of the "× Error:" button's answer
	errorStyle: "cross",
	encode: () => ["x"],
	decode: ([tag]) => (tag === "x" ? "cross" : undefined),
	render: (state) => ({
		text: intro(state.prefix),
		rows: [
			[
				button({ label: "Error", customId: error("failure") }),
				button({ label: "× Error", on: "cross" }),
				button({
					label: "Permission error",
					customId: error("permission"),
				}),
			],
			[button({ label: "Internal error", customId: error("internal") })],
		],
	}),
	update: () => ({ response: fail(failureText()) }),
});

export const errorsTopic: Topic = {
	summary:
		"a failure, a permission error and an internal error, as text command replies and as answers to a press, in both error styles",
	async post(ctx: Ctx) {
		const prefix = await ctx.guild!.settings.getPrefix(); // the command requires a server
		await errorsPanel.post(ctx, { prefix });
		return none;
	},
};
