// Opening a ticket: a channel in the ticket category that only the creator and whoever
// the category lets in can see, with the welcome message, its buttons (Close, and Claim
// with self-assign on), the emoji the ticket was asked for with, and the autoclose. The CREATETICKET
// button (posted by `ip!createticketbtn`) opens one here; so does a reaction on the
// invitation message (hooks.ts).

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
	textWithMentions,
} from "../../framework";
import { autoclose, autocloseSearch } from "./autoclose";
import type { TicketCtx } from "./close";
import { ticketRankButton } from "../quickrank/ticketButton";
import { controlsRow } from "./controls";
import { logNotice } from "./logs";
import { ticketMessage, welcomeMessage } from "./messages";
import { ticketConfig } from "./storage";

/**
 * Opens a ticket for `creator`, or points them at the one they have open (a channel
 * named ticket-<their id>). `emoji`: a unicode emoji or `name:id`. Returns the ticket's
 * channel, or why there is none: the ticket category is missing, or full.
 */
export async function createTicket(
	ctx: TicketCtx,
	creator: { id: string; name?: string },
	emoji: string,
): Promise<Opened> {
	// one request per member at a time: a second press waits for the first and finds its
	// ticket (a guild's presses and reactions all come to the process that holds it)
	const key = ctx.guild.id + ":" + creator.id;
	const run = (opening.get(key) ?? Promise.resolve())
		.catch(() => {})
		.then(() => openTicket(ctx, creator, emoji, key));
	opening.set(key, run);
	try {
		return await run;
	} finally {
		if (opening.get(key) === run) opening.delete(key);
	}
}

type Opened = { channel: string } | { problem: "no category" | "full" };

/** Discord allows this many channels in a category. */
const CATEGORY_MAX = 50;

/** Requests being handled, by guild and member. */
const opening = new Map<string, Promise<Opened>>();
/**
 * Tickets this process just created, by guild and member, until the gateway tells guild
 * state about them.
 */
const created = new Map<string, string>();
const CREATED_FOR_MS = 30_000;

/** The member's open ticket: a channel named ticket-<their id>, or one just created. */
function openTicketOf(
	ctx: TicketCtx,
	name: string,
	key: string,
): string | undefined {
	const known = ctx.guilds
		.guildChannels(ctx.guild.id)
		.find((c) => c.name === name);
	if (known) return known.id;
	const id = created.get(key);
	return id !== undefined && ctx.guilds.channel(id) === undefined
		? id
		: undefined;
}

async function openTicket(
	ctx: TicketCtx,
	creator: { id: string; name?: string },
	emoji: string,
	key: string,
): Promise<Opened> {
	const guildId = ctx.guild.id;
	const config = await ticketConfig(guildId);
	const categoryId = config.main.category;
	const category =
		categoryId === undefined ? undefined : ctx.guilds.channel(categoryId);
	if (
		category?.guildId !== guildId ||
		category.type !== (ChannelType.GuildCategory as number)
	)
		return { problem: "no category" };

	const name = "ticket-" + creator.id;
	const open = openTicketOf(ctx, name, key);
	if (open !== undefined) {
		const { content, allowed } = ticketMessage(
			config,
			"doublejoin",
			creator,
		);
		const sent = await ctx.discord.send(
			open,
			message(textWithMentions(content, allowed)),
		);
		try {
			await ctx.discord.react(open, sent.id, emoji);
		} catch (e) {
			// e.g. a custom emoji the bot can't use: the message says it all
			log.debug("ticket: could not react to the second request", {
				err: e,
			});
		}
		return { channel: open };
	}
	const inCategory = ctx.guilds
		.guildChannels(guildId)
		.filter((c) => c.categoryId === category.id).length;
	if (inCategory >= CATEGORY_MAX) return { problem: "full" };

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
	created.set(key, channel.id);
	setTimeout(() => {
		if (created.get(key) === channel.id) created.delete(key);
	}, CREATED_FOR_MS).unref();
	countEvent("ticket", "opened", guildId);
	const rank = await ticketRankButton(guildId);
	const header = await ctx.discord.send(
		channel.id,
		message(welcomeMessage(config, creator), [
			controlsRow(config, rank ? [rank] : []),
		]),
	);
	const after = config.main.autoclose;
	if (after)
		await ctx.schedule(
			autoclose,
			{ channel: channel.id, creator: creator.id, after },
			{ in: after, search: autocloseSearch(channel.id) },
		);
	await Promise.all([
		// the emoji the ticket was asked for with
		ctx.discord.react(channel.id, header.id, emoji),
		logNotice(ctx, config, creator.id, "Created ticket", "green"),
	]);
	return { channel: channel.id };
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
			const opened = await createTicket(
				{ ...ctx, guild },
				{ id: ctx.user.id, name: ctx.user.name },
				"📬",
			);
			if ("problem" in opened)
				return fail(
					raw(
						opened.problem === "full"
							? `The ticket category is full: Discord allows ${CATEGORY_MAX} channels in a category. Ask an admin to delete old tickets, or to set another category with \`ticket category\`.`
							: "The ticket category is missing. Ask an admin to set it again with `ticket category`.",
					),
				);
			return reply(raw(`Your ticket: <#${opened.channel}>`), {
				visibility: "private",
			});
		});
	},
});
