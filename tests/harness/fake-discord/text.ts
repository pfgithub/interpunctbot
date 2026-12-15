// Reading a message body's text in the fake Discord.

/**
 * What a message body (a REST send or edit, an interaction response's data or a stored
 * message) says: its content, then the text of every text display of a components v2
 * layout, however deep, one per line. The one reading of a body's text the harness has
 * (layout.ts textOf and panels.ts bodyText are this).
 */
export function messageText(
	body: { content?: string | null; components?: unknown[] } | undefined,
): string {
	return [
		...(body?.content ? [body.content] : []),
		...textDisplays(body?.components ?? []),
	].join("\n");
}

/** The text of every text display in a components v2 message's components. */
export function textDisplays(components: unknown[]): string[] {
	return components.flatMap((c) => {
		const comp = c as {
			type?: number;
			content?: string;
			components?: unknown[];
		};
		return [
			...(comp.type === 10 && typeof comp.content === "string"
				? [comp.content]
				: []),
			...textDisplays(comp.components ?? []),
		];
	});
}
