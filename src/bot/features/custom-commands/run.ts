// Running a custom command: `ip!<name>` when no command has that name. The longest stored
// name the text starts with (as a whole word, in any case) runs: a saved reply posts its
// text (an answer to the message the command replies to, if it's one), a quote list a
// quote, a panel command its panel. Custom commands run in servers only.

import { assertNever } from "../../../lib/assert-never";
import {
	type Ctx,
	designLayout,
	code,
	fail,
	callOf,
	reply,
	userMarkdown,
	type Response,
	storedDesign,
	type TextFallback,
	typedCommand,
} from "../../framework";
import { answerView } from "./message-menu";
import { savedRepliesCommand } from "./panel";
import { sendPanel } from "../panels/send";
import { runQuoteList } from "./quote-lists";
import { commandsOf, loadCustomCommands, type CustomCommand } from "./storage";

/**
 * The usage key of each type. The stored usage keys are the types' earlier names, so the
 * counts go on in the same series.
 */
const USAGE_KEY: Record<CustomCommand["type"], string> = {
	reply: "command",
	quotes: "list",
	panel: "sendpanel",
};

/** Counts a run of `c` by its type only: the name is user content. */
export function countRun(ctx: Ctx, c: CustomCommand): void {
	ctx.count("custom_command", USAGE_KEY[c.type]);
}

export const runCustomCommand: TextFallback = {
	usageName: "custom_command",
	async run(ctx, commandText) {
		if (!ctx.guild) return undefined;
		const all = await loadCustomCommands(ctx.guild.id);
		// "hello world" before "hello", as text commands are matched
		const byLength = commandsOf(all).sort(
			([a], [b]) => b.length - a.length,
		);
		for (const [name, c] of byLength) {
			const args = argsAfter(commandText, name);
			if (args === undefined) continue;
			countRun(ctx, c);
			switch (c.type) {
				case "quotes":
					return runQuoteList(
						ctx,
						name,
						c.pasteId,
						args,
						typedCommand(
							(await ctx.guild.settings.loadPrefix()) ?? "",
							name,
						),
					);
				case "reply":
					return await runReply(ctx, name, c, args);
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
 * A saved reply, typed (or by /reply, reply.ts): its text as the server wrote it, as a reply
 * to the typed command (no "@member," before it, no ping). Typed as a reply to someone's message, it answers that
 * message instead, as Answer with a saved reply does: a reply that notifies its author,
 * with who answered under it.
 */
export async function runReply(
	ctx: Ctx,
	name: string,
	c: Extract<CustomCommand, { type: "reply" }>,
	args: string,
): Promise<Response> {
	const prefix = (await ctx.guild?.settings.loadPrefix()) ?? "";
	const typed = code(typedCommand(prefix, name));
	if (args) return fail(ctx.t.customCommands.run.takesNothing(typed));
	// a broken design falls back to its texts
	const design = storedDesign(c.design);
	// only a reply stored before the panel can be empty (an empty text deletes one there)
	if (!design && !c.text.trim())
		return fail(
			ctx.t.customCommands.run.noText(
				await callOf(ctx, savedRepliesCommand),
			),
		);
	const question = await questionOf(ctx);
	if (question)
		return reply(
			answerView(
				ctx.guildT,
				{ name, text: c.text, design },
				{ prefix, by: ctx.user.id, question },
			),
			{ asIs: true },
		);
	return reply(
		design ? designLayout(design, userMarkdown) : userMarkdown(c.text),
		{
			asIs: true,
		},
	);
}

/**
 * The message the typed command replies to, when it's someone else's (a reply to the bot,
 * or to yourself, is answered as if it weren't one).
 */
async function questionOf(ctx: Ctx): Promise<string | undefined> {
	const to = ctx.textMessage?.replyingTo;
	if (!to) return undefined;
	const m = await ctx.discord.fetchMessage(ctx.channelId, to);
	if (!m || m.authorId === ctx.user.id || m.authorId === ctx.guilds.botUserId)
		return undefined;
	return m.id;
}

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
