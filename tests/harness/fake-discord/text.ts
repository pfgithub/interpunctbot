// Reading a message body's text in the fake Discord.

/**
 * What a message body shows as text: its content, or for a components v2 message the text
 * of its text displays, one per line.
 */
export function messageText(body: {
	content?: string;
	components?: unknown[];
}): string {
	return body.content || textDisplays(body.components ?? []).join("\n");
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
