// Running a custom command: `ip!<name>` when no command has that name. The longest stored
// name the text starts with (as a whole word, in any case) runs: a saved reply replies
// with its text, a quote list with a quote, a panel command posts its panel. Custom
// commands run in servers only.

import { assertNever } from "../../../lib/assert-never";
import {
	nameCommand,
	designLayout,
	fail,
	raw,
	reply,
	storedDesign,
	type TextFallback,
} from "../../framework";
import { sendPanel } from "../panels/send";
import { runQuoteList } from "./quote-lists";
import { loadCustomCommands, type CustomCommand } from "./storage";

/**
 * The usage key of each type. The stored usage keys are the types' earlier names, so the
 * counts go on in the same series.
 */
const USAGE_KEY: Record<CustomCommand["type"], string> = {
	reply: "command",
	quotes: "list",
	panel: "sendpanel",
};

export const runCustomCommand: TextFallback = {
	usageName: "custom_command",
	async run(ctx, commandText) {
		if (!ctx.guild) return undefined;
		const all = await loadCustomCommands(ctx.guild.id);
		// "hello world" before "hello", as text commands are matched
		const byLength = Object.entries(all).sort(
			([a], [b]) => b.length - a.length,
		);
		for (const [name, c] of byLength) {
			const args = argsAfter(commandText, name);
			if (args === undefined) continue;
			// the type only: the name is user content
			ctx.count("custom_command", USAGE_KEY[c.type]);
			switch (c.type) {
				case "quotes":
					return runQuoteList(ctx, name, c.pasteId, args);
				case "reply": {
					if (args) return fail(raw("No args."));
					// a broken design falls back to its texts
					const design = storedDesign(c.design);
					// only a reply stored before the panel can be empty (an empty text
					// deletes one there)
					if (!design && !c.text.trim())
						return fail(
							raw(
								`This saved reply has no text. Give it one with **Edit** in ${(await nameCommand(ctx, { slash: "command" })).markdown}.`,
							),
						);
					return reply(
						design
							? designLayout(design, (t) => raw(t))
							: raw(c.text),
					);
				}
				case "panel":
					return await sendPanel(ctx, c.panelName);
				default:
					assertNever(c);
			}
		}
		return undefined;
	},
};

/**
 * The words after `name` if `commandText` is that name (in any case), alone or followed by
 * a space; undefined if it isn't.
 */
function argsAfter(commandText: string, name: string): string | undefined {
	if (!commandText.toLowerCase().startsWith(name.toLowerCase()))
		return undefined;
	const rest = commandText.slice(name.length);
	if (rest !== "" && !/^\s/.test(rest)) return undefined;
	return rest.trim();
}
