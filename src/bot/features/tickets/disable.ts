// Turning tickets off (the ticket panel's Turn tickets off): removes every ticket setting,
// after the framework's confirmation: there is no undo, so it asks first (plans/ux-style.md rule 10).

import {
	raw,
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
	textBlock,
	type Layout,
	type InServer,
	type Text,
	type TextNode,
	treeText,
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
	/**
	 * the result's text (in the words of whoever answered), once answered: its tree, or its
	 * markdown in a row stored before they were stored as trees
	 */
	said?: TextNode | string;
};
type Msg = "disable" | "always" | "cancel";

/** The kind of ask, for "Don't ask again" (asking.ts asksSkipped). */
export const DISABLE_ASK = "ticket-disable" satisfies Ask;

/** The answer's text kept in the state (`said`): the catalog's words, shown again as they were. */
function storedText(said: TextNode | string): Text {
	if (typeof said !== "string") return treeText(said);
	// eslint-disable-next-line local/no-unlocalized-text -- the catalog's text, kept in the state
	return raw(said);
}

const done = (text: Text): Layout<Msg> =>
	layout([container({}, [textBlock(text)])]);

export const disableConfirmation = element<State, Msg, InServer>({
	kind: "TICKET_DISABLE",
	openedBy: { slash: "ticket" },
	// checked again on the press: they may have lost the permission since
	requires: MANAGES_TICKETS,
	encode: (msg) => [msg],
	decode: ([msg]) =>
		msg === "disable" || msg === "always" || msg === "cancel"
			? msg
			: undefined,
	render(state, ctx) {
		const t = ctx.t.tickets.disable;
		if (state.said !== undefined) return done(storedText(state.said));
		if (state.answer === "disabled") return done(t.off);
		if (state.answer === "canceled") return done(t.canceled);
		return confirmation<Msg>(ctx.t, {
			question: t.question,
			detail: t.detail,
			action: t.action,
			confirm: { on: "disable" },
			dontAsk: { on: "always" },
			cancel: { on: "cancel" },
		});
	},
	async update(state, msg, ctx) {
		if (state.answer) return {};
		const t = ctx.t.tickets.disable;
		const use = t.use(await nameCommand(ctx, TICKET_COMMAND));
		const early = checkAnswer(
			ctx,
			{ user: state.by, at: state.at ?? ctx.now() },
			{ use, does: t.does, nothing: t.nothing },
		);
		if (early) {
			if (early.kind !== "update") return { response: early };
			return {
				state: {
					...state,
					answer: "canceled",
					said: expiredText(ctx.t, { use, nothing: t.nothing }).node,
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
				said: (await turnTicketsOff(ctx)).node,
			},
		};
	},
});

/** Removes every ticket setting; what to say about it. */
export async function turnTicketsOff(ctx: GuildCtx): Promise<Text> {
	await saveTicketConfig(ctx.guild.id, undefined);
	return ctx.t.tickets.disable.offNow(await nameCommand(ctx, TICKET_COMMAND));
}
