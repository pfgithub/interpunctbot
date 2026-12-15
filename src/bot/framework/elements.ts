// Persistent elements: interactive messages whose state is stored (table `elements`), so
// their buttons keep working across restarts and deploys.
//
// An element renders its state to a message whose buttons and modals carry element
// messages (`on`). The custom_id is `E|<kind>|<id, base 36>|<stage>|<message>`,
// the message encoded by the element as comma-separated parts. A press loads the row,
// checks the kind and the stage, checks `requires` against the presser, runs `update`,
// and stores the new state with `stage + 1` only if the stage is still the one it read:
// two presses at once can't both apply, in this process or another.
//
// A press that can't act (an older render, a message the element can't decode, the
// loser of two presses at once) redraws the element's current state into the pressed
// message and does nothing else, so its buttons work again after any update or deploy.
//
// Unfinished forms: a modal's custom_id also carries the message of the press that
// opened it (`…|<message>,~~o,<opener>`). When its submit is answered with an error or a
// warning and changes nothing, what was typed is stored as a draft (an `elements` row of
// kind DRAFT, purged as any other) and the answer gets a "Keep editing" button
// (`…|~~d,<draft id>`): it runs the opener again and fills the form it opens with the
// draft, so a refused submit doesn't lose what the user typed. `keepDraft: false` on the
// modal turns this off.

import type { ChannelId, MessageId } from "../../lib/snowflake";
import { MAX_CUSTOM_ID } from "./limits";
import type { Knex } from "knex";
import type { Ctx, CtxFor } from "./context";
import { checkRequires, type Requires } from "./requires";
import { FIELD, type Field } from "./input";
import { checkCustomId, Modal, resolveModalAction } from "./message";
import { Text, markup, mention } from "./markup";
import { commandRef } from "./naming";
import type { ModalInput, ModalItem } from "./modal";
import { isLayout, resolveViewActions, wireView, type View } from "./view";
import { fail, type Response, type Visibility } from "./response";
import { logger } from "../../observability/log";
import {
	arrayOf,
	number,
	object,
	string,
	type Check,
	type Infer,
} from "../../db/stored-json";

const log = logger("elements");

export type Update<S, M> =
	/** no new state: the answer (default: acknowledge) */
	| { state?: undefined; response?: Response }
	/**
	 * a new state: the message is rendered again, then `response` follows it, so it can
	 * only be a message (a modal or a second update can't come after the first answer)
	 */
	| { state: S; response?: Extract<Response, { kind: "reply" | "error" }> }
	/** open a modal whose submit comes back to `update` as an element message */
	| { modal: Modal<M> };

export type ElementDef<S, M, R extends Requires = Requires> = {
	/** stored with each row and part of its custom_ids: letters, digits and _, at most 20 */
	kind: string;
	/** the usage counter's name, if not the kind */
	usageKey?: string;
	/**
	 * checked on every press, against the presser; with `guild`, `render` and `update` get
	 * a GuildCtx (an element is made in a server then)
	 */
	requires?: R;
	/**
	 * The command that makes a new one (its slash words, and its text words if it has a
	 * text form), so a press on one that is gone says what to use instead (rule 4: no dead end).
	 */
	openedBy?: { slash: string; text?: string };
	/**
	 * The state the element starts at (a panel's home page), read fresh. A stored state
	 * that no longer fits the code (render or update fails on its shape, after a deploy
	 * changed it) redraws the message from here in place, instead of a dead end (rule 4).
	 * Without it, such a press fails as an internal error.
	 */
	home?(ctx: CtxFor<R>): S | Promise<S>;
	/**
	 * The stored state's shape (db/stored-json.ts). A loaded state is read through it before
	 * `render` or `update` sees it, so rows stored by older code are read as they are (a
	 * check can accept their form too); one that doesn't fit is a TypeError, which redraws
	 * the message from `home`. Without it, the stored JSON is passed as it is.
	 */
	state?: Check<S>;
	/** A message as custom_id parts (no `|` or `,` in them). */
	encode(msg: M): string[];
	/**
	 * The parts back, plus a select's or a modal's values; undefined if they make no sense
	 * (the press then only redraws the message).
	 */
	decode(parts: string[]): M | undefined;
	/** a legacy message or a layout; a press may change which (legacy → layout only) */
	render(state: S, ctx: CtxFor<R>): View<M>;
	/**
	 * The new state and answer. Runs before the new state is stored, which can still fail
	 * (another press stored first: the message is redrawn instead), so effects that can't
	 * be undone belong in the response, not here. A modal submitted from an older render
	 * only redraws the message too.
	 */
	update(
		state: S,
		msg: M,
		ctx: CtxFor<R>,
	): Update<S, M> | Promise<Update<S, M>>;
};

export type Element<S, M, R extends Requires = Requires> = ElementDef<
	S,
	M,
	R
> & {
	/**
	 * Stores a new element and answers with its first render, or with `first`: another
	 * message whose buttons are already the new element's (e.g. an offer to open it).
	 */
	create(
		ctx: Ctx,
		state: S,
		opts?: { visibility?: Visibility; first?: (state: S) => View<M> },
	): Promise<Response>;
	/**
	 * Stores a new element and posts its first render in a channel (default: the ctx's) as
	 * a plain message, not as an answer; returns the message's id.
	 */
	post(ctx: Ctx, state: S, channelId?: ChannelId): Promise<{ id: MessageId }>;
	/**
	 * A new element in place of the pressed message (a settings page opened from another
	 * page): the answer to a press that edits that message.
	 */
	swapIn(ctx: Ctx, state: S): Promise<Response>;
	/**
	 * The render of a stored row, with its custom_ids: to edit the element's message after
	 * changing its row from elsewhere (ctx.elements.advance), e.g. a game's public message
	 * when a player acts in a private one.
	 */
	viewAt(ctx: Ctx, row: { id: number; stage: number; state: S }): View;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds elements of every state type
export type AnyElement = Element<any, any>;

/** The custom_id prefix of every element's buttons; no route may take it (feature.ts). */
export const ELEMENT_PREFIX = "E";
const KIND = /^\w{1,20}$/;

export function element<S, M, const R extends Requires = Requires>(
	def: ElementDef<S, M, R>,
): Element<S, M, R> {
	if (!KIND.test(def.kind)) throw new Error("bad element kind: " + def.kind);
	const el: Element<S, M, R> = {
		...def,
		async create(ctx, state, opts = {}) {
			const id = await ctx.elements.insert(def.kind, state, ctx.now());
			const at = { id, stage: 0 };
			return {
				kind: "reply",
				message: opts.first
					? resolveViewActions(opts.first(state), (on) =>
							customId(el, at, on),
						)
					: renderAt(el, { ...at, state }, ctx),
				visibility: opts.visibility ?? "public",
			};
		},
		viewAt: (ctx, row) => renderAt(el, row, ctx),
		async swapIn(ctx, state) {
			const id = await ctx.elements.insert(def.kind, state, ctx.now());
			return {
				kind: "update",
				message: renderAt(el, { id, stage: 0, state }, ctx),
			};
		},
		async post(ctx, state, channelId = ctx.channelId) {
			const id = await ctx.elements.insert(def.kind, state, ctx.now());
			return await ctx.discord.send(
				channelId,
				renderAt(el, { id, stage: 0, state }, ctx),
			);
		},
	};
	return el;
}

type Row = { kind: string; stage: number; state: unknown };
type At = { id: number; stage: number };

/**
 * The custom_id of `msg` on the element's row `at`: the element's own parts, then the
 * framework's (`framework`: an opener or a draft, which start with ~~).
 */
function customId<M>(
	el: ElementDef<unknown, M>,
	at: At,
	msg: M,
	framework: readonly string[] = [],
): string {
	const parts = el.encode(msg);
	for (const p of parts)
		if (/[|,]/.test(p) || p.startsWith("~~"))
			throw new Error(
				`element ${el.kind}: "${p}" can't be in a custom_id`,
			);
	return elementCustomId(el.kind, at, [...parts, ...framework]);
}

/** `el|<kind>|<row id>|<stage>|<parts>`: how every element custom_id is written. */
function elementCustomId(kind: string, at: At, parts: readonly string[]) {
	return [
		ELEMENT_PREFIX,
		kind,
		at.id.toString(36),
		at.stage,
		parts.join(","),
	].join("|");
}

function renderAt<S, M>(
	el: ElementDef<S, M>,
	row: At & { state: S },
	ctx: Ctx,
): View {
	return resolveViewActions(el.render(row.state, ctx), (on) =>
		customId(el, row, on),
	);
}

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

/** Framework parts of an element's custom_id (an element's own parts can't start with ~~). */
const OPENER = "~~o";
const DRAFT = "~~d";
/** The kind of the rows that hold unfinished forms. */
const DRAFT_KIND = "DRAFT";

/** A modal field as stored: [its key, its value]. */
const DRAFT_VALUE: Check<[string, Field]> = (v, path, problems) => {
	if (!Array.isArray(v) || v.length !== 2) {
		problems.push(`${path}: not a [key, value] pair`);
		return undefined;
	}
	const key = string(v[0], `${path}[0]`, problems);
	const field = FIELD(v[1], `${path}[1]`, problems);
	return key === undefined || field === undefined ? undefined : [key, field];
};

const DRAFT_STATE = object({
	/** the element's row, and who typed it */
	element: number,
	user: string,
	/** the parts of the message that opened the form */
	opener: arrayOf(string),
	values: arrayOf(DRAFT_VALUE),
});
type Draft = Infer<typeof DRAFT_STATE>;

/** The modal for its element message, with the opener's parts when they fit. */
function openModal<M>(
	el: ElementDef<unknown, M>,
	at: At,
	modal: Modal<M>,
	opener: string[],
): Modal {
	const resolved = resolveModalAction(modal, (on) => customId(el, at, on));
	if (modal.keepDraft === false || !modal.items) return resolved;
	const withOpener = resolveModalAction(modal, (on) =>
		customId(el, at, on, [OPENER, ...opener]),
	);
	return withOpener.customId.length <= MAX_CUSTOM_ID ? withOpener : resolved;
}

/** The form with what was typed in it before. */
function fillModal<M>(modal: Modal<M>, values: [string, Field][]): Modal<M> {
	if (!modal.items) return modal;
	const typed = new Map(values);
	const items = modal.items.map((item): ModalItem => {
		if (item.type !== "label") return item;
		const f = typed.get(item.key);
		return f ? { ...item, input: fillInput(item.input, f) } : item;
	});
	return { ...modal, items };
}

function fillInput(input: ModalInput, f: Field): ModalInput {
	switch (input.type) {
		case "textInput": {
			if (f.kind !== "text") return input;
			const { value: _, ...rest } = input;
			return f.value ? { ...rest, value: f.value } : rest;
		}
		case "select":
			return f.kind === "select"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: f.values.includes(o.value),
						})),
					}
				: input;
		case "userSelect":
		case "roleSelect":
		case "channelSelect":
			return f.kind === "select"
				? { ...input, defaults: f.values }
				: input;
		case "radioGroup":
			return f.kind === "radio"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: o.value === f.value,
						})),
					}
				: input;
		case "checkboxGroup":
			return f.kind === "checkboxes"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: f.values.includes(o.value),
						})),
					}
				: input;
		case "checkbox":
			return f.kind === "checkbox"
				? { ...input, default: f.value }
				: input;
		default:
			// mentionable selects and uploads start empty again
			return input;
	}
}

/** Whether an answer refuses what was submitted. */
function refusal(r: Response | undefined): boolean {
	return (
		r?.kind === "error" ||
		(r?.kind === "reply" && (r.tone === "warning" || r.tone === "error"))
	);
}

/** The refusal, private, with a button under it. */
function withKeepEditing(r: Response, buttonId: string): Response {
	const keep = {
		type: "button" as const,
		label: "Keep editing",
		style: "primary" as const,
		customId: checkCustomId(buttonId),
	};
	const answer: Extract<Response, { kind: "reply" }> =
		r.kind === "error"
			? {
					kind: "reply",
					message: { text: r.error.text },
					visibility: "private",
					tone: "error",
				}
			: (r as Extract<Response, { kind: "reply" }>);
	const m = answer.message;
	return {
		...answer,
		message: isLayout(m)
			? { ...m, layout: [...m.layout, { type: "row", row: [keep] }] }
			: { ...m, rows: [...(m.rows ?? []), [keep]] },
	};
}

/** An element custom_id's fields, or undefined if it isn't one. */
export function parseCustomId(
	value: string,
): { kind: string; id: number; stage: number; parts: string[] } | undefined {
	const [prefix, kind, id, stage, msg, ...extra] = value.split("|");
	if (
		prefix !== ELEMENT_PREFIX ||
		kind === undefined ||
		id === undefined ||
		stage === undefined ||
		msg === undefined ||
		extra.length
	)
		return undefined;
	const n = parseInt(id, 36);
	if (!Number.isSafeInteger(n) || n < 1 || !/^\d+$/.test(stage))
		return undefined;
	return {
		kind,
		id: n,
		stage: +stage,
		parts: msg === "" ? [] : msg.split(","),
	};
}

/** The `elements` table. */
export class ElementStore {
	/** per row: the end of the last press queued on it in this process */
	private readonly locks = new Map<number, Promise<void>>();

	constructor(private readonly knex: () => Knex) {}

	/**
	 * Runs `fn` once the presses queued before it on row `id` are done: one element's
	 * presses one at a time in this process, so a double click waits for the first instead
	 * of losing the stage race. An element's presses come to the process with its guild's
	 * shard, so this is the common case; the stored stage check (advance) covers the rest.
	 */
	async withLock<T>(id: number, fn: () => Promise<T>): Promise<T> {
		const previous = this.locks.get(id) ?? Promise.resolve();
		let release!: () => void;
		const mine = new Promise<void>((r) => (release = r));
		const tail = previous.then(() => mine);
		this.locks.set(id, tail);
		await previous;
		try {
			return await fn();
		} finally {
			release();
			if (this.locks.get(id) === tail) this.locks.delete(id);
		}
	}

	async insert(kind: string, state: unknown, now: number): Promise<number> {
		const rows: { id: number | string }[] = await this.knex()("elements")
			.insert({
				kind,
				stage: 0,
				state: JSON.stringify(state),
				last_used: now,
			})
			.returning("id");
		// one row inserted, one returned; Postgres returns a bigint as a string
		return Number(rows[0]!.id);
	}

	async load(id: number): Promise<Row | undefined> {
		const [row]: { kind: string; stage: number; state: unknown }[] =
			await this.knex()("elements")
				.where({ id })
				.select("kind", "stage", "state");
		if (!row) return undefined;
		const state =
			typeof row.state === "string"
				? (JSON.parse(row.state) as unknown)
				: row.state;
		return { kind: row.kind, stage: Number(row.stage), state };
	}

	/** Keeps the row from expiring for another 90 days (src/jobs/retention.ts). */
	async touch(id: number, now: number): Promise<void> {
		await this.knex()("elements").where({ id }).update({ last_used: now });
	}

	/**
	 * Stores the state at `stage + 1` if the row is still at `stage` (and touches it); false
	 * if it isn't. The per-element lock (withLock) already serialises presses in this
	 * process, and each guild's presses come to one process; this check is the backstop.
	 */
	async advance(
		id: number,
		stage: number,
		state: unknown,
		now: number,
	): Promise<boolean> {
		const updated = await this.knex()("elements")
			.where({ id, stage })
			.update({
				state: JSON.stringify(state),
				stage: stage + 1,
				last_used: now,
			});
		return updated === 1;
	}
}

/** A press on a stored element whose row is gone: nobody pressed it for 90 days (retention.ts). */
async function goneText(el: AnyElement, ctx: Ctx): Promise<Response> {
	const start =
		"These buttons stopped working because nobody used them for 90 days.";
	return fail(
		el.openedBy
			? markup`${start} To get new ones, use ${await commandRef(ctx, el.openedBy.slash, el.openedBy.text)}.`
			: `${start} Use the command again to get new ones.`,
	);
}
/** A form whose draft is gone or someone else's: opening it again starts a new one. */
const oldForm = () =>
	fail(
		"This form is out of date. Press the button on the message again to open a new one.",
	);
/**
 * Someone else's press (rule 9): who can, and what the presser can do instead, e.g.
 * onlyFor(owner, "change this panel", markup`To make your own, use ${ref}.`).
 */
export function onlyFor(userId: string, what: string, instead?: Text): Text {
	const who = markup`Only ${mention({ user: userId, ping: false })} can ${what}.`;
	return instead ? markup`${who} ${instead}` : who;
}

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
	// a layout can't become a legacy message again (interactions.ts)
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
