// Confirmations of destructive actions, as plans/ux-style.md rule 10 describes them, so
// each feature draws them the same way.
//
// A confirmation: the command checks everything that can fail, then answers with
// `confirmation(…)`; its buttons carry who asked and when (`askedBy`), and the press handler
// starts with `checkAnswer(…)`, which answers someone else's press and an expired one.
// The message then becomes the result (`finished`).

import type { Ctx } from "./context";
import type { Ask } from "./skipped-asks";
import { onlyFor } from "./elements";
import {
	ACCENT,
	container,
	layout,
	row,
	textBlock,
	type Layout,
} from "./layout";
import { button, type Action, type Button } from "./message";
import { timestamp, type Text } from "./markup";
import type { Catalog, PlainLike, TextLike } from "./i18n";
import { fail, update, type Response } from "./response";
import { MINUTE } from "../../lib/time-units";
import { textOf } from "./i18n";

/** How long a confirmation can be answered. */
const CONFIRM_FOR_MS = 5 * MINUTE;

/**
 * A button that does `action`. The one cast: a spread Action<M> (a union over M) doesn't
 * narrow to button's spec by itself.
 */
function actionButton<M>(
	label: PlainLike,
	style: "danger" | "secondary",
	action: Action<M>,
): Button<M> {
	return button<M>({ label, style, ...action } as Parameters<
		typeof button<M>
	>[0]);
}

/**
 * A red container with the bold question, what is kept and "You can't undo this.", when it
 * expires (`askedAt` + 5 minutes, as a live timestamp), then the action as the danger
 * button, "Don't ask again" (the action, and from then on the action without the question:
 * `skipAsks`) and Cancel (plans/ux-style.md rule 10).
 */
export function confirmation<M = never>(
	t: Catalog,
	opts: {
		/** what will happen, as a question: "Delete the last 25 messages in this channel?" */
		question: TextLike;
		/** what is kept, or other facts that help decide; "You can't undo this." follows */
		detail: TextLike;
		/** small print under the question, before when it expires: whose messages, how old */
		more?: TextLike;
		/** the danger button's label: the action ("Delete 25 messages"), not "Yes" */
		action: PlainLike;
		/**
		 * when it was asked (ms, as askedBy stores it): the question says when it expires;
		 * undefined for a question stored without its time
		 */
		askedAt: number | undefined;
		confirm: Action<M>;
		/** the action, remembering that this member doesn't want the question again */
		dontAsk: Action<M>;
		cancel: Action<M>;
	},
): Layout<M> {
	const asking = t.framework.asking;
	const question = textOf(opts.question);
	return layout([
		container<M>({ accent: ACCENT.danger }, [
			textBlock(asking.confirmWithDetail(question, textOf(opts.detail))),
			...(opts.more === undefined ? [] : [textBlock(opts.more)]),
			...(opts.askedAt === undefined
				? []
				: [
						textBlock(
							asking.expires(
								timestamp(
									Math.ceil(
										(opts.askedAt + CONFIRM_FOR_MS) / 1000,
									),
									"R",
								),
							),
						),
					]),
			row<M>(
				actionButton(opts.action, "danger", opts.confirm),
				actionButton(asking.dontAskAgain, "secondary", opts.dontAsk),
				actionButton(asking.cancel, "secondary", opts.cancel),
			),
		]),
	]);
}

/**
 * Whether the member turned off the `ask` question ("Don't ask again"): then the act
 * happens at once. `ask` names the kind of question ("purge"), the same for every
 * confirmation of that act.
 */
export async function asksSkipped(ctx: Ctx, ask: Ask): Promise<boolean> {
	return (
		(await ctx.guild?.settings.loadAskSkipped(ctx.user.id, ask)) ?? false
	);
}

/** The member pressed "Don't ask again" on the `ask` question: a forever setting. */
export async function skipAsks(ctx: Ctx, ask: Ask): Promise<void> {
	await ctx.guild?.settings.saveAskSkipped(ctx.user.id, ask, ctx.now());
}

/** Who asked and when, as custom_id parts for the confirmation's buttons. */
export function askedBy(ctx: Ctx): [user: string, at: string] {
	return [ctx.user.id, ctx.now().toString(36)];
}

/** The parts back; undefined if they make no sense. */
export function readAsked(
	user: string | undefined,
	at: string | undefined,
): { user: string; at: number } | undefined {
	const time = parseInt(at ?? "", 36);
	return user && Number.isSafeInteger(time) ? { user, at: time } : undefined;
}

/**
 * The start of a confirmation's press: someone else's press answers privately (rule 9),
 * an expired one becomes "expired"; undefined to go ahead (check the permissions again
 * next). `use` is how to ask again ("use </purge:…>"), `does` what the action does
 * ("delete messages"), `nothing` what an expired one didn't do ("nothing was deleted").
 */
export function checkAnswer(
	ctx: Ctx,
	asked: { user: string; at: number },
	o: { use: Text; does: PlainLike; nothing: PlainLike },
): Response | undefined {
	const asking = ctx.t.framework.asking;
	if (ctx.user.id !== asked.user)
		return fail(
			onlyFor(
				ctx.t,
				asked.user,
				asking.answerThis,
				asking.yourself(o.does, o.use),
			),
		);
	if (ctx.now() - asked.at > CONFIRM_FOR_MS)
		return finished(expiredText(ctx.t, o));
	return undefined;
}

/** What an expired confirmation says (checkAnswer): how long it lasted, and how to ask again. */
export function expiredText(
	t: Catalog,
	o: { use: Text; nothing: PlainLike },
): Text {
	return t.framework.asking.expired(
		t.framework.format.duration(CONFIRM_FOR_MS),
		o.nothing,
		o.use,
	);
}

/** The confirmation becomes its result, with no buttons. */
export function finished(text: TextLike): Response {
	return update(layout([container({}, [textBlock(textOf(text))])]));
}
