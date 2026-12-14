// Confirmations of destructive actions and paged lists, as plans/ux-style.md describes
// them (D1-D5, L1-L4), so each feature draws them the same way.
//
// A confirmation: the command checks everything that can fail, then answers with
// `confirmation(…)`; its buttons carry who asked and when (`askedBy`), and the press handler
// starts with `checkAnswer(…)`, which answers someone else's press and an expired one.
// The message then becomes the result (`finished`).

import type { Ctx } from "./context";
import { onlyFor } from "./elements";
import { container, layout, row, textBlock, type Layout } from "./layout";
import { button, md, raw, toText, type Text } from "./message";
import { reply, update, type Response } from "./response";

/** How long a confirmation can be answered (D4). */
const CONFIRM_FOR_MS = 5 * 60 * 1000;

/** Discord's red, for a destructive confirmation; the words say it too (A1). */
const DESTRUCTIVE = 0xda373c;

/** A button's target: a custom_id, or an element message. */
type Target<M> = [M] extends [never] ? { customId: string } : { on: M };

/**
 * D2: a red container with the bold question, what is kept and "You can't undo this.",
 * then the action as the danger button and Cancel. D6: with `dontAsk`, a third button does
 * the action and skips the question from then on.
 */
export function confirmation<M = never>(opts: {
	/** what will happen, as a question: "Delete the last 25 messages in this channel?" */
	question: string | Text;
	/** what is kept, or other facts that help decide; "You can't undo this." follows */
	detail?: string | Text;
	/** the action can be undone (the detail says how): no "You can't undo this." */
	undoable?: boolean;
	/** the danger button's label: the action ("Delete 25 messages"), not "Yes" */
	action: string;
	confirm: Target<M>;
	cancel: Target<M>;
	/** the action, and don't ask again (D6): its label says both */
	dontAsk?: { label: string } & Target<M>;
}): Layout<M> {
	const final = opts.undoable ? raw("") : raw("You can't undo this.");
	const detail = opts.detail
		? md`${toText(opts.detail)}${opts.undoable ? "" : " "}`
		: raw("");
	const asButton = (b: object) => b as Parameters<typeof button<M>>[0];
	return layout([
		container<M>({ accent: DESTRUCTIVE }, [
			textBlock(md`**${toText(opts.question)}**\n${detail}${final}`),
			row<M>(
				button<M>(
					asButton({
						label: opts.action,
						style: "danger",
						...opts.confirm,
					}),
				),
				...(opts.dontAsk
					? [
							button<M>(
								asButton({
									style: "secondary",
									...opts.dontAsk,
								}),
							),
						]
					: []),
				button<M>(
					asButton({
						label: "Cancel",
						style: "secondary",
						...opts.cancel,
					}),
				),
			),
		]),
	]);
}

/** Who asked and when, as custom_id parts for the confirmation's buttons (D3, D4). */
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
 * The start of a confirmation's press: someone else's press answers privately (D3), an
 * expired one becomes "expired" (D4); undefined to go ahead (check the permissions again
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
				md`To ${o.does} yourself, ${o.use}.`,
			),
			{ visibility: "private" },
		);
	if (ctx.now() - asked.at > CONFIRM_FOR_MS)
		return finished(
			md`This confirmation expired after 5 minutes, so ${o.nothing}. To try again, ${o.use}.`,
		);
	return undefined;
}

/** D5: the confirmation becomes its result, with no buttons. */
export function finished(text: string | Text): Response {
	return update(layout([container({}, [textBlock(toText(text))])]));
}

/** Items per page of a list (L3). */
const PAGE_SIZE = 10;

/** One page of `items`: a page past the end shows the last one (L3). */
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
 * L3: Previous, "Page 2 of 5" (disabled, a label) and Next, or nothing with one page.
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
