// `ticket disable`: removes every ticket setting, after a confirmation with buttons.

import { button, command, raw, type Msg } from "../../framework";
import { element } from "../../framework";
import { guildOf } from "./dg";
import { setTicketConfig } from "./storage";

type State = {
	/** who asked */
	by: string;
	answer?: "disabled" | "canceled";
};
type Answer = "disable" | "cancel";

const confirmation = element<State, Answer>({
	kind: "TICKET_DISABLE",
	encode: (msg) => [msg],
	decode: ([msg]) =>
		msg === "disable" || msg === "cancel" ? msg : undefined,
	render(state): Msg<Answer> {
		if (state.answer === "disabled")
			return {
				text: raw(
					"<:success:508840840416854026> Success! Tickets have been disabled.",
				),
				rows: [],
			};
		if (state.answer === "canceled")
			return { text: raw("Canceled. Tickets are still on."), rows: [] };
		return {
			text: raw("Are you sure you want to disable tickets?"),
			rows: [
				[
					button({
						label: "Disable Tickets",
						style: "danger",
						on: "disable",
					}),
					button({ label: "Cancel", style: "primary", on: "cancel" }),
				],
			],
		};
	},
	async update(state, msg, ctx) {
		if (state.answer) return {};
		if (msg === "cancel")
			return { state: { ...state, answer: "canceled" } };
		await setTicketConfig(guildOf(ctx).id, undefined);
		return { state: { ...state, answer: "disabled" } };
	},
});

export const disableElements = [confirmation];

export const disableCommand = command({
	name: "ticket disable",
	docs: {
		usage: "ticket disable",
		description: "Disable tickets.",
		examples: [],
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	run: (ctx) => confirmation.create(ctx, { by: ctx.user.id }),
});
