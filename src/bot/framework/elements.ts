// Persistent elements: interactive messages whose state is stored (table `elements`), so
// their buttons keep working across restarts and deploys.
//
// An element renders its state to a message whose buttons and modals carry element
// messages (`on`). The custom_id is `E|<kind>|<id, base 36>|<stage>|<message>`,
// the message encoded by the element as comma-separated parts. A press loads the row,
// checks the kind and the stage (an older render's buttons are no longer active), checks
// `requires` against the presser, runs `update`, and stores the new state with
// `stage + 1` only if the stage is still the one it read: two presses at once can't both
// apply, in this process or another.

import type { Knex } from "knex";
import type { Ctx } from "./context";
import { checkRequires, type Requires } from "./requires";
import { UserError, type ErrorStyle } from "./errors";
import { Modal, Text, resolveModalAction } from "./message";
import { resolveViewActions, wireView, type View } from "./view";
import type { Response, Visibility } from "./response";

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

export type ElementDef<S, M> = {
	/** stored with each row and part of its custom_ids: letters, digits and _, at most 20 */
	kind: string;
	/** the usage counter's name, if not the kind */
	usageKey?: string;
	/** checked on every press, against the presser */
	requires?: Requires;
	/** how its errors look (errors.ts); default "router" */
	errorStyle?: ErrorStyle;
	/**
	 * A press on an older render: "inactive" (default) answers "This button is no longer
	 * active."; "rerender" updates the pressed message to the current state, so its
	 * buttons work again, for an element whose row changes from elsewhere and whose
	 * message the bot may fail to edit then (viewAt). Only for buttons: a select's or a
	 * modal's submit from an older render is refused either way.
	 */
	onStale?: "inactive" | "rerender";
	/** A message as custom_id parts (no `|` or `,` in them). */
	encode(msg: M): string[];
	/** The parts back, plus a modal's values; undefined if they make no sense. */
	decode(parts: string[]): M | undefined;
	/** a legacy message or a layout; a press may change which (legacy → layout only) */
	render(state: S, ctx: Ctx): View<M>;
	/**
	 * The new state and answer. Runs before the new state is stored, which can still fail
	 * (an older stage: "no longer active"), so effects that can't be undone belong in the
	 * response, not here. A modal submitted from an older render is refused the same way.
	 */
	update(state: S, msg: M, ctx: Ctx): Update<S, M> | Promise<Update<S, M>>;
};

export type Element<S, M> = ElementDef<S, M> & {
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
	post(ctx: Ctx, state: S, channelId?: string): Promise<{ id: string }>;
	/**
	 * The render of a stored row, with its custom_ids: to edit the element's message after
	 * changing its row from elsewhere (ctx.elements.advance), e.g. a game's public message
	 * when a player acts in a private one.
	 */
	viewAt(ctx: Ctx, row: { id: number; stage: number; state: S }): View;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds elements of every state type
export type AnyElement = Element<any, any>;

const PREFIX = "E";
const KIND = /^\w{1,20}$/;

export function element<S, M>(def: ElementDef<S, M>): Element<S, M> {
	if (!KIND.test(def.kind)) throw new Error("bad element kind: " + def.kind);
	const el: Element<S, M> = {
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

function customId<M>(el: ElementDef<unknown, M>, at: At, msg: M): string {
	const parts = el.encode(msg);
	for (const p of parts)
		if (/[|,]/.test(p))
			throw new Error(
				`element ${el.kind}: "${p}" can't be in a custom_id`,
			);
	return [
		PREFIX,
		el.kind,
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

/** An element custom_id's fields, or undefined if it isn't one. */
export function parseCustomId(
	value: string,
): { kind: string; id: number; stage: number; parts: string[] } | undefined {
	const [prefix, kind, id, stage, msg, ...extra] = value.split("|");
	if (prefix !== PREFIX || msg === undefined || extra.length)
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
	constructor(private readonly knex: () => Knex) {}

	async insert(kind: string, state: unknown, now: number): Promise<number> {
		const rows: { id: number | string }[] = await this.knex()("elements")
			.insert({
				kind,
				stage: 0,
				state: JSON.stringify(state),
				last_used: now,
			})
			.returning("id");
		// Postgres returns a bigint as a string
		return Number(rows[0].id);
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

	/** Keeps the row from expiring for another 90 days (src/retention.ts). */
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

/**
 * One element's presses one at a time in this process, so a double click waits for the
 * first instead of losing the stage race. An element's presses come to the process with
 * its guild's shard, so this is the common case; the stored stage check covers the rest.
 */
const locks = new Map<number, Promise<void>>();
async function withLock<T>(id: number, fn: () => Promise<T>): Promise<T> {
	const previous = locks.get(id) ?? Promise.resolve();
	let release!: () => void;
	const mine = new Promise<void>((r) => (release = r));
	const tail = previous.then(() => mine);
	locks.set(id, tail);
	await previous;
	try {
		return await fn();
	} finally {
		release();
		if (locks.get(id) === tail) locks.delete(id);
	}
}

const userError = (text: Text | string): Response => ({
	kind: "error",
	error: new UserError(text),
});
/** The button games' texts, which elements keep. */
const gone = () => userError("This game no longer exists.");
export const inactive = (): Response =>
	userError("This button is no longer active.");

/**
 * A press on an element's button, or the submit of its modal (`inputs`: the modal's
 * fields). The answers are sent in order; `denied`: the
 * presser didn't meet `requires`.
 */
export async function pressElement(
	el: AnyElement,
	press: { id: number; stage: number; parts: string[] },
	inputs: string[],
	ctx: Ctx,
	opts: { ownerIds: readonly string[] },
): Promise<{ responses: Response[]; denied: boolean }> {
	const answers = (...responses: Response[]) => ({
		responses,
		denied: false,
	});
	const msg: unknown = el.decode([...press.parts, ...inputs]);
	if (msg === undefined) return answers(inactive());
	return await withLock(press.id, async () => {
		const row = await ctx.elements.load(press.id);
		if (!row) return answers(gone());
		if (row.kind !== el.kind || row.stage !== press.stage) {
			// any press on a stored element keeps it alive, an older render's too
			await ctx.elements.touch(press.id, ctx.now());
			if (
				row.kind === el.kind &&
				row.stage > press.stage &&
				el.onStale === "rerender" &&
				inputs.length === 0
			) {
				const current: Response = {
					kind: "update",
					message: renderAt(el, { ...row, id: press.id }, ctx),
				};
				wireView(current.message);
				return answers(current);
			}
			return answers(inactive());
		}
		const denied = await checkRequires(el.requires ?? {}, ctx, opts);
		if (denied) return { responses: [userError(denied)], denied: true };
		const result = await el.update(row.state, msg, ctx);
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
		// the row a stage ahead of the buttons on screen, and the element dead
		const rendered: Response = {
			kind: "update",
			message: renderAt(
				el,
				{ id: press.id, stage: press.stage + 1, state: result.state },
				ctx,
			),
		};
		wireView(rendered.message);
		const ok = await ctx.elements.advance(
			press.id,
			press.stage,
			result.state,
			ctx.now(),
		);
		if (!ok) return answers(inactive());
		return result.response
			? answers(rendered, result.response)
			: answers(rendered);
	});
}
