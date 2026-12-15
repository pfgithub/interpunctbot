// Reading a message body that may be a components v2 layout (containers, sections, text
// displays) the way tests read a legacy one: its text and its rows of buttons and selects.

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
