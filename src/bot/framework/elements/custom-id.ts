// An element's custom_ids (elements.ts): how they are written and read, and an element's
// render with its messages turned into them.

import type { Ctx } from "../context";
import { resolveViewActions, type View } from "../view";
import type { ElementDef } from "../elements";

/** The custom_id prefix of every element's buttons; no route may take it (feature.ts). */
export const ELEMENT_PREFIX = "E";

export type At = { id: number; stage: number };

/**
 * The custom_id of `msg` on the element's row `at`: the element's own parts, then the
 * framework's (`framework`: an opener or a draft, which start with ~~).
 */
export function customId<M>(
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
export function elementCustomId(
	kind: string,
	at: At,
	parts: readonly string[],
) {
	return [
		ELEMENT_PREFIX,
		kind,
		at.id.toString(36),
		at.stage,
		parts.join(","),
	].join("|");
}

export function renderAt<S, M>(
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
