// Reading a message body that may be a components v2 layout (containers, sections, text
// displays) the way tests read a legacy one: its text and its rows of buttons and selects.

import {
	allComponents,
	buttonText,
	COMPONENT,
	type Component as ViewComponent,
} from "../../demo/flow/view";

type Component = {
	type?: number;
	content?: string;
	components?: Component[];
	accessory?: Component;
	[key: string]: unknown;
};
// a REST body, an interaction response's data or a stored FakeMessage
type Body = { content?: string | null; components?: unknown[] } | undefined;

/** A legacy action row as the tests know it. */
export type FlatRow = { type: 1; components: any[] };

/**
 * The text of a message body: its content, then every text display however deep (a
 * container's, a section's), one per line.
 */
export function textOf(body: Body): string {
	const out: string[] = [];
	if (body?.content) out.push(body.content);
	const walk = (list: Component[] | undefined) => {
		for (const c of list ?? []) {
			if (c.type === 10 && typeof c.content === "string")
				out.push(c.content);
			walk(c.components);
		}
	};
	walk(body?.components as Component[] | undefined);
	return out.join("\n");
}

/**
 * Every action row of a message body, however deep (inside containers), in order; a
 * section's accessory button is a row of its own.
 */
export function rowsOf(body: Body): FlatRow[] {
	const out: FlatRow[] = [];
	const walk = (list: Component[] | undefined) => {
		for (const c of list ?? []) {
			if (c.type === 1)
				out.push({ type: 1, components: c.components ?? [] });
			else walk(c.components);
			if (c.accessory?.type === 2)
				out.push({ type: 1, components: [c.accessory] });
		}
	};
	walk(body?.components as Component[] | undefined);
	return out;
}

/** A body as `{ content, rows }`, legacy or layout alike. */
export function flat(body: Body): { content: string; rows: FlatRow[] } {
	return { content: textOf(body), rows: rowsOf(body) };
}

/** A button or select as text. */
function control(c: ViewComponent): string {
	if (c.type !== COMPONENT.BUTTON)
		return `⟨select: ${c.placeholder ?? c.custom_id ?? ""}⟩`;
	const label = `[${buttonText(c)}]`;
	return (
		(c.url ? `${label}(<${c.url}>)` : label) + (c.disabled ? "(off)" : "")
	);
}

/**
 * Text of a message for snapshots: its content, the text of each Text Display, then its
 * buttons ("[Label]", a link button with its URL: "[Label](<url>)") and selects, one row per
 * line. Pass the result through discord.redact().
 */
export function layoutText(body: {
	content?: string;
	components?: ViewComponent[];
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
