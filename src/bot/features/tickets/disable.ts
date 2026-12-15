// Turning tickets off (the ticket panel's Turn tickets off): removes every ticket setting,
// after the framework's confirmation: there is no undo, so it asks first (plans/ux-style.md rule 10).

import {
	checkAnswer,
	expiredText,
	nameCommand,
	confirmation,
	skipAsks,
	type Ask,
	type GuildCtx,
	container,
	element,
	layout,
	markup,
	raw,
	textBlock,
	type Layout,
	type InServer,
	type Text,
} from "../../framework";
import { TICKET_COMMAND } from "./name";
import { MANAGES_TICKETS } from "./manages-tickets";
import { saveTicketConfig } from "./storage";

type State = {
	/** who asked */
	by: string;
	/** when it was asked (a row without it never expires) */
	at?: number;
	answer?: "disabled" | "canceled";
	/** the result's text, once answered */
	said?: string;
};
type Answer = "disable" | "always" | "cancel";

/** The kind of ask, for "Don't ask again" (asking.ts asksSkipped). */
export const DISABLE_ASK = "ticket-disable" satisfies Ask;

const done = (text: Text): Layout<Answer> =>
	layout([container({}, [textBlock(text)])]);

export const disableConfirmation = element<State, Answer, InServer>({
	kind: "TICKET_DISABLE",
	openedBy: { slash: "ticket" },
	// checked again on the press: they may have lost the permission since
	requires: MANAGES_TICKETS,
	encode: (msg) => [msg],
	decode: ([msg]) =>
		msg === "disable" || msg === "always" || msg === "cancel"
			? msg
			: undefined,
	render(state) {
		if (state.said !== undefined) return done(raw(state.said));
		if (state.answer === "disabled") return done(raw("Tickets are off."));
		if (state.answer === "canceled")
			return done(raw("Canceled. Tickets are still on."));
		return confirmation<Answer>({
			question: "Turn tickets off?",
			detail: "Every ticket setting is removed. Ticket channels that are open now stay.",
			action: "Turn tickets off",
			confirm: { on: "disable" },
			dontAsk: { on: "always" },
			cancel: { on: "cancel" },
		});
	},
	async update(state, msg, ctx) {
		if (state.answer) return {};
		const use = markup`use ${await nameCommand(ctx, TICKET_COMMAND)}`;
		const early = checkAnswer(
			ctx,
			{ user: state.by, at: state.at ?? ctx.now() },
			{ use, does: "turn tickets off", nothing: "tickets are still on" },
		);
		if (early) {
			if (early.kind !== "update") return { response: early };
			return {
				state: {
					...state,
					answer: "canceled",
					said: expiredText({ use, nothing: "tickets are still on" })
						.markdown,
				},
			};
		}
		if (msg === "cancel")
			return { state: { ...state, answer: "canceled" } };
		if (msg === "always") await skipAsks(ctx, DISABLE_ASK);
		return {
			state: {
				...state,
				answer: "disabled",
				said: await turnTicketsOff(ctx),
			},
		};
	},
});

/** Removes every ticket setting; what to say about it. */
export async function turnTicketsOff(ctx: GuildCtx): Promise<string> {
	await saveTicketConfig(ctx.guild.id, undefined);
	return `Tickets are off. To set them up again, use ${(await nameCommand(ctx, TICKET_COMMAND)).markdown}.`;
}
