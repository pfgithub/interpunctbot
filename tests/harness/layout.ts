// Reading a message body that may be a components v2 layout (containers, sections, text
// displays). textOf and rowsOf read it the way tests read a legacy one: its text and its
// rows of buttons and selects. layoutText renders it as lines for assertions: content, each
// Text Display, then its buttons ("[Label]", a link button "[Label](<url>)") and selects
// ("⟨select: placeholder⟩"), one row per line. Ids stay as they are: pass the result
// through discord.redact() for a snapshot.

import {
	allComponents,
	COMPONENT,
	controlText,
	type Component,
} from "../../sim/flow/view";

// a REST body, an interaction response's data or a stored FakeMessage
type Body = { content?: string | null; components?: unknown[] } | undefined;

/** A legacy action row as the tests know it. */
export type FlatRow = { type: 1; components: Component[] };

export { textOf } from "../../sim/fake-discord/text";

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
 * Every action row of a message body, however deep (inside containers and collapsibles), in
 * order; a section's accessory button or overflow menu is a row of its own.
 */
export function rowsOf(body: Body): FlatRow[] {
	return allComponents((body?.components ?? []) as Component[]).flatMap(
		(c): FlatRow[] => {
			if (c.type === COMPONENT.ROW)
				return [{ type: 1, components: c.components ?? [] }];
			if (
				c.accessory?.type === COMPONENT.BUTTON ||
				c.accessory?.type === COMPONENT.OVERFLOW_MENU
			)
				return [{ type: 1, components: [c.accessory] }];
			return [];
		},
	);
}

/** A message body or its rows (rowsOf). */
type BodyOrRows = Body | readonly FlatRow[];
const rowsIn = (from: BodyOrRows): readonly FlatRow[] =>
	Array.isArray(from) ? from : rowsOf(from as Body);

/** Every button and select in a message body's rows, in order, an overflow menu's items in its place. */
export function buttonsOf(from: BodyOrRows): Component[] {
	return rowsIn(from).flatMap((r) =>
		r.components.flatMap((c) =>
			c.type === COMPONENT.OVERFLOW_MENU
				? (c.groups ?? []).flatMap((g) => g.components)
				: [c],
		),
	);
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

/**
 * The buttons' labels row by row ("A | B(off)"), zero-width spaces shown as "·", an overflow
 * menu as "⋯(its items' labels)".
 */
export function labelRows(from: BodyOrRows): string[] {
	const label = (c: Component): string => {
		const text = c.label ?? "?";
		// a button that is only its emoji: the emoji's name
		const shown =
			c.emoji?.name && !text.replace(/\u200b/g, "")
				? `:${c.emoji.name}:`
				: text.replace(/\u200b/g, "·");
		return shown + (c.disabled ? "(off)" : "");
	};
	return rowsIn(from).map((r) =>
		r.components
			.map((c) =>
				c.type === COMPONENT.OVERFLOW_MENU
					? `⋯(${(c.groups ?? [])
							.flatMap((g) => g.components)
							.map(label)
							.join(", ")})`
					: label(c),
			)
			.join(" | "),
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
	const controls = rowsOf(body).map((r) =>
		r.components.map(controlText).join(" "),
	);
	return [...(body.content ? [body.content] : []), ...texts, ...controls]
		.join("\n")
		.replace(/\s+$/gm, "");
}

/** A message body's collapsible parts, however deep: each one's label, description and text. */
export function partsOf(
	body: Body,
): { label?: string; description?: string; text: string }[] {
	return allComponents((body?.components ?? []) as Component[])
		.filter((c) => c.type === COMPONENT.COLLAPSIBLE)
		.flatMap((c) =>
			(c.items ?? []).map((i) => ({
				...(i.label !== undefined && { label: i.label }),
				...(i.description !== undefined && {
					description: i.description,
				}),
				text: allComponents(i.components ?? [])
					.filter((x) => x.type === COMPONENT.TEXT_DISPLAY)
					.map((x) => x.content ?? "")
					.join("\n"),
			})),
		);
}
