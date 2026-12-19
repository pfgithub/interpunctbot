// /reply: a saved reply or quote list by its slash command, for members who don't type
// text commands. With a name it answers in the channel as typing `<prefix><name>` does
// (run.ts); without one it lists them, privately. A panel command (role buttons saved by
// the old editor) isn't offered: it's still typed.

import {
	arg,
	callOf,
	code,
	command,
	fail,
	reply,
	typedCommand,
	userPlain,
	type Choice,
	type Command,
	type Ctx,
} from "../../framework";
import { ownGet } from "../../../lib/safekeys";
import { MAX_CHOICE_TEXT } from "../../framework/limits";
import { savedRepliesCommand } from "./panel";
import { runQuoteList } from "./quote-lists";
import { countRun, runReply } from "./run";
import { commandsOf, loadCustomCommands } from "./storage";
import { allCommands } from "./texts";

/**
 * The names of the saved replies and quote lists that have what was typed, those that start
 * with it first.
 */
async function suggestNames(typed: string, ctx: Ctx): Promise<Choice[]> {
	if (!ctx.guild) return [];
	const lower = typed.toLowerCase().trim();
	const names = commandsOf(await loadCustomCommands(ctx.guild.id))
		.flatMap(([name, c]) => (c.type === "panel" ? [] : [name]))
		// a choice's value is at most 100 characters: a longer name is typed
		.filter((n) => n.length <= MAX_CHOICE_TEXT && n.includes(lower))
		.sort(
			(a, b) =>
				Number(!a.startsWith(lower)) - Number(!b.startsWith(lower)) ||
				a.localeCompare(b),
		);
	return names.map((n) => ({ name: userPlain(n), value: n }));
}

export const replyCommand: Command = command({
	name: "reply",
	// in text, the saved reply's own name is the command
	text: false,
	docs: {
		path: "/help/customcommands/reply",
		args: {
			name: { optional: true },
			words: { optional: true },
		},
		description: (t) => t.customCommands.reply.description,
		extendedDescription: (t) => t.customCommands.reply.extendedDescription,
		examples: (t) => t.customCommands.reply.examples,
	},
	args: {
		name: arg.optional(
			arg.words({
				description: (t) => t.customCommands.reply.nameArg,
				autocomplete: suggestNames,
			}),
		),
		words: arg.optional(
			arg.words({ description: (t) => t.customCommands.reply.wordsArg }),
		),
	},
	requires: { guild: true },
	async run(ctx, { name, words = "" }) {
		const prefix = await ctx.guild.settings.loadPrefix();
		const typed = (n: string) => typedCommand(prefix, n);
		if (name === undefined || !name.trim()) {
			const all = await loadCustomCommands(ctx.guild.id);
			return reply(
				allCommands(
					ctx.t,
					all,
					(n) => code(typed(n)),
					await callOf(ctx, savedRepliesCommand),
				),
				{ visibility: "private" },
			);
		}
		const key = name.trim().toLowerCase();
		const all = await loadCustomCommands(ctx.guild.id);
		const found = ownGet(all, key);
		if (!found || found.type === "draft")
			return fail(
				ctx.t.customCommands.reply.noSuch(
					code(name.trim()),
					await callOf(ctx, replyCommand),
				),
			);
		if (found.type === "panel")
			return fail(ctx.t.customCommands.reply.typedOnly(code(typed(key))));
		countRun(ctx, found);
		return found.type === "quotes"
			? runQuoteList(ctx, key, found.pasteId, words, typed(key))
			: await runReply(ctx, key, found, words.trim());
	},
});
