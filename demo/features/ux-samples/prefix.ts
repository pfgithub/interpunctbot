// Sample: `set prefix` in the new style (plans/ux-style.md). A setting with an error
// path: the denial names the permission, asking for the current prefix is information
// (not an error), and the success says the new state and what to try next.

import {
	denial,
	fail,
	markup,
	reply,
	slashMention,
	type Command,
	type GuildCtx,
	type InServer,
} from "../../../src/bot/framework";
import { savePrefix } from "../../../src/bot/features/settings/storage";
import { code, typedCommand } from "../../../src/bot/framework/naming";

const manageServer: InServer = { guild: true, runner: ["manage_server"] };

async function run(ctx: GuildCtx, args: { [name: string]: unknown }) {
	const no = await denial(ctx, manageServer, "change the prefix");
	if (no) return fail(no);
	const guild = ctx.guild; // requires.guild
	const newPrefix = typeof args.to === "string" ? args.to.trim() : "";
	const visibility = ctx.surface === "text" ? "public" : "private";
	if (!newPrefix) {
		// text only: the slash option is required
		const current = await guild.settings.loadPrefix();
		const example = typedCommand(current, "set prefix !");
		return reply(
			markup`The prefix for text commands on this server is ${code(current)}. To change it, type ${code(typedCommand(current, "set prefix"))} and the new prefix, for example ${code(example)}.`,
			{ visibility },
		);
	}
	await savePrefix(guild.id, newPrefix);
	const tryIt = code(typedCommand(newPrefix, "help"));
	return reply(
		ctx.surface === "text"
			? markup`The prefix is now ${code(newPrefix)}. Try it: ${tryIt}`
			: markup`The prefix for text commands is now ${code(newPrefix)}. Try it: ${tryIt}\nSlash commands like ${slashMention("help")} don't use a prefix.`,
		{ tone: "success", visibility },
	);
}

/** `set prefix` with the sample's answers; its name, arguments and docs stay. */
export function prefixSample(original: Command): Command {
	return {
		...original,
		requires: { guild: true },
		textRequires: { guild: true },
		run,
	};
}
