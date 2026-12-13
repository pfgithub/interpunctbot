// Turning tickets off (the ticket panel's Turn tickets off): removes every ticket setting,
// after the framework's confirmation (plans/ux-style.md D1-D5).

import {
	checkAnswer,
	commandRef,
	confirmation,
	container,
	element,
	layout,
	md,
	raw,
	textBlock,
	type Layout,
	type Requires,
	type Text,
} from "../../framework";
import { guildOf } from "./dg";
import { setTicketConfig } from "./storage";

type State = {
	/** who asked */
	by: string;
	/** when (older rows have none: they don't expire) */
	at?: number;
	answer?: "disabled" | "canceled";
	/** the result's text, once answered */
	said?: string;
};
type Answer = "disable" | "cancel";

const manageServer: Requires = { guild: true, runner: ["manage_server"] };

const done = (text: Text): Layout<Answer> =>
	layout([container({}, [textBlock(text)])]);

export const disableConfirmation = element<State, Answer>({
	kind: "TICKET_DISABLE",
	openedBy: { slash: "ticket" },
	// checked again on the press: they may have lost the permission since
	requires: manageServer,
	encode: (msg) => [msg],
	decode: ([msg]) =>
		msg === "disable" || msg === "cancel" ? msg : undefined,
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
			cancel: { on: "cancel" },
		});
	},
	async update(state, msg, ctx) {
		if (state.answer) return {};
		const use = md`use ${await commandRef(ctx, "ticket")}`;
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
					said: `This confirmation expired after 5 minutes, so tickets are still on. To try again, ${use.markdown}.`,
				},
			};
		}
		if (msg === "cancel")
			return { state: { ...state, answer: "canceled" } };
		await setTicketConfig(guildOf(ctx).id, undefined);
		return {
			state: {
				...state,
				answer: "disabled",
				said: `Tickets are off. To set them up again, ${use.markdown}.`,
			},
		};
	},
});

export const disableElements = [disableConfirmation];
