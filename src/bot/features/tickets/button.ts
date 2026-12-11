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
		path: "/help/ticket/createticketbtn",
		usage: "createticketbtn {Required|button text}",
		description: "Post a button that members click to open a ticket.",
		extendedDescription:
			"The button works like reacting to the invitation message, and answers the member privately with a link to their ticket. It needs the ticket category ({Command|ticket category}). Post it in the channel where members should see it.",
		examples: [
			{
				in: "createticketbtn Open a ticket",
				out: "A message with an Open a ticket button. Clicking it answers privately: Your ticket: {Channel|ticket-…}",
			},
		],
	},
	args: {
		label: arg.words({
			description: "The button's text, like Open a ticket",
		}),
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
