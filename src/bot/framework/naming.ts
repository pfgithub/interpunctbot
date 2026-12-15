// How a reply names a command for the surface it answers (plans/ux-style.md S1-S3): a
// slash command mention on slash commands and presses, the text form with the server's
// prefix on text commands, because that member types commands.

import type { Command } from "./command";
import type { Ctx } from "./context";
import { slashMention } from "./markup";
import { raw, Text } from "./message";

/** User text in code style: backticks inside it can't end the code span. */
export function code(text: string): Text {
	const fence = text.includes("`") ? "``" : "`";
	const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
	return raw(fence + pad + text.replace(/\n/g, " ") + pad + fence);
}

/** The server's text command prefix; none outside a server (in DMs). */
export async function loadCommandPrefix(ctx: Ctx): Promise<string> {
	return ctx.guild ? await ctx.guild.settings.loadPrefix() : "";
}

/** The prefix as it goes before a command: one ending in a letter or digit needs a space. */
export function beforeCommand(prefix: string): string {
	return /[\p{L}\p{N}]$/u.test(prefix) ? prefix + " " : prefix;
}

/**
 * Another command, as the reply's reader can use it. `slash` is the slash command's words;
 * `text` is the text form's words (with arguments), undefined for a command with no text
 * form, which gets the mention everywhere.
 */
export async function commandRef(
	ctx: Ctx,
	slash: string,
	text?: string,
): Promise<Text> {
	if (ctx.surface !== "text" || text === undefined)
		return slashMention(slash);
	const prefix = await loadCommandPrefix(ctx);
	return code(beforeCommand(prefix) + text);
}

/** A framework command named as `commandRef` does: its slash form, else its text form. */
export async function refOf(ctx: Ctx, cmd: Command): Promise<Text> {
	const text = cmd.textNames[0];
	if (cmd.slashPath === undefined) {
		const prefix = await loadCommandPrefix(ctx);
		return code(beforeCommand(prefix) + (text ?? cmd.name));
	}
	return await commandRef(ctx, cmd.slashPath.join(" "), text);
}
