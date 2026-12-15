// Reading a message body that may be a components v2 layout (containers, sections, text
// displays). textOf and rowsOf read it the way tests read a legacy one: its text and its
// rows of buttons and selects. layoutText renders it as lines for assertions: content, each
// Text Display, then its buttons ("[Label]", a link button "[Label](<url>)") and selects
// ("⟨select: placeholder⟩"), one row per line. Ids stay as they are: pass the result
// through discord.redact() for a snapshot.

import {
	allComponents,
	buttonText,
	COMPONENT,
	type Component,
} from "../../demo/flow/view";

// a REST body, an interaction response's data or a stored FakeMessage
type Body = { content?: string | null; components?: unknown[] } | undefined;

/** A legacy action row as the tests know it. */
export type FlatRow = { type: 1; components: any[] };

export { textOf } from "./fake-discord/text";

/** The custom_id of a message body's (or its rows') first component labelled `label`. */
export function idOf(from: Body | readonly FlatRow[], label: string): string {
	const all: Component[] = Array.isArray(from)
		? (from as readonly FlatRow[]).flatMap((r) => r.components)
		: allComponents(((from as Body)?.components ?? []) as Component[]);
	const c = all.find((x) => x.label === label);
	if (!c?.custom_id)
		throw new Error(`no component labelled ${JSON.stringify(label)}`);
	return c.custom_id;
}

/**
 * Every action row of a message body, however deep (inside containers), in order; a
 * section's accessory button is a row of its own.
 */
export function rowsOf(body: Body): FlatRow[] {
	return allComponents((body?.components ?? []) as Component[]).flatMap(
		(c): FlatRow[] =>
			c.type === COMPONENT.ROW
				? [{ type: 1, components: c.components ?? [] }]
				: c.accessory?.type === COMPONENT.BUTTON
					? [{ type: 1, components: [c.accessory] }]
					: [],
	);
}

/** A message body or its rows (rowsOf). */
type BodyOrRows = Body | readonly FlatRow[];
const rowsIn = (from: BodyOrRows): readonly FlatRow[] =>
	Array.isArray(from) ? from : rowsOf(from as Body);

/** Every button and select in a message body's rows, in order. */
export function buttonsOf(from: BodyOrRows): any[] {
	return rowsIn(from).flatMap((r) => r.components);
}

/**
 * The custom_id of an element's button by its name: the id's last part
 * (`#n#E|<kind>|<id>|<stage>|<name>`).
 */
export function idNamed(from: BodyOrRows, name: string): string {
	const all = buttonsOf(from);
	const b = all.find((c) => c.custom_id?.endsWith("|" + name));
	if (!b?.custom_id)
		throw new Error(
			`no button ${JSON.stringify(name)} in: ${all
				.map((c) => c.custom_id ?? c.label)
				.join(", ")}`,
		);
	return b.custom_id;
}

/** The custom_id of the first button labelled `key`, or else whose name (idNamed) is `key`. */
export function idByLabelOrName(from: BodyOrRows, key: string): string {
	const b = buttonsOf(from).find(
		(c) => c.label === key || c.custom_id?.endsWith("|" + key),
	);
	if (!b?.custom_id) throw new Error(`no button ${JSON.stringify(key)}`);
	return b.custom_id;
}

/** The buttons' labels row by row ("A | B(off)"), zero-width spaces shown as "·". */
export function labelRows(from: BodyOrRows): string[] {
	return rowsIn(from).map((r) =>
		r.components
			.map(
				(c) =>
					(c.label ?? "?").replace(/\u200b/g, "·") +
					(c.disabled ? "(off)" : ""),
			)
			.join(" | "),
	);
}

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
