// Stateless component routes: buttons, selects and modals whose data is all in the
// custom_id, `<PREFIX>|<part>|<part>…`. Existing prefixes (GRANTROLE, CREATETICKET, …)
// keep their exact format, since messages with those buttons live for years.

import type { Ctx } from "./context";
import type { Requires } from "./requires";
import type { Response } from "./response";

export type RouteDef<A> = {
	/** the custom_id's first part; also the usage counter's name */
	prefix: string;
	/** checked on every press, against the presser */
	requires?: Requires;
	/**
	 * The custom_id's parts after the prefix, plus the values of a select or modal;
	 * undefined if they make no sense.
	 */
	parse(parts: string[]): A | undefined;
	handle(ctx: Ctx, args: A): Response | Promise<Response>;
};

export type Route<A> = RouteDef<A> & {
	/** The custom_id for these parts. */
	id(...parts: string[]): string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds routes of every argument type
export type AnyRoute = Route<any>;

export function route<A>(def: RouteDef<A>): Route<A> {
	if (!/^\w+$/.test(def.prefix))
		throw new Error("bad route prefix: " + def.prefix);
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
