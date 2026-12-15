// A bot message's text for assertions when it is a Components v2 layout: its content, the
// text of each Text Display, then its buttons ("[Label]", a link button with its URL:
// "[Label](<url>)") and selects ("⟨select: placeholder⟩"), one row per line. Ids stay as
// they are: pass the result through discord.redact() for a snapshot.

import {
	allComponents,
	buttonText,
	COMPONENT,
	type Component,
} from "../../demo/flow/view";

function control(c: Component): string {
	if (c.type !== COMPONENT.BUTTON)
		return `⟨select: ${c.placeholder ?? c.custom_id ?? ""}⟩`;
	const label = `[${buttonText(c)}]`;
	return (
		(c.url ? `${label}(<${c.url}>)` : label) + (c.disabled ? "(off)" : "")
	);
}

/** A message body (REST or interaction response data) as lines of text. */
export function layoutText(body: {
	content?: string;
	components?: Component[];
}): string {
	const all = allComponents(body.components ?? []);
	const texts = all
		.filter((c) => c.type === COMPONENT.TEXT_DISPLAY)
		.map((c) => c.content ?? "");
	const controls = all.flatMap((c) =>
		c.type === COMPONENT.ROW
			? [(c.components ?? []).map(control).join(" ")]
			: c.accessory?.type === COMPONENT.BUTTON
				? [control(c.accessory)]
				: [],
	);
	return [...(body.content ? [body.content] : []), ...texts, ...controls]
		.join("\n")
		.replace(/\s+$/gm, "");
}
