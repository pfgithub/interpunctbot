// A press on an element (elements.ts): it acts on the stored row, or redraws the message.

import type { Ctx } from "../context";
import { checkRequires } from "../requires";
import type { Catalog } from "../i18n";
import { nameCommand } from "../naming";
import { isLayout, wireView, type View } from "../view";
import { fail, type Response } from "../response";
import { logger } from "../../../observability/log";
import type { AnyElement, ElementDef, Update } from "../elements";
import { customId, renderAt } from "./custom-id";
import { button, resolveModalAction, type Button } from "../message";
import type { Text } from "../markup";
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

/**
 * The custom_id prefix of "Open a new one" under a stale press's answer: `FRESH|<kind>`
 * opens the element's first page (its `home`) as a new private message
 * (interactions/run.ts).
 */
export const FRESH_PREFIX = "FRESH";

/** "Open a new one" for an element that has a first page to open; undefined otherwise. */
function freshButton(el: AnyElement, t: Catalog): Button<never> | undefined {
	if (!el.home) return undefined;
	return button({
		label: t.framework.stale.openNew,
		style: "primary",
		customId: FRESH_PREFIX + "|" + el.kind,
	});
}

/**
 * A press on a stored element whose row is gone: nobody pressed it for 90 days
 * (retention.ts). It names the command that makes a new one, with "Open a new one" where
 * the element has a first page.
 */
async function goneText(el: AnyElement, ctx: Ctx): Promise<Response> {
	const stale = ctx.t.framework.stale;
	return fail(
		el.openedBy
			? stale.buttonsGoneUse(await nameCommand(ctx, el.openedBy))
			: stale.buttonsGone,
		[freshButton(el, ctx.t)],
	);
}
/** An older version's "Keep editing": opening the form again starts a new one. */
const oldForm = (t: Catalog) => fail(t.framework.stale.oldForm);

/**
 * A press that can't act and can't redraw the message either; `use` names the command that
 * gives a new one, where it's known.
 */
export const inactive = (t: Catalog, use?: Text): Response =>
	fail(use ? t.framework.stale.inactiveUse(use) : t.framework.stale.inactive);

/** As inactive, for a press on `el`: its command, and "Open a new one" where it can. */
async function inactiveFor(el: AnyElement, ctx: Ctx): Promise<Response> {
	const stale = ctx.t.framework.stale;
	return fail(
		el.openedBy
			? stale.inactiveUse(await nameCommand(ctx, el.openedBy))
			: stale.inactive,
		[freshButton(el, ctx.t)],
	);
}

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
const refused = async (
	{ el, ctx }: Press,
	error?: unknown,
): Promise<PressResult> => ({
	responses: [await inactiveFor(el, ctx)],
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
	if (!opts.message) return await refused(p);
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
		return (await fromHome(p, row, e)) ?? (await refused(p, e));
	}
	// a layout can't become a legacy message again (interactions/send.ts)
	if (opts.message.layout && !isLayout(view)) return await refused(p);
	return {
		...answers({ kind: "update", message: view }),
		stale: "redrawn",
	};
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
		return row.kind === el.kind ? await redraw(p, row) : await refused(p);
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
			modal: resolveModalAction(result.modal, (on) =>
				customId(el, press, on),
			),
		});
	}
	if (result.state === undefined) {
		await ctx.elements.touch(press.id, ctx.now());
		return answers(result.response ?? { kind: "none" });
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
		return now.kind === el.kind ? await redraw(p, now) : await refused(p);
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
	// forms opened by older versions carry their opener after "~~o", which is dropped; their
	// "Keep editing" buttons ("~~d") name a draft that isn't kept: the form is out of date
	let parts = press.parts;
	const o = parts.indexOf("~~o");
	if (o >= 0) parts = parts.slice(0, o);
	if (parts[0] === "~~d") return answers(oldForm(ctx.t));
	const msg: unknown = el.decode([...parts, ...inputs]);
	return await p.ctx.elements.withLock(press.id, () => act(p, msg, parts));
}
