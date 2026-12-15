// Reading a message body's text in the fake Discord.

import {
	allComponents,
	COMPONENT,
	type Component,
} from "../../../demo/flow/view.ts";

/**
 * What a message body (a REST send or edit, an interaction response's data or a stored
 * message) says: its content, then the text of every text display of a components v2
 * layout, however deep, one per line. The one reading of a body's text the harness has;
 * tests import it from layout.ts.
 */
export function textOf(
	body: { content?: string | null; components?: unknown[] } | undefined,
): string {
	return [
		...(body?.content ? [body.content] : []),
		...textDisplays(body?.components ?? []),
	].join("\n");
}

/** The text of every text display in a components v2 message's components. */
export function textDisplays(components: unknown[]): string[] {
	return allComponents(components as Component[]).flatMap((c) =>
		c.type === COMPONENT.TEXT_DISPLAY && typeof c.content === "string"
			? [c.content]
			: [],
	);
}
