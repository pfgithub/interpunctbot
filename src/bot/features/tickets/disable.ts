// `ticket disable`: removes every ticket setting, after a confirmation with buttons.

import {
	button,
	command,
	element,
	fail,
	raw,
	type Msg,
	type Requires,
} from "../../framework";
import { guildOf } from "./dg";
import { setTicketConfig } from "./storage";

type State = {
	/** who asked */
	by: string;
	answer?: "disabled" | "canceled";
};
type Answer = "disable" | "cancel";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

const confirmation = element<State, Answer>({
	kind: "TICKET_DISABLE",
	// checked again on the press: they may have lost the permission since
	requires: manageBot,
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
		if (ctx.user.id !== state.by)
			return {
				response: fail(raw(`Only <@${state.by}> can answer this.`)),
			};
		if (msg === "cancel")
			return { state: { ...state, answer: "canceled" } };
		await setTicketConfig(guildOf(ctx).id, undefined);
		return { state: { ...state, answer: "disabled" } };
	},
});

export const disableElements = [confirmation];

export const disableCommand = command({
	name: "ticket disable",
	slash: false,
	docs: {
		usage: "ticket disable",
		description: "Turn tickets off and remove all ticket settings.",
		extendedDescription:
			"{Interpunct} asks you to confirm with a button; only you can press it. Every ticket setting is removed, so you start again from {Command|ticket category} to turn tickets back on. Open ticket channels stay, but Close and 🗑️ no longer close them: delete them yourself.",
		examples: [
			{
				in: "ticket disable",
				out: "Are you sure you want to disable tickets? (with Disable Tickets and Cancel buttons)",
			},
		],
	},
	args: {},
	requires: manageBot,
	run: (ctx) => confirmation.create(ctx, { by: ctx.user.id }),
});
