// What the chat box shows: a slash command and its options as they are typed. Shared by the
// demo's page and animation and by the website's example screenshots (frames.ts).

import { typed, type Names } from "../../sim/flow/view.ts";
import { escapeHtml } from "./markdown.ts";

/** A slash command and its options as the chat box shows them. */
export function slashHtml(
	head: string,
	options: [string, string][],
	partial?: string,
): string {
	return `<span class="slash-cmd">${escapeHtml(head)}</span>${options
		.map(
			([name, v], i) =>
				`<span class="slash-opt"><b>${escapeHtml(name)}</b>${escapeHtml(
					i === options.length - 1 && partial !== undefined
						? partial
						: v,
				)}</span>`,
		)
		.join("")}`;
}

/** A slash step's options as they are typed: "#" before a channel, "@" before a user. */
export function slashOptions(
	step: { slash: string; options?: Record<string, unknown> },
	names: Names,
	optionPrefix?: (slash: string, option: string) => string,
): [string, string][] {
	return Object.entries(step.options ?? {}).map(([name, value]) => {
		const raw = typed(String(value), names);
		const prefix = optionPrefix?.(step.slash, name) ?? "";
		return [name, raw.startsWith(prefix) ? raw : prefix + raw];
	});
}
