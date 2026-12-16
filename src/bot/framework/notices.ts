// Notices for old command names (notice(), command.ts): what a command typed by an old name
// answers. A command that moved (`moved`: "… has a new home.") or whose feature is gone
// (`retired`: "… isn't a command anymore.") keeps its old name as a notice, so every
// feature's old commands answer in the same words (plans/ux-redo-checklist.md, the rule:
// one way to do each thing).

import { notice, type Command } from "./command";
import type { Ctx } from "./context";
import { raw, type Text } from "./markup";
import {
	callOf,
	loadCommandPrefix,
	nameCommand,
	typedCommand,
	type CallArgs,
	type CommandForms,
} from "./naming";
import { reply } from "./response";
import type { Legacy, Localized } from "./i18n";

/** What a moved command says after "has a new home.": built when it's typed. */
export type MovedTo = (ctx: Ctx) => Promise<Text>;

/** A call to `cmd` as the reader types it (callOf), as markdown. */
export async function callMarkdown(
	ctx: Ctx,
	cmd: Command,
	args?: CallArgs,
): Promise<string> {
	return (await callOf(ctx, cmd, args)).markdown;
}

/**
 * Where the commands a panel replaced went: "`what` in one place now: /cmd`after`", with
 * /cmd as the reader types it (callOf, or nameCommand for its forms). `after` is markdown,
 * like ", then **Add a rank**." and ends the sentence.
 */
export function inOnePlace(
	what: Localized<Text> | Legacy,
	cmd: Command | CommandForms,
	after: Localized<Text> | Legacy,
): MovedTo {
	return async (ctx) => {
		const call =
			"textNames" in cmd
				? await callOf(ctx, cmd)
				: await nameCommand(ctx, cmd);
		const asText = (v: Localized<Text> | Legacy) =>
			// eslint-disable-next-line local/no-unlocalized-text -- a Legacy string is markdown, as it was
			typeof v === "string" ? raw(v) : v(ctx.t);
		return ctx.t.framework.notices.inOnePlace(
			asText(what),
			call,
			asText(after),
		);
	};
}

/**
 * An old command that a redesign replaced: typing it says, kindly, what to use now (it
 * didn't go away, it moved), whatever was typed after it. Text only: the new command is a
 * slash command of the same first word, so typing the old slash name finds it.
 */
export function moved(oldName: string, now: MovedTo): Command {
	return notice(oldName.toLowerCase(), async (ctx) => {
		const typed = typedCommand(await loadCommandPrefix(ctx), oldName);
		return reply(
			// eslint-disable-next-line local/no-unlocalized-text -- the old name as typed, in a code span
			ctx.t.framework.notices.moved(raw(`\`${typed}\``), await now(ctx)),
		);
	});
}

/**
 * An old command whose feature is gone on purpose: typing it says, in the same words for
 * every such command, that it isn't one any more and what to do instead (`instead`, a
 * sentence or more of markdown, or built when it's typed), whatever was typed after it.
 */
export function retired(oldName: string, instead: Legacy | MovedTo): Command {
	return notice(oldName.toLowerCase(), async (ctx) => {
		const typed = typedCommand(await loadCommandPrefix(ctx), oldName);
		const then =
			// eslint-disable-next-line local/no-unlocalized-text -- a Legacy string is markdown, as it was
			typeof instead === "string" ? raw(instead) : await instead(ctx);
		return reply(
			// eslint-disable-next-line local/no-unlocalized-text -- the old name as typed, in a code span
			ctx.t.framework.notices.retired(raw(`\`${typed}\``), then),
		);
	});
}
