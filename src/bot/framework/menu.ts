// Context menu commands: right-click (or long-press) a message or a member, then Apps.
// Features declare them (`messageCommand`, `userCommand`); each is registered with Discord
// as a command of its own and answers directly (a form, a private reply). Discord shows a
// message command on every message, so each is registered for the members its
// `requires.runner` permissions let use it (default_member_permissions, as slash commands
// are), and its handler answers privately with why when it doesn't apply to that message.
//
// Menus already posted in chat have buttons `MSGACT|<oldId>|<channel>|<message>[|<choice>]`:
// a press runs the message command with that `oldId` on the message, fetched again.

import type { ChannelId, MessageId, UserId } from "../../lib/snowflake";
import * as d from "discord-api-types/v10";
import type { Ctx, CtxFor, FetchedMessage } from "./context";
import { fail, type Response } from "./response";
import type { Requires } from "./requires";

/** The old menu buttons' custom_id prefix; no route may take it. */
export const MESSAGE_ACTION_PREFIX = "MSGACT";
/** characters in a context menu command's name */
const MAX_NAME = 32;

/** The member right-clicked, as the interaction resolved them. */
export type TargetUser = { id: UserId; bot: boolean };

type ContextDef<T, R extends Requires> = {
	/**
	 * as Discord shows it under Apps, and how the bot knows it: a command's name, like a
	 * slash command's
	 */
	name: string;
	/**
	 * checked before `run`, as a command's are; `runner` also hides it from members without
	 * those permissions, and `guild` offers it only in servers
	 */
	requires?: R;
	run(ctx: CtxFor<R>, target: T): Response | Promise<Response>;
};

export type MessageCommand = {
	name: string;
	requires: Requires;
	run(ctx: Ctx, message: FetchedMessage): Response | Promise<Response>;
	/** its button's id in the old menus (lowercase letters) */
	oldId?: string;
	/** an old menu's button for one of its choices (`…|<message>|<choice>`) */
	runChoice?(
		ctx: Ctx,
		message: FetchedMessage,
		choice: string,
	): Response | Promise<Response>;
};

export type UserCommand = {
	name: string;
	requires: Requires;
	run(ctx: Ctx, user: TargetUser): Response | Promise<Response>;
};

function checkName(name: string): void {
	if (!name || name.length > MAX_NAME)
		throw new Error(
			`a context menu command's name is 1 to ${MAX_NAME} characters: ${name}`,
		);
}

export function messageCommand<const R extends Requires = Requires>(
	def: ContextDef<FetchedMessage, R> & {
		oldId?: string;
		runChoice?(
			ctx: CtxFor<R>,
			message: FetchedMessage,
			choice: string,
		): Response | Promise<Response>;
	},
): MessageCommand {
	checkName(def.name);
	if (def.oldId !== undefined && !/^[a-z]+$/.test(def.oldId))
		throw new Error("old menu ids are lowercase letters: " + def.oldId);
	// the ctx is a GuildCtx once `requires.guild` has been checked (as a command's is)
	return {
		name: def.name,
		requires: def.requires ?? {},
		run: (ctx, m) => def.run(ctx as CtxFor<R>, m),
		...(def.oldId !== undefined && { oldId: def.oldId }),
		...(def.runChoice && {
			runChoice: (ctx: Ctx, m: FetchedMessage, choice: string) =>
				def.runChoice!(ctx as CtxFor<R>, m, choice),
		}),
	};
}

export function userCommand<const R extends Requires = Requires>(
	def: ContextDef<TargetUser, R>,
): UserCommand {
	checkName(def.name);
	return {
		name: def.name,
		requires: def.requires ?? {},
		run: (ctx, user) => def.run(ctx as CtxFor<R>, user),
	};
}

/** A context menu command's registration (src/bot/slash-sync.ts syncs it with the slash commands). */
export type ContextMenuPayload = {
	type: d.ApplicationCommandType.Message | d.ApplicationCommandType.User;
	name: string;
	description: "";
	/** the permissions a member needs to see it, as a bit string; null: everyone */
	default_member_permissions: string | null;
	contexts?: d.InteractionContextType[];
};

export function contextMenuPayload(
	type: ContextMenuPayload["type"],
	cmd: MessageCommand | UserCommand,
	seenBy: (requires: Requires) => string | null,
): ContextMenuPayload {
	return {
		type,
		name: cmd.name,
		description: "",
		default_member_permissions: seenBy(cmd.requires),
		...(cmd.requires.guild && {
			contexts: [d.InteractionContextType.Guild],
		}),
	};
}

/** The message's link (Copy Message Link), in the ctx's guild or a DM. */
export function messageUrl(ctx: Ctx, m: FetchedMessage): string {
	return `https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${m.channelId}/${m.id}`;
}

/**
 * An old menu's button was pressed: `parts` are its custom_id's after the prefix. Runs the
 * command it stands for on the message, fetched again; `check` checks the command's
 * requirements first (undefined: allowed).
 */
export async function runOldMenuButton(
	commands: ReadonlyMap<string, MessageCommand>,
	ctx: Ctx,
	[id, channelId, messageId, choice]: string[],
	check: (cmd: MessageCommand) => Promise<Response | undefined>,
): Promise<Response> {
	const cmd = id === undefined ? undefined : commands.get(id);
	if (!cmd) return fail(ctx.t.framework.menu.actionGone);
	const target =
		channelId && messageId
			? // the ids the bot put in its own custom_id
				await ctx.discord.fetchMessage(
					channelId as ChannelId,
					messageId as MessageId,
				)
			: undefined;
	if (!target) return fail(ctx.t.framework.menu.messageGoneNow);
	const denied = await check(cmd);
	if (denied) return denied;
	return choice !== undefined && cmd.runChoice
		? await cmd.runChoice(ctx, target, choice)
		: await cmd.run(ctx, target);
}
