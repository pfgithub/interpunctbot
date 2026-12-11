// The message context menu. Discord shows a message command on every message (it can't be
// limited to the bot's own), so the bot has exactly one, "interpunct" (right-click a
// message, Apps → interpunct). It answers privately with a button for each action that
// applies to that message and that user; features declare the actions
// (`messageAction`). Modals can't hold buttons, so the menu is a message; a button
// (`MSGACT|<action>|<channel>|<message>`) runs its action, which checks its permissions
// again and answers: a modal, a reply.

import type { Ctx, FetchedMessage } from "./context";
import { button, message, raw, type Button } from "./message";
import { fail, reply, type Response } from "./response";

/** The message command's name, as Discord shows it under Apps. */
export const MESSAGE_MENU_NAME = "interpunct";
/** The menu buttons' custom_id prefix; no route may take it. */
export const MESSAGE_ACTION_PREFIX = "MSGACT";

export type MessageAction = {
	/** in the button's custom_id; lowercase letters */
	id: string;
	label: string;
	/** Offer it in the menu? A quiet check: no answer. */
	offer(ctx: Ctx, message: FetchedMessage): boolean | Promise<boolean>;
	/** Its button was pressed: check again (and say why not), then answer. */
	run(ctx: Ctx, message: FetchedMessage): Response | Promise<Response>;
};

export function messageAction(def: MessageAction): MessageAction {
	if (!/^[a-z]+$/.test(def.id))
		throw new Error("message action ids are lowercase letters: " + def.id);
	return def;
}

/** The menu's registration (SlashCommandManager.ts syncs it with the slash commands). */
export type MessageCommandPayload = {
	type: 3; // discord-api-types ApplicationCommandType.Message
	description: "";
	default_member_permissions: null;
};

export function messageCommandPayload(): MessageCommandPayload {
	return { type: 3, description: "", default_member_permissions: null };
}

/** The message's link (Copy Message Link), in the ctx's guild or a DM. */
export function messageUrl(ctx: Ctx, m: FetchedMessage): string {
	return `https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${m.channelId}/${m.id}`;
}

/** The menu for the message right-clicked: the actions that apply, as buttons. */
export async function showMessageMenu(
	actions: Iterable<MessageAction>,
	ctx: Ctx,
	channelId: string,
	messageId: string,
): Promise<Response> {
	const target = await ctx.discord.fetchMessage(channelId, messageId);
	if (!target) return fail("I can't find that message.");
	const buttons: Button<never>[] = [];
	for (const action of actions)
		if (await action.offer(ctx, target))
			buttons.push(
				button({
					label: action.label,
					customId: [
						MESSAGE_ACTION_PREFIX,
						action.id,
						target.channelId,
						target.id,
					].join("|"),
				}),
			);
	if (!buttons.length)
		return reply("There's nothing I can do with this message.", {
			visibility: "private",
		});
	const rows: Button<never>[][] = [];
	for (let i = 0; i < buttons.length; i += 5)
		rows.push(buttons.slice(i, i + 5));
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
	[id, channelId, messageId]: string[],
): Promise<Response> {
	const action = id === undefined ? undefined : actions.get(id);
	if (!action) return fail("That action is no longer available.");
	const target =
		channelId && messageId
			? await ctx.discord.fetchMessage(channelId, messageId)
			: undefined;
	if (!target) return fail("I can't find that message any more.");
	return await action.run(ctx, target);
}
