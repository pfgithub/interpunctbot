// The UX samples' shared pieces (plans/ux-style.md): how a reply names a command for the
// surface it answers, code style for user text, and permission denials that name the
// permission and say what to do. Phase 2 moves what the guide keeps into the framework.

import {
	denial,
	md,
	raw,
	roleDisplay,
	slashMention,
	Text,
	type Ctx,
	type Requires,
} from "../../framework";

/** User text in code style: backticks inside it can't end the code span. */
export function code(text: string): Text {
	const fence = text.includes("`") ? "``" : "`";
	const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
	return raw(fence + pad + text.replace(/\n/g, " ") + pad + fence);
}

/** The prefix as it goes before a command: one ending in a letter or digit needs a space. */
export function beforeCommand(prefix: string): string {
	return /[\p{L}\p{N}]$/u.test(prefix) ? prefix + " " : prefix;
}

/**
 * Another command, as the reply's reader can use it: a slash command mention on slash
 * commands and components; on a text command the text form with the server's prefix,
 * because that user types commands. `text` is the text form's words (with arguments);
 * a command with no text form passes undefined and gets the mention everywhere.
 */
export async function commandRef(
	ctx: Ctx,
	slash: string,
	text?: string,
): Promise<Text> {
	if (ctx.surface !== "text" || text === undefined)
		return slashMention(slash);
	const prefix = ctx.guild ? await ctx.guild.settings.getPrefix() : "";
	return code(beforeCommand(prefix) + text);
}

/**
 * Why `ctx`'s user can't do `what` ("change the prefix"), naming the permission, or
 * undefined if they can. Only the runner checks the samples use.
 */
export async function denied(
	ctx: Ctx,
	req: Requires,
	what: string,
): Promise<Text | undefined> {
	if (!(await denial(ctx, req))) return undefined;
	const perms = req.runner ?? [];
	if (perms.includes("manage_bot")) {
		const { role } = ctx.guild
			? await ctx.guild.settings.getManageBotRole()
			: { role: "" };
		const named =
			role && ctx.guild
				? roleDisplay(ctx.guilds, ctx.guild.id, role)
				: "";
		return named
			? md`You need the **Manage Server** permission or the ${raw(named)} role to ${what}.`
			: md`You need the **Manage Server** permission to ${what}.`;
	}
	if (perms.includes("manage_messages_here"))
		return md`You need the **Manage Messages** permission in this channel to ${what}.`;
	return md`You don't have permission to ${what}.`;
}
