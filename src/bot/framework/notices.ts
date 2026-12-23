// Notices for old command names (notice(), command.ts): what a command typed by an old name
// answers. A command that moved (`moved`: "… has a new home.") or whose feature is gone
// (`retired`: "… isn't a command anymore.") keeps its old name as a notice, so every
// feature's old commands answer in the same words (plans/ux-redo-checklist.md, the rule:
// one way to do each thing). A moved command whose job is in a settings area carries the
// area's Open button, so one press gets there.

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
import { message, type LegacyMessage } from "./message";
import { areaButtonFor } from "./area-button";
import type { Localized } from "./i18n";
import { markdownOf } from "./markup";

/** What a moved command says after "has a new home.": built when it's typed. */
export type MovedTo = (ctx: Ctx) => Promise<Text>;

/**
 * A slash command a rename replaced (Feature.movedSlash): its words, where it went, and the
 * settings area whose Open button goes with it (SettingsArea.id).
 */
export type MovedSlash = { path: string; now: MovedTo; area?: string };

/**
 * An old slash command's words, for Feature.movedSlash: using it, while Discord still offers
 * it, answers privately as `moved()` answers its text form.
 */
export function movedSlash(
	path: string,
	now: MovedTo,
	area?: string,
): MovedSlash {
	return { path, now, ...(area !== undefined && { area }) };
}

/**
 * What a moved command answers: "`old` has a new home. `now`", `old` as it was typed, with
 * the Open button of `area` (a SettingsArea id) in a server.
 */
export async function movedNotice(
	ctx: Ctx,
	old: string,
	now: MovedTo,
	area?: string,
): Promise<LegacyMessage> {
	const open = areaButtonFor(ctx, area);
	return message(
		// eslint-disable-next-line local/no-unlocalized-text -- the old name as typed, in a code span
		ctx.t.framework.notices.moved(raw(`\`${old}\``), await now(ctx)),
		open ? [[open]] : undefined,
	);
}

/** A call to `cmd` as the reader types it (callOf), as markdown. */
export async function callMarkdown(
	ctx: Ctx,
	cmd: Command,
	args?: CallArgs,
): Promise<string> {
	return markdownOf(await callOf(ctx, cmd, args));
}

/**
 * Where the commands a panel replaced went: "`what` in one place now: /cmd`after`", with
 * /cmd as the reader types it (callOf, or nameCommand for its forms). `after` is markdown,
 * like ", then **Add a rank**." and ends the sentence.
 */
export function inOnePlace(
	what: Localized<Text>,
	cmd: Command | CommandForms,
	after: Localized<Text>,
): MovedTo {
	return async (ctx) => {
		const call =
			"textNames" in cmd
				? await callOf(ctx, cmd)
				: await nameCommand(ctx, cmd);
		return ctx.t.framework.notices.inOnePlace(
			what(ctx.t),
			call,
			after(ctx.t),
		);
	};
}

/**
 * An old command that a redesign replaced: typing it says, kindly, what to use now (it
 * didn't go away, it moved), whatever was typed after it, with the Open button of `area`
 * (the SettingsArea id where its job is now, if it's one). Text only: the new command is a
 * slash command of the same first word, so typing the old slash name finds it.
 */
export function moved(oldName: string, now: MovedTo, area?: string): Command {
	return notice(
		oldName.toLowerCase(),
		async (ctx) => {
			const typed = typedCommand(await loadCommandPrefix(ctx), oldName);
			return reply(await movedNotice(ctx, typed, now, area));
		},
		area,
	);
}

/**
 * An old command whose feature is gone on purpose: typing it says, in the same words for
 * every such command, that it isn't one anymore and what to do instead (`instead`,
 * built when it's typed), whatever was typed after it.
 */
export function retired(oldName: string, instead: MovedTo): Command {
	return notice(oldName.toLowerCase(), async (ctx) => {
		const typed = typedCommand(await loadCommandPrefix(ctx), oldName);
		const then = await instead(ctx);
		return reply(
			// eslint-disable-next-line local/no-unlocalized-text -- the old name as typed, in a code span
			ctx.t.framework.notices.retired(raw(`\`${typed}\``), then),
		);
	});
}
