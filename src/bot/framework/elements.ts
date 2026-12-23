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
// Forms: a form that stores something saves what was typed, as it is, and warns about what
// is wrong with it (the panel then shows what to fix). A form that does something once is
// refused when it can't, and its answer gets "Keep editing" (elements/forms.ts).
//
// elements/ has the parts: custom-id.ts (the custom_id codec and rendering), store.ts (the
// table), press.ts (a press) and forms.ts (kept forms).

import type { ChannelId, MessageId } from "../../lib/snowflake";
import type { Ctx, CtxFor } from "./context";
import type { Requires } from "./requires";
import type { Modal } from "./message";
import { joinText, mention, type Text } from "./markup";
import type { Catalog, PlainLike } from "./i18n";
import { resolveViewActions, type View } from "./view";
import type { Response, Sent, Visibility } from "./response";
import type { Check } from "../../db/stored-json";
import { customId, renderAt } from "./elements/custom-id";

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
		opts?: {
			visibility?: Visibility;
			first?: (state: S) => View<M>;
			/** where the answer went, with the element's row: as the reply's onSent (response.ts) */
			onSent?: (sent: Sent, row: number) => Promise<void>;
		},
	): Promise<Response>;
	/**
	 * Stores a new element and posts its first render in a channel (default: the ctx's) as
	 * a plain message, not as an answer; returns the message's id and the element's row.
	 */
	post(
		ctx: Ctx,
		state: S,
		channelId?: ChannelId,
	): Promise<{ id: MessageId; row: number }>;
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
				...(opts.onSent && {
					onSent: (sent: Sent) => opts.onSent!(sent, id),
				}),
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
			const sent = await ctx.discord.send(
				channelId,
				renderAt(el, { id, stage: 0, state }, ctx),
			);
			return { id: sent.id, row: id };
		},
	};
	return el;
}

/**
 * A view of an element's row drawn without its render, with its messages turned into the
 * row's custom_ids: for work with no command's ctx to render with, such as a timed event
 * editing the element's message.
 */
export function viewWithIds<S, M>(
	el: Element<S, M>,
	at: { id: number; stage: number },
	view: View<M>,
): View {
	return resolveViewActions(view, (on) => customId(el, at, on));
}

/**
 * Someone else's press (rule 9): who can, and what the presser can do instead, e.g.
 * onlyFor(ctx.t, owner, ctx.t.x.changeThisPanel, ctx.t.x.makeYourOwn(ref)).
 */
export function onlyFor(
	t: Catalog,
	userId: string,
	what: PlainLike,
	instead?: Text,
): Text {
	const who = t.framework.stale.onlyFor(
		mention({ user: userId, ping: false }),
		what,
	);
	return instead ? joinText([who, instead], " ") : who;
}
