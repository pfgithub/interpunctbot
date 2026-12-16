// The message context menu. Discord shows a message command on every message (it can't be
// limited to the bot's own), so the bot has exactly one, "interpunct" (right-click a
// message, Apps → interpunct). It answers privately with a button for each action that
// applies to that message and that user; features declare the actions
// (`messageAction`). Modals can't hold buttons, so the menu is a message; a button
// (`MSGACT|<action>|<channel>|<message>`) runs its action, which checks its permissions
// again and answers: a modal, a reply. An action can also put its choices in the menu as
// buttons of their own (`choices`, like a rank to give), so the most common thing takes
// one press there instead of a second panel (`…|<message>|<choice>`).

import type { ChannelId, MessageId } from "../../lib/snowflake";
import { ApplicationCommandType } from "discord-api-types/v10";
import type { Ctx, FetchedMessage } from "./context";
import { button, message, type Button } from "./message";
import { raw } from "./markup";
import { localize, type LocalizedPlain, type PlainLike } from "./i18n";
import { fail, reply, type Response } from "./response";
import { MAX_ROWS, MAX_ROW_BUTTONS } from "./limits";

/** The message command's name, as Discord shows it under Apps. */
export const MESSAGE_MENU_NAME = "interpunct";
/** The menu buttons' custom_id prefix; no route may take it. */
export const MESSAGE_ACTION_PREFIX = "MSGACT";

export type MessageAction = {
	/** in the button's custom_id; lowercase letters */
	id: string;
	label: LocalizedPlain;
	/** Offer it in the menu? A quiet check: no answer. */
	offer(ctx: Ctx, message: FetchedMessage): boolean | Promise<boolean>;
	/**
	 * Its button (no choice) or one of its choices was pressed: check again (and say why
	 * not), then answer.
	 */
	run(
		ctx: Ctx,
		message: FetchedMessage,
		choice?: string,
	): Response | Promise<Response>;
	/**
	 * Choices the menu shows as buttons of their own, after the actions' row (at most
	 * MAX_CHOICES across the actions; more are left out). Its own button shows too when
	 * `offer` says so.
	 */
	choices?(
		ctx: Ctx,
		message: FetchedMessage,
	): MessageActionChoice[] | Promise<MessageActionChoice[]>;
};

type MessageActionChoice = {
	label: PlainLike;
	/** in the custom_id: no `|` */
	value: string;
	emoji?: string;
	disabled?: boolean;
};

/** `buttons` in rows, as many to a row as fit. */
function inRows(buttons: Button<never>[]): Button<never>[][] {
	const rows: Button<never>[][] = [];
	for (let i = 0; i < buttons.length; i += MAX_ROW_BUTTONS)
		rows.push(buttons.slice(i, i + MAX_ROW_BUTTONS));
	return rows;
}

/** Choice buttons in the menu: 3 full rows, under the actions' row. */
export const MAX_CHOICES = 3 * MAX_ROW_BUTTONS;

export function messageAction(def: MessageAction): MessageAction {
	if (!/^[a-z]+$/.test(def.id))
		throw new Error("message action ids are lowercase letters: " + def.id);
	return def;
}

/** The menu's registration (src/bot/slash-sync.ts syncs it with the slash commands). */
export type MessageCommandPayload = {
	type: ApplicationCommandType.Message;
	description: "";
	default_member_permissions: null;
};

export function messageCommandPayload(): MessageCommandPayload {
	return {
		type: ApplicationCommandType.Message,
		description: "",
		default_member_permissions: null,
	};
}

/** The message's link (Copy Message Link), in the ctx's guild or a DM. */
export function messageUrl(ctx: Ctx, m: FetchedMessage): string {
	return `https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${m.channelId}/${m.id}`;
}

/** The menu for the message right-clicked: the actions that apply, as buttons. */
export async function showMessageMenu(
	actions: Iterable<MessageAction>,
	ctx: Ctx,
	channelId: ChannelId,
	messageId: MessageId,
): Promise<Response> {
	const target = await ctx.discord.fetchMessage(channelId, messageId);
	if (!target) return fail("I can't find that message.");
	const buttons: Button<never>[] = [];
	const choices: Button<never>[] = [];
	const id = (action: MessageAction, ...more: string[]) =>
		[
			MESSAGE_ACTION_PREFIX,
			action.id,
			target.channelId,
			target.id,
			...more,
		].join("|");
	for (const action of actions) {
		if (await action.offer(ctx, target))
			buttons.push(
				button({
					label: localize(action.label, ctx.t),
					customId: id(action),
				}),
			);
		for (const c of (await action.choices?.(ctx, target)) ?? [])
			choices.push(
				button({
					label: c.label,
					...(c.emoji ? { emoji: c.emoji } : {}),
					...(c.disabled ? { disabled: true } : {}),
					customId: id(action, c.value),
				}),
			);
	}
	if (!buttons.length && !choices.length)
		return reply("There's nothing I can do with this message.", {
			visibility: "private",
		});
	// a message holds MAX_ROWS rows: the actions first, then the choices; what doesn't fit is left out
	const rows = [
		...inRows(buttons),
		...inRows(choices.slice(0, MAX_CHOICES)),
	].slice(0, MAX_ROWS);
	return reply(
		message(
			raw("What do you want to do with " + messageUrl(ctx, target) + "?"),
			rows,
		),
		{ visibility: "private" },
	);
}

/** A menu button was pressed: `parts` are its custom_id's after the prefix. */
export async function runMessageAction(
	actions: ReadonlyMap<string, MessageAction>,
	ctx: Ctx,
	[id, channelId, messageId, choice]: string[],
): Promise<Response> {
	const action = id === undefined ? undefined : actions.get(id);
	if (!action) return fail("That action is no longer available.");
	const target =
		channelId && messageId
			? // the ids the bot put in its own custom_id
				await ctx.discord.fetchMessage(
					channelId as ChannelId,
					messageId as MessageId,
				)
			: undefined;
	if (!target) return fail("I can't find that message any more.");
	return await action.run(ctx, target, choice);
}
