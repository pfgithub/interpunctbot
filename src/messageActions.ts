// The right-click menu: one message context-menu command ("interpunct") that
// answers privately with a button for each action that applies to that message
// and that user. A new right-click feature is one more registerMessageAction().
//
// Discord shows a message command on every message (it can't be limited to the
// bot's own), so there's exactly one, and the menu only offers what applies.
// Modals can't hold buttons, so the menu is a message; its buttons open a modal
// or act. Each action re-checks its permissions when its button is pressed.

import type * as discord from "discord.js";
import * as d from "discord-api-types/v10";
import type Info from "./Info";
import { ginteractionhandler } from "./NewRouter";

/** The message context-menu command's name (shown under Apps when right-clicking a message). */
export const MESSAGE_MENU_NAME = "interpunct";

export type MessageAction = {
	/** In the button's custom_id; letters only. */
	id: string;
	label: string;
	/** Offer it in the menu? A quiet check: no replies. */
	offer(info: Info, message: discord.Message): boolean | Promise<boolean>;
	/** Its button was pressed: check again (and say why not), then act: open a modal or reply. */
	run(info: Info, message: discord.Message): Promise<void>;
};

const actions: MessageAction[] = [];

export function registerMessageAction(action: MessageAction): void {
	if (!/^[a-z]+$/.test(action.id))
		throw new Error(
			"message action ids are lowercase letters: " + action.id,
		);
	if (actions.some((a) => a.id === action.id))
		throw new Error("duplicate message action " + action.id);
	actions.push(action);
}

/** The message a menu button or the context menu points at, fetched fresh. */
async function fetchMessage(
	info: Info,
	channel_id: string,
	message_id: string,
): Promise<discord.Message | undefined> {
	const channel = info.message.client.channels.cache.get(channel_id);
	if (!channel || !("messages" in channel)) return undefined;
	try {
		return await channel.messages.fetch({
			message: message_id,
			force: true,
		});
	} catch {
		// deleted, or the bot can't see it: the callers say they can't find it
		return undefined;
	}
}

/** The context-menu command: reply privately with the actions that apply. */
export async function showMessageMenu(
	info: Info,
	target: d.APIMessage,
): Promise<void> {
	const message = await fetchMessage(info, target.channel_id, target.id);
	if (!message) return await info.error("I can't find that message.");
	const offered: MessageAction[] = [];
	for (const action of actions) {
		if (await action.offer(info, message)) offered.push(action);
	}
	if (!offered.length) {
		await info.raw_interaction!.replyHiddenHideCommand(
			"There's nothing I can do with this message.",
		);
		return;
	}
	const buttons: d.APIButtonComponentWithCustomId[] = offered.map(
		(action) => ({
			type: d.ComponentType.Button,
			style: d.ButtonStyle.Secondary,
			label: action.label,
			custom_id:
				"MSGACT|" +
				action.id +
				"|" +
				message.channel.id +
				"|" +
				message.id,
		}),
	);
	const rows: d.APIActionRowComponent<d.APIComponentInMessageActionRow>[] =
		[];
	for (let i = 0; i < buttons.length; i += 5)
		rows.push({
			type: d.ComponentType.ActionRow,
			components: buttons.slice(i, i + 5),
		});
	await info.raw_interaction!.replyHiddenHideCommand(
		"What do you want to do with " + message.url + "?",
		rows,
	);
}

ginteractionhandler["MSGACT"] = {
	async handle(info, custom_id) {
		const [, id, channel_id, message_id] = custom_id.split("|");
		const action = actions.find((a) => a.id === id);
		if (!action)
			return await info.error("That action is no longer available.");
		const message =
			channel_id && message_id
				? await fetchMessage(info, channel_id, message_id)
				: undefined;
		if (!message)
			return await info.error("I can't find that message any more.");
		await action.run(info, message);
	},
};
