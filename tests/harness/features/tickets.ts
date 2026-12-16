// Tickets from a test: a server set up for tickets, the Open a ticket button, posted the
// way a server posts it (the /ticket panel's Post the button), opening a ticket with it or
// with the invitation's reaction, and the stored ticket settings.

import { ChannelType } from "discord-api-types/v10";
import { findButton, type Component } from "../../../sim/flow/view";
import { dbJson, type BotProcess } from "../bot";
import {
	Perm,
	type FakeChannel,
	type FakeDiscord,
	type FakeGuild,
	type FakeMessage,
	type FakeOverwrite,
	type FakeUser,
	type RecordedCall,
} from "../../../sim/fake-discord";
import { Panel } from "./panels";
import { ROUTES } from "../route-names";
import { textOf } from "../layout";
import type { TicketConfig } from "../../../src/bot/features/tickets/storage";

/** A server with a ticket category and an invitation to react on (setUpTicketServer). */
export type TicketServer = {
	guild: FakeGuild;
	owner: FakeUser;
	member: FakeUser;
	config: FakeChannel;
	requests: FakeChannel;
	category: FakeChannel;
	transcripts: FakeChannel;
	invitation: FakeMessage;
	botRole: { id: string };
};

export type TicketServerOptions = {
	/**
	 * Ticket settings stored before the bot sees the guild, over those of a server that set
	 * tickets up before the /ticket panel (an invitation to react on, a welcome message, a
	 * delete time of a second); without it, tickets aren't set up.
	 */
	stored?:
		| Record<string, unknown>
		| ((s: { transcripts: FakeChannel }) => Record<string, unknown>);
	botPermissions?: bigint;
	/**
	 * Who sees the category: hidden from @everyone and shown to the bot (the default), shown
	 * to everyone, hidden from both, or no overwrites at all.
	 */
	categoryAccess?: "hidden" | "visible" | "hidden-from-bot" | "none";
	/** more overwrites on a channel, given the bot's role id */
	configOverwrites?: (botRole: string) => object[];
	categoryOverwrites?: (botRole: string) => object[];
	requestsOverwrites?: (botRole: string) => object[];
	transcriptsOverwrites?: (botRole: string) => object[];
};

/** A server set up for tickets: #config, #rank-requests with the invitation, the TICKETS category and #transcripts. */
export async function setUpTicketServer(
	discord: FakeDiscord,
	bot: BotProcess,
	opts: TicketServerOptions = {},
): Promise<TicketServer> {
	const guild = discord.createGuild({ botPermissions: opts.botPermissions });
	const botRole = guild.botRole;
	const more = (f: ((botRole: string) => object[]) | undefined) =>
		(f?.(botRole.id) ?? []) as never[];
	const config = guild.addChannel("config", {
		overwrites: more(opts.configOverwrites),
	});
	const requests = guild.addChannel("rank-requests", {
		overwrites: more(opts.requestsOverwrites),
	});
	const access = opts.categoryAccess ?? "hidden";
	const everyone = {
		id: guild.id,
		type: 0 as const,
		allow: access === "visible" ? Perm.ViewChannel : 0n,
		deny: access === "visible" ? 0n : Perm.ViewChannel,
	};
	const bots = {
		id: botRole.id,
		type: 0 as const,
		allow: Perm.ViewChannel,
		deny: 0n,
	};
	const category = guild.addChannel("TICKETS", {
		type: ChannelType.GuildCategory,
		overwrites: [
			...(access === "none" ? [] : [everyone]),
			...(access === "hidden" ? [bots] : []),
			...more(opts.categoryOverwrites),
		],
	});
	const transcripts = guild.addChannel("transcripts", {
		overwrites: more(opts.transcriptsOverwrites),
	});
	const member = discord.createUser("member");
	guild.addMember(member);
	const invitation = discord.existingMessage(
		requests,
		guild.owner,
		"React 📬 to request a rank.",
	);
	const extra =
		typeof opts.stored === "function"
			? opts.stored({ transcripts })
			: opts.stored;
	if (extra) {
		const settings = {
			category: category.id,
			invitation: { channel: requests.id, message: invitation.id },
			welcome: "Please describe your request.",
			welcomeMentions: { parse: [], users: [], roles: [] },
			deleteAfter: 1000,
			dmOnClose: true,
			...extra,
		};
		await bot.query(
			"insert into guilds (id, prefix, ticket) values (?, ?, ?)",
			[guild.id, "ip!", JSON.stringify(settings)],
		);
	}
	discord.deliverGuild(guild);
	return {
		guild,
		owner: guild.owner,
		member,
		config,
		requests,
		category,
		transcripts,
		invitation,
		botRole,
	};
}

/**
 * A ticket category as tickets need one: hidden from @everyone, shown to the bot's role;
 * `more` overwrites after those.
 */
export function addTicketCategory(
	guild: FakeGuild,
	more: FakeOverwrite[] = [],
): FakeChannel {
	const botRole = guild.botRole;
	return guild.addChannel("TICKETS", {
		type: ChannelType.GuildCategory,
		overwrites: [
			{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
			{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			...more,
		],
	});
}

/** The ticket settings stored for the guild (src/bot/features/tickets/storage.ts), if any. */
export async function storedTicketSettings(
	bot: BotProcess,
	guildId: string,
): Promise<TicketConfig | undefined> {
	const [row] = await bot.query<{ ticket: unknown }>(
		"select ticket from guilds where id = ?",
		[guildId],
	);
	return row?.ticket == null ? undefined : dbJson<TicketConfig>(row.ticket);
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
		(c) => c.route === ROUTES.createChannel,
		{ after: start },
	);
	const channel = discord.channelNamed(guild, "ticket-" + user.id);
	if (!channel) throw new Error("no ticket was opened");
	const headerCall = await discord.waitForBotMessage(channel, {
		after: start,
	});
	await discord.waitForCall(
		(c) =>
			c.route === ROUTES.putMyReaction &&
			c.params.channel === channel.id &&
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
	return { panel, ...postedButton(discord, channel, label) };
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
	return { panel, ...postedButton(discord, channel, "Open a ticket") };
}

/** The message the panel just posted in `channel`, and its button's custom_id. */
function postedButton(
	discord: FakeDiscord,
	channel: FakeChannel,
	label: string,
): { button: FakeMessage; customId: string } {
	const button = discord.botMessagesIn(channel).at(-1)!;
	const b = findButton(
		{ components: button.components as Component[] },
		label,
	);
	if (!b?.custom_id) throw new Error("the panel posted no button");
	return { button, customId: b.custom_id };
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
		(c) =>
			c.route === ROUTES.putMyReaction && c.params.channel === channel.id,
		{ after: start },
	);
	return { start, channel, header: discord.botMessagesIn(channel)[0]! };
}

/**
 * The private answers among a panel press's `responses` (its replies and followups, not
 * the update of the panel), redacted.
 */
export function panelReplies(
	discord: FakeDiscord,
	responses: readonly any[],
): string[] {
	return responses
		.filter((r) => r.kind !== "callback" || r.type === 4)
		.map((r) => discord.redact(textOf(r.data)));
}
