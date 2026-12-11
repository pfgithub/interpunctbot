// /ticket setup: the setup guide, as help shows it.

import { command, raw, reply } from "../../framework";
import { dg } from "./dg";

const PAGE = "/help/ticket/setup";

export const setupCommand = command({
	name: "ticket setup",
	text: false,
	errorStyle: "cross",
	docs: {
		page: false,
		description: "Show the step-by-step guide to setting up tickets.",
	},
	args: {},
	async run(ctx) {
		const body = await dg(ctx, ctx.docs.body(PAGE) ?? "");
		return reply(
			raw(
				(
					body +
					"\n\n**Full Help**: <https://interpunct.info" +
					PAGE +
					">"
				).replace(/\n\n+/g, "\n\n"),
			),
		);
	},
});
