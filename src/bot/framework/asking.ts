// Confirmations of destructive actions and paged lists, as plans/ux-style.md describes
// them (rules 10 and 14), so each feature draws them the same way.
//
// A confirmation: the command checks everything that can fail, then answers with
// `confirmation(…)`; its buttons carry who asked and when (`askedBy`), and the press handler
// starts with `checkAnswer(…)`, which answers someone else's press and an expired one.
// The message then becomes the result (`finished`).

import { durationFormat } from "../../lib/duration-format";
import type { Ctx } from "./context";
import type { Ask } from "../../db/skipped-asks";
import { onlyFor } from "./elements";
import { container, layout, row, textBlock, type Layout } from "./layout";
import { button, markup, raw, toText, type Text } from "./message";
import { reply, update, type Response } from "./response";

/** How long a confirmation can be answered. */
const CONFIRM_FOR_MS = 5 * 60 * 1000;

/** Discord's red, for a destructive confirmation; the words say it too (rule 5). */
const DESTRUCTIVE = 0xda373c;

/** A button's target: a custom_id, or an element message. */
type Target<M> = [M] extends [never] ? { customId: string } : { on: M };

/**
 * A red container with the bold question, what is kept and "You can't undo this.", then
 * the action as the danger button, "Don't ask again" (the action, and from then on the
 * action without the question: `skipAsks`) and Cancel (plans/ux-style.md rule 10).
 */
export function confirmation<M = never>(opts: {
	/** what will happen, as a question: "Delete the last 25 messages in this channel?" */
	question: string | Text;
	/** what is kept, or other facts that help decide; "You can't undo this." follows */
	detail?: string | Text;
	/** the danger button's label: the action ("Delete 25 messages"), not "Yes" */
	action: string;
	confirm: Target<M>;
	/** the action, remembering that this member doesn't want the question again */
	dontAsk: Target<M>;
	cancel: Target<M>;
}): Layout<M> {
	const detail = opts.detail ? markup`${toText(opts.detail)} ` : raw("");
	return layout([
		container<M>({ accent: DESTRUCTIVE }, [
			textBlock(
				markup`**${toText(opts.question)}**\n${detail}You can't undo this.\n-# **Don't ask again** does it now, and next time does it without asking.`,
			),
			row<M>(
				button<M>({
					label: opts.action,
					style: "danger",
					...opts.confirm,
				} as Parameters<typeof button<M>>[0]),
				button<M>({
					label: "Don't ask again",
					style: "secondary",
					...opts.dontAsk,
				} as Parameters<typeof button<M>>[0]),
				button<M>({
					label: "Cancel",
					style: "secondary",
					...opts.cancel,
				} as Parameters<typeof button<M>>[0]),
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
	o: { use: Text; does: string; nothing: string },
): Response | undefined {
	if (ctx.user.id !== asked.user)
		return reply(
			onlyFor(
				asked.user,
				"answer this",
				markup`To ${o.does} yourself, ${o.use}.`,
			),
			{ visibility: "private" },
		);
	if (ctx.now() - asked.at > CONFIRM_FOR_MS) return finished(expiredText(o));
	return undefined;
}

/** What an expired confirmation says (checkAnswer): how long it lasted, and how to ask again. */
export function expiredText(o: { use: Text; nothing: string }): Text {
	return markup`This confirmation expired after ${durationFormat(CONFIRM_FOR_MS)}, so ${o.nothing}. To try again, ${o.use}.`;
}

/** The confirmation becomes its result, with no buttons. */
export function finished(text: string | Text): Response {
	return update(layout([container({}, [textBlock(toText(text))])]));
}

/** Items per page of a text list. */
const PAGE_SIZE = 10;

/** One page of `items`: a page past the end shows the last one. */
export function pageOf<T>(
	items: readonly T[],
	wanted: number,
): { items: T[]; page: number; pages: number } {
	const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
	const page = Math.min(Math.max(Math.floor(wanted), 1), pages);
	return {
		items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
		page,
		pages,
	};
}

/**
 * Previous, "Page 2 of 5" (disabled, a label) and Next, or nothing with one page.
 * `id(n)` is the custom_id of a press that shows page n (0: the label, never pressed).
 */
export function pageButtons(
	page: number,
	pages: number,
	id: (n: number) => string,
): ReturnType<typeof row<never>>[] {
	if (pages <= 1) return [];
	return [
		row(
			button({
				label: "Previous",
				emoji: "◀️",
				style: "secondary",
				disabled: page === 1,
				customId: id(page - 1),
			}),
			button({
				label: `Page ${page} of ${pages}`,
				style: "secondary",
				disabled: true,
				customId: id(0),
			}),
			button({
				label: "Next",
				emoji: "▶️",
				style: "secondary",
				disabled: page === pages,
				customId: id(page + 1),
			}),
		),
	];
}
