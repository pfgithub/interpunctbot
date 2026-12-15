// Running a custom command: `ip!<name>` when no command has that name. The first stored
// name the text starts with (as a whole word, in any case) runs: a text command replies
// with its text, a quote list with a quote, a panel command posts its panel. Custom
// commands run in servers only.

import { assertNever } from "../../../lib/errors";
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
import { loadCustomCommands } from "./storage";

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
			countEvent("custom_command", c.type, ctx.guild.id);
			const args = rest.trim();
			switch (c.type) {
				case "list":
					return runQuoteList(ctx, name, c.pastebin, args);
				case "command": {
					if (args) return fail(raw("No args."));
					// a broken design falls back to its texts
					const design = storedDesign(c.design);
					return reply(
						design
							? designLayout(design, (t) => raw(t))
							: raw(c.text),
					);
				}
				case "sendpanel":
					return await sendPanel(ctx, c.guild_command_name);
				default:
					assertNever(c);
			}
		}
		return undefined;
	},
};
