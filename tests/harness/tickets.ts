// Tickets from a test: the Open a ticket button, posted the way a server posts it (the
// /ticket panel's Post the button), opening a ticket with it or with the invitation's
// reaction, and the stored ticket settings.

import { findButton, type Component } from "../../demo/flow/view";
import { dbJson, type BotProcess } from "./bot";
import type {
	FakeChannel,
	FakeDiscord,
	FakeGuild,
	FakeMessage,
	FakeUser,
	RecordedCall,
} from "./fake-discord";
import { Panel } from "./panels";

const CREATE_CHANNEL = "POST /guilds/:guild_id/channels";
const PUT_REACTION =
	"PUT /channels/:channel_id/messages/:message_id/reactions/:emoji/@me";

/** The ticket settings stored for the guild (src/bot/features/tickets/storage.ts), if any. */
export async function storedTicketSettings(
	bot: BotProcess,
	guildId: string,
): Promise<any> {
	const [row] = await bot.query<{ ticket: unknown }>(
		"select ticket from guilds where id = ?",
		[guildId],
	);
	return row?.ticket == null ? undefined : dbJson(row.ticket);
}

/**
 * `user` reacts 📬 on the invitation message: their new ticket's channel once its header
 * has the 📬 too, the channel's creation and the header's send as the bot made them, and
 * the mark() before the reaction.
 */
export async function reactForTicket(
	discord: FakeDiscord,
	guild: FakeGuild,
	invitation: FakeMessage,
	user: FakeUser,
): Promise<{
	start: number;
	created: RecordedCall;
	channel: FakeChannel;
	header: FakeMessage;
	headerCall: RecordedCall;
}> {
	const start = discord.mark();
	discord.userReacts(invitation, user, "📬");
	const created = await discord.waitForCall(
		(c) => c.route === CREATE_CHANNEL,
		{ after: start },
	);
	const channel = discord.channelNamed(guild, "ticket-" + user.id);
	if (!channel) throw new Error("no ticket was opened");
	const headerCall = await discord.waitForBotMessage(channel, {
		after: start,
	});
	await discord.waitForCall(
		(c) =>
			c.route === PUT_REACTION &&
			c.params.channel_id === channel.id &&
			c.params.emoji === "📬",
		{ after: start },
	);
	return {
		start,
		created,
		channel,
		header: discord.botMessagesIn(channel)[0]!,
		headerCall,
	};
}

/**
 * `user` opens the ticket panel (`ip!ticket`) in `channel` and posts the button there with
 * the panel's text and this label. Tickets need a category for the panel to post it.
 */
export async function postTicketButton(
	discord: FakeDiscord,
	channel: FakeChannel,
	user: FakeUser,
	label = "Open a ticket",
): Promise<{ panel: Panel; button: FakeMessage; customId: string }> {
	const panel = await Panel.open(discord, channel, user, "ip!ticket");
	await panel.press("Post the button");
	await panel.submit({ Channel: [channel.id], Button: label });
	const button = discord.botMessagesIn(channel).at(-1)!;
	const b = findButton(
		{ components: button.components as Component[] },
		label,
	);
	if (!b?.custom_id) throw new Error("the panel posted no button");
	return { panel, button, customId: b.custom_id };
}

/**
 * `user` sets tickets up in the panel (`ip!ticket` in `channel`): chooses `category`, then
 * posts the button in `channel`.
 */
export async function setUpTickets(
	discord: FakeDiscord,
	channel: FakeChannel,
	user: FakeUser,
	category: FakeChannel,
): Promise<{ panel: Panel; button: FakeMessage; customId: string }> {
	const panel = await Panel.open(discord, channel, user, "ip!ticket");
	await panel.choose("Choose a category", [category.id]);
	await panel.press("Post the button");
	await panel.submit({ Channel: [channel.id] });
	const button = discord.botMessagesIn(channel).at(-1)!;
	const b = findButton(
		{ components: button.components as Component[] },
		"Open a ticket",
	);
	if (!b?.custom_id) throw new Error("the panel posted no button");
	return { panel, button, customId: b.custom_id };
}

/**
 * `user` presses the Open a ticket button: their ticket's channel, once its header and
 * the header's reaction are there, and the mark() before the press.
 */
export async function pressTicketButton(
	discord: FakeDiscord,
	posted: { button: FakeMessage; customId: string },
	user: FakeUser,
): Promise<{ start: number; channel: FakeChannel; header: FakeMessage }> {
	const start = discord.mark();
	const click = discord.clickButton(posted.button, user, posted.customId);
	await discord.waitForInteractionResponse(click, { nth: 1 });
	const guild = discord.guilds.get(posted.button.guild_id!)!;
	const channel = discord.channelNamed(guild, "ticket-" + user.id);
	if (!channel) throw new Error("no ticket was opened");
	await discord.waitForCall(
		(c) => c.route === PUT_REACTION && c.params.channel_id === channel.id,
		{ after: start },
	);
	return { start, channel, header: discord.botMessagesIn(channel)[0]! };
}
