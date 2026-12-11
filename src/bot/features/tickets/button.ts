// `createticketbtn`: posts a button that opens a ticket (create.ts).

import {
	arg,
	button,
	command,
	fail,
	message,
	none,
	raw,
} from "../../framework";
import { createTicketButton } from "./create";

export const createTicketButtonCommand = command({
	name: "createticketbtn",
	slash: false,
	docs: {
		path: "/help/test/createticketbtn",
		usage: "createticketbtn",
		description: "createticketbtn `Ticket message`",
		examples: [],
	},
	args: {
		label: arg.words({ description: "The button's text" }),
	},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx, { label }) {
		const text = label.replace(/^`(.*)`$/s, "$1").trim();
		if (!text) return fail(raw("The button needs a label."));
		// the button is the answer: no reply around it
		await ctx.discord.send(
			ctx.channelId,
			message(raw("​"), [
				[
					button({
						label: text,
						style: "primary",
						customId: createTicketButton.id(),
					}),
				],
			]),
		);
		return none;
	},
});
