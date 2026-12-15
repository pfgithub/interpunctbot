// Stateless component routes: buttons and modals whose data is all in the
// custom_id, `<PREFIX>|<part>|<part>…`. Existing prefixes (GRANTROLE, CREATETICKET, …)
// keep their exact format, since messages with those buttons live for years.

import type { CtxFor } from "./context";
import type { Requires } from "./requires";
import { noAnswer, type Response } from "./response";

export type RouteDef<A, R extends Requires = Requires> = {
	/** the custom_id's first part; also the usage counter's name */
	prefix: string;
	/** checked on every press, against the presser; with `guild`, `handle` gets a GuildCtx */
	requires?: R;
	/**
	 * The custom_id's parts after the prefix, plus a modal's values;
	 * undefined if they make no sense.
	 */
	parse(parts: string[]): A | undefined;
	handle(ctx: CtxFor<R>, args: A): Response | Promise<Response>;
};

export type Route<A, R extends Requires = Requires> = RouteDef<A, R> & {
	/** The custom_id for these parts. */
	id(...parts: string[]): string;
};

/** Which element row an old custom_id presses, at which stage, with which message parts. */
export type ElementPress = {
	kind: string;
	id: number;
	/** undefined: the id's stage can't be read (the press then only redraws the message) */
	stage: number | undefined;
	parts: string[];
};

/**
 * A custom_id format (other than the elements' own) whose buttons press persistent
 * elements (elements.ts): the button games' `GAME|…` ids, which name rows of `elements`.
 * `parse` names the element kind, the row, the stage and the element message's parts; the
 * press then goes the element's way (lock, stage check, `requires`, `update`) and the
 * message is rendered again with the element's own custom_ids. An id whose row and kind
 * can be read but not the rest redraws the element, as any press that can't act does.
 * Parts `parse` rejects, or a kind that isn't a registered element, answer as inactive.
 */
export type ElementRoute = {
	prefix: string;
	parse(parts: string[]): ElementPress | undefined;
};

/** A route's prefix starts its custom_ids, before the first `|`: letters, digits and `_`. */
function checkPrefix(prefix: string): void {
	if (!/^\w+$/.test(prefix)) throw new Error("bad route prefix: " + prefix);
}

export function elementRoute(def: ElementRoute): ElementRoute {
	checkPrefix(def.prefix);
	return { ...def };
}

export function isElementRoute(r: AnyRoute): r is ElementRoute {
	return !("handle" in r);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds routes of every argument type
export type AnyRoute = Route<any> | ElementRoute;

export function route<A, const R extends Requires = Requires>(
	def: RouteDef<A, R>,
): Route<A, R> {
	checkPrefix(def.prefix);
	return {
		...def,
		id(...parts) {
			for (const p of parts)
				if (p.includes("|"))
					throw new Error(`route ${def.prefix}: "${p}" contains |`);
			return [def.prefix, ...parts].join("|");
		},
	};
}

/**
 * `NONE`: a button that does nothing; the press is acknowledged and nothing changes. A
 * feature that shows one lists it in its routes (panels does).
 */
export const inertButton = route({
	prefix: "NONE",
	parse: () => ({}),
	handle: () => noAnswer,
});
