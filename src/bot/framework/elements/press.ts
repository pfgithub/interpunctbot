// A press on an element (elements.ts): it acts on the stored row, or redraws the message,
// or reopens a refused form from its draft.

import type { Ctx } from "../context";
import { checkRequires } from "../requires";
import type { Field } from "../input";
import { markup } from "../markup";
import { nameCommand } from "../naming";
import { isLayout, wireView, type View } from "../view";
import { fail, type Response } from "../response";
import { logger } from "../../../observability/log";
import type { AnyElement, ElementDef, Update } from "../elements";
import { elementCustomId, renderAt } from "./custom-id";
import {
	DRAFT,
	DRAFT_KIND,
	DRAFT_STATE,
	fillModal,
	OPENER,
	openModal,
	refusal,
	withKeepEditing,
	type Draft,
} from "./form-drafts";
import type { Row } from "./store";

const log = logger("elements");

/** A loaded state, read through the element's check if it has one (ElementDef.state). */
function storedState<S>(el: ElementDef<S, unknown>, stored: unknown): S {
	if (!el.state) return stored as S;
	const problems: string[] = [];
	const state = el.state(stored, el.kind, problems);
	if (state === undefined || problems.length)
		throw new TypeError(
			`element ${el.kind}: the stored state doesn't fit (${problems.slice(0, 3).join("; ")})`,
		);
	return state;
}

/** A press on a stored element whose row is gone: nobody pressed it for 90 days (retention.ts). */
async function goneText(el: AnyElement, ctx: Ctx): Promise<Response> {
	const start =
		"These buttons stopped working because nobody used them for 90 days.";
	return fail(
		el.openedBy
			? markup`${start} To get new ones, use ${await nameCommand(ctx, el.openedBy)}.`
			: `${start} Use the command again to get new ones.`,
	);
}
/** A form whose draft is gone or someone else's: opening it again starts a new one. */
const oldForm = () =>
	fail(
		"This form is out of date. Press the button on the message again to open a new one.",
	);

/** A press that can't act and can't redraw the message either. */
export const inactive = (): Response =>
	fail(
		"This message is out of date, and I couldn't update it. Use the command again to get a new one.",
	);

/** What a press that couldn't act did: redrew the message, or answered without it. */
type Stale = "redrawn" | "refused";

export type PressResult = {
	responses: Response[];
	/** the presser didn't meet `requires` */
	denied: boolean;
	stale?: Stale;
	/** a stored state that failed to render: report it */
	error?: unknown;
};

/** A press being answered: the element, the pressed custom_id's row and parts, and where. */
type Press = {
	el: AnyElement;
	press: { id: number; stage: number; parts: string[] };
	ctx: Ctx;
	opts: { ownerIds: readonly string[]; message?: { layout: boolean } };
};

const answers = (...responses: Response[]): PressResult => ({
	responses,
	denied: false,
});
const refused = (error?: unknown): PressResult => ({
	responses: [inactive()],
	denied: false,
	stale: "refused",
	error,
});

/** The presser's refusal by the element's `requires`; undefined if they may press. */
async function deniedPress(
	{ el, ctx, opts }: Press,
	stale?: Stale,
): Promise<PressResult | undefined> {
	const denied = await checkRequires(el.requires ?? {}, ctx, opts);
	if (!denied) return undefined;
	return {
		responses: [fail(denied)],
		denied: true,
		...(stale && { stale }),
	};
}

/**
 * A stored state that doesn't fit (`e`, a TypeError from render or update): the
 * element's home state in its place, drawn in place of the message; undefined if the
 * element has no home or it can't be drawn there.
 */
async function fromHome(
	p: Press,
	row: Row,
	e: unknown,
): Promise<PressResult | undefined> {
	const { el, press, ctx, opts } = p;
	if (!(e instanceof TypeError) || !el.home || !opts.message)
		return undefined;
	const denied = await deniedPress(p, "refused");
	if (denied) return denied;
	const state: unknown = await el.home(ctx);
	const view = renderAt(
		el,
		{ id: press.id, stage: row.stage + 1, state },
		ctx,
	);
	wireView(view);
	if (opts.message.layout && !isLayout(view)) return undefined;
	if (!(await ctx.elements.advance(press.id, row.stage, state, ctx.now())))
		return undefined;
	log.warn("stored state didn't fit, redrawn from home", {
		kind: el.kind,
		err: e,
	});
	return {
		...answers({ kind: "update", message: view }),
		stale: "redrawn",
	};
}

/** The current state, instead of acting: never runs `update`. */
async function redraw(p: Press, row: Row): Promise<PressResult> {
	const { el, press, ctx, opts } = p;
	if (!opts.message) return refused();
	const denied = await deniedPress(p, "refused");
	if (denied) return denied;
	let view: View;
	try {
		view = renderAt(
			el,
			{
				stage: row.stage,
				state: storedState(el, row.state),
				id: press.id,
			},
			ctx,
		);
		wireView(view);
	} catch (e) {
		return (await fromHome(p, row, e)) ?? refused(e);
	}
	// a layout can't become a legacy message again (interactions/send.ts)
	if (opts.message.layout && !isLayout(view)) return refused();
	return {
		...answers({ kind: "update", message: view }),
		stale: "redrawn",
	};
}

/** A refused form's "Keep editing": its form opened again with what was typed (`draftId`). */
async function reopenDraft(p: Press, draftId: number): Promise<PressResult> {
	const { el, press, ctx } = p;
	const row = await ctx.elements.load(press.id);
	if (!row) return answers(await goneText(el, ctx));
	if (row.kind !== el.kind) return refused();
	const draft = Number.isSafeInteger(draftId)
		? await ctx.elements.load(draftId)
		: undefined;
	// a row that doesn't fit is an old form like any other
	const d =
		draft?.kind === DRAFT_KIND
			? DRAFT_STATE(draft.state, DRAFT_KIND, [])
			: undefined;
	if (d === undefined || d.element !== press.id || d.user !== ctx.user.id)
		return answers(oldForm());
	const openMsg: unknown = el.decode(d.opener);
	if (openMsg === undefined) return refused();
	const denied = await deniedPress(p);
	if (denied) return denied;
	const result = await el.update(storedState(el, row.state), openMsg, ctx);
	if (!("modal" in result)) return refused();
	return answers({
		kind: "modal",
		modal: openModal(
			el,
			{ id: press.id, stage: row.stage },
			fillModal(result.modal, d.values),
			d.opener,
		),
	});
}

/** A refused form's answer, with "Keep editing" that opens it again with what was typed. */
async function keepDraft(
	{ el, press, ctx }: Press,
	row: Row,
	opener: string[],
	answer: Response,
	fields: ReadonlyMap<string, Field>,
): Promise<PressResult> {
	const draft: Draft = {
		element: press.id,
		user: ctx.user.id,
		opener,
		values: [...fields],
	};
	const id = await ctx.elements.insert(DRAFT_KIND, draft, ctx.now());
	return answers(
		withKeepEditing(
			answer,
			elementCustomId(el.kind, { id: press.id, stage: row.stage }, [
				DRAFT,
				id.toString(36),
			]),
		),
	);
}

/**
 * The press acting on the element's row: `update` with the decoded message, then the new
 * state stored and drawn (or a modal, or an answer alone). A press from an older render, a
 * message the element can't decode or a state that doesn't fit redraws instead.
 */
async function act(
	p: Press,
	msg: unknown,
	parts: string[],
	opener: string[] | undefined,
): Promise<PressResult> {
	const { el, press, ctx } = p;
	const row = await ctx.elements.load(press.id);
	if (!row) return answers(await goneText(el, ctx));
	if (
		row.kind !== el.kind ||
		row.stage !== press.stage ||
		msg === undefined
	) {
		// any press on a stored element keeps it alive, an older render's too
		await ctx.elements.touch(press.id, ctx.now());
		// a row of another kind under this id: nothing of it is drawn
		return row.kind === el.kind ? await redraw(p, row) : refused();
	}
	const denied = await deniedPress(p);
	if (denied) return denied;
	let result: Update<unknown, unknown>;
	try {
		result = await el.update(storedState(el, row.state), msg, ctx);
	} catch (e) {
		const home = await fromHome(p, row, e);
		if (home) return home;
		throw e;
	}
	if ("modal" in result) {
		await ctx.elements.touch(press.id, ctx.now());
		return answers({
			kind: "modal",
			modal: openModal(el, press, result.modal, parts),
		});
	}
	if (result.state === undefined) {
		await ctx.elements.touch(press.id, ctx.now());
		const r = result.response ?? { kind: "none" };
		// a refused form: keep what was typed
		if (opener && ctx.input?.fields.size && refusal(r))
			return await keepDraft(p, row, opener, r, ctx.input.fields);
		return answers(r);
	}
	// rendered and checked before the write: a render that fails after it would leave
	// the row a stage ahead of the buttons on screen
	let rendered: Response & { kind: "update" };
	try {
		rendered = {
			kind: "update",
			message: renderAt(
				el,
				{ id: press.id, stage: press.stage + 1, state: result.state },
				ctx,
			),
		};
		wireView(rendered.message);
	} catch (e) {
		const home = await fromHome(p, row, e);
		if (home) return home;
		throw e;
	}
	const ok = await ctx.elements.advance(
		press.id,
		press.stage,
		result.state,
		ctx.now(),
	);
	if (!ok) {
		// another process stored first: show what it stored
		const now = await ctx.elements.load(press.id);
		if (!now) return answers(await goneText(el, ctx));
		return now.kind === el.kind ? await redraw(p, now) : refused();
	}
	return result.response
		? answers(rendered, result.response)
		: answers(rendered);
}

/**
 * A press on an element's button or select, or the submit of its modal (`inputs`: the
 * select's values or the modal's fields). The answers are sent in order.
 * `message`: the message the press was on (a modal opened from a button has one), and
 * whether it is a layout; a press that can't act updates it to the current state.
 */
export async function pressElement(
	el: AnyElement,
	press: { id: number; stage: number; parts: string[] },
	inputs: string[],
	ctx: Ctx,
	opts: { ownerIds: readonly string[]; message?: { layout: boolean } },
): Promise<PressResult> {
	const p: Press = { el, press, ctx, opts };
	// the framework's parts: a form's opener, or a draft to open again
	let parts = press.parts;
	let opener: string[] | undefined;
	const o = parts.indexOf(OPENER);
	if (o >= 0) {
		opener = parts.slice(o + 1);
		parts = parts.slice(0, o);
	}
	if (parts[0] === DRAFT) {
		const draftId = parseInt(parts[1] ?? "", 36);
		return await p.ctx.elements.withLock(press.id, () =>
			reopenDraft(p, draftId),
		);
	}
	const msg: unknown = el.decode([...parts, ...inputs]);
	return await p.ctx.elements.withLock(press.id, () =>
		act(p, msg, parts, opener),
	);
}
