// Opening a ticket: a channel in the ticket category that only the creator and whoever
// the category lets in can see, with the welcome message, its reactions (🗑️ closes, 📝
// assigns, the emoji the ticket was asked for with) and the autoclose. The CREATETICKET
// button (posted by `ip!createticketbtn`) opens one here; so does a reaction on the
// invitation message (src/commands/ticket.ts, until G5).

import { ChannelType, PermissionFlagsBits } from "discord-api-types/v10";
import { log } from "../../../log";
import { countEvent } from "../../../usage";
import {
	defer,
	fail,
	message,
	raw,
	reply,
	route,
	type BackgroundCtx,
} from "../../framework";
import { autoclose, autocloseSearch } from "./autoclose";
import { logTicketEvent } from "./legacy";
import { storedText, ticketMessage, welcomeMessage } from "./messages";
import { ticketConfig } from "./storage";

export type TicketCtx = Pick<
	BackgroundCtx,
	"guild" | "guilds" | "discord" | "schedule"
>;

/**
 * Opens a ticket for `creator`, or points them at the one they have open (a channel
 * named ticket-<their id>). `emoji`: a unicode emoji or `name:id`. Returns the ticket's
 * channel; undefined if the ticket category is missing.
 */
export async function createTicket(
	ctx: TicketCtx,
	creator: { id: string; name?: string },
	emoji: string,
): Promise<string | undefined> {
	const guildId = ctx.guild.id;
	const config = await ticketConfig(guildId);
	const categoryId = config.main.category;
	const category =
		categoryId === undefined ? undefined : ctx.guilds.channel(categoryId);
	if (
		category?.guildId !== guildId ||
		category.type !== (ChannelType.GuildCategory as number)
	)
		return undefined;

	const name = "ticket-" + creator.id;
	const open = ctx.guilds.guildChannels(guildId).find((c) => c.name === name);
	if (open) {
		const { content, allowed } = ticketMessage(
			config,
			"doublejoin",
			creator,
		);
		const sent = await ctx.discord.send(
			open.id,
			message(storedText(content, allowed)),
		);
		try {
			await ctx.discord.react(open.id, sent.id, emoji);
		} catch (e) {
			// e.g. a custom emoji the bot can't use: the message says it all
			log.debug("ticket: could not react to the second request", {
				err: e,
			});
		}
		return open.id;
	}

	const channel = await ctx.discord.createChannel(guildId, {
		name,
		type: ChannelType.GuildText,
		parentId: category.id,
		topic: `~ <@${creator.id}>'s ticket`,
		overwrites: [
			...(ctx.guilds.overwrites(category.id) ?? []),
			{
				id: creator.id,
				type: 1, // a member
				allow: PermissionFlagsBits.ViewChannel,
				deny: 0n,
			},
		],
	});
	countEvent("ticket", "opened", guildId);
	const header = await ctx.discord.send(
		channel.id,
		message(welcomeMessage(config, creator.id)),
	);
	const after = config.main.autoclose;
	if (after)
		await ctx.schedule(
			autoclose,
			{ channel: channel.id, creator: creator.id, after },
			{ in: after, search: autocloseSearch(channel.id) },
		);
	await Promise.all([
		(async () => {
			await ctx.discord.react(channel.id, header.id, "🗑️");
			if (config.main.enable_assignment)
				await ctx.discord.react(channel.id, header.id, "📝");
			await ctx.discord.react(channel.id, header.id, emoji);
		})(),
		config.main.logs &&
			logTicketEvent(guildId, creator.id, "Created ticket", "green"),
	]);
	return channel.id;
}

/** The button `ip!createticketbtn` posts: opens a ticket like the invitation reaction. */
export const createTicketButton = route({
	prefix: "CREATETICKET",
	parse: () => ({}),
	async handle(ctx) {
		const guild = ctx.guild;
		if (!guild) throw new Error("CREATETICKET outside a guild"); // the framework answers DMs
		if (!(await ticketConfig(guild.id)).main.category)
			return fail(
				raw(
					"Tickets are not set up on this server. An admin can set them up with `ticket category`; see <https://interpunct.info/help/ticket/setup>.",
				),
			);
		return defer("private", async () => {
			const channel = await createTicket(
				{ ...ctx, guild },
				{ id: ctx.user.id, name: ctx.user.name },
				"📬",
			);
			if (!channel)
				return fail(
					raw(
						"The ticket category is missing. Ask an admin to set it again with `ticket category`.",
					),
				);
			return reply(raw(`Your ticket: <#${channel}>`), {
				visibility: "private",
			});
		});
	},
});
