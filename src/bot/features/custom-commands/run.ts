// Running a custom command: `ip!<name>` when no command has that name. The first stored
// name the text starts with (as a whole word, in any case) runs: a saved reply replies
// with its text, a quote list with a quote, a panel command posts its panel. Custom
// commands run in servers only.

import { assertNever } from "../../../lib/assert-never";
import { countEvent } from "../../../observability/command-usage";
import {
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
		const lists = await loadCustomCommands(ctx.guild.id);
		for (const [name, c] of Object.entries(lists)) {
			const rest = commandText.slice(name.length);
			if (
				!commandText.toLowerCase().startsWith(name.toLowerCase()) ||
				(rest && rest.trim() === rest)
			)
				continue;
			// the type only: the name is user content
			countEvent("custom_command", USAGE_KEY[c.type], ctx.guild.id);
			const args = rest.trim();
			switch (c.type) {
				case "quotes":
					return runQuoteList(ctx, name, c.pasteId, args);
				case "reply": {
					if (args) return fail(raw("No args."));
					// a broken design falls back to its texts
					const design = storedDesign(c.design);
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
