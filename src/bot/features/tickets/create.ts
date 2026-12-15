// Opening a ticket: a channel in the ticket category that only the creator and whoever
// the category lets in can see, with the welcome message, its buttons (Close, and Claim
// when claiming is on), quickrank's rank menu, the emoji the ticket was asked for with, and
// the autoclose. The Open a ticket button (the panel's Post the button) opens one here; so
// does a reaction on the invitation message (events.ts).

import {
	ChannelType,
	OverwriteType,
	PermissionFlagsBits,
} from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { auditReason } from "../../../lib/text";
import {
	defer,
	fail,
	labelled,
	message,
	modal,
	raw,
	reply,
	route,
	textInput,
	textWithMentions,
	type Modal,
	nameCommand,
	docsUrl,
} from "../../framework";
import { TICKET_COMMAND } from "./name";
import { pingUsers } from "../../../lib/allowed-mentions";
import { scheduleAutoclose } from "./autoclose";
import type { TicketCtx } from "./close";
import { ticketRankMenu } from "../quickrank/ticket-menu";
import { ticketName, ticketTopic } from "./channel";
import { SETUP_PAGE } from "./docs";
import { controlsRow } from "./controls";
import { logNotice } from "./logs";
import {
	olderMentions,
	quoted,
	staffPing,
	ticketText,
	welcomePost,
} from "./messages";
import { loadTicketConfig, type TicketConfig } from "./storage";
import type { ChannelId, UserId } from "../../../lib/snowflake";

const log = logger("tickets");

/**
 * Opens a ticket for `creator`, or points them at the one they have open (a channel
 * named ticket-<their id>). `emoji`: a unicode emoji or `name:id`. Returns the ticket's
 * channel, or why there is none: the ticket category is missing, or full.
 */
export async function createTicket(
	ctx: TicketCtx,
	creator: { id: UserId; name?: string },
	emoji: string,
	/** the member's answer to the server's question (`question`) */
	answer?: string,
): Promise<OpenResult> {
	// one request per member at a time: a second press waits for the first and finds its
	// ticket (a guild's presses and reactions all come to the process that holds it)
	const key = ctx.guild.id + ":" + creator.id;
	const run = (opening.get(key) ?? Promise.resolve())
		.catch(() => {})
		.then(() => openTicketNow(ctx, creator, emoji, key, answer));
	opening.set(key, run);
	try {
		return await run;
	} finally {
		if (opening.get(key) === run) opening.delete(key);
	}
}

type OpenResult =
	| { channel: ChannelId; existing?: true }
	| { problem: "no category" | "full" };

/** Discord allows this many channels in a category. */
export const CATEGORY_MAX = 50;

/** Requests being handled, by guild and member. */
const opening = new Map<string, Promise<OpenResult>>();
/**
 * Tickets this process just created, by guild and member, until the gateway tells guild
 * state about them.
 */
const created = new Map<string, ChannelId>();
const CREATED_FOR_MS = 30_000;

/** The member's open ticket: a channel named ticket-<their id>, or one just created. */
function existingTicket(
	ctx: TicketCtx,
	name: string,
	key: string,
): ChannelId | undefined {
	const known = ctx.guilds
		.guildChannels(ctx.guild.id)
		.find((c) => c.name === name);
	if (known) return known.id;
	const id = created.get(key);
	return id !== undefined && ctx.guilds.channel(id) === undefined
		? id
		: undefined;
}

/** createTicket, once no other request of the member is being handled. */
async function openTicketNow(
	ctx: TicketCtx,
	creator: { id: UserId; name?: string },
	emoji: string,
	key: string,
	answer: string | undefined,
): Promise<OpenResult> {
	const guildId = ctx.guild.id;
	const config = await loadTicketConfig(guildId);
	const categoryId = config.category;
	const category =
		categoryId === undefined ? undefined : ctx.guilds.channel(categoryId);
	if (
		category?.guildId !== guildId ||
		category.type !== ChannelType.GuildCategory
	)
		return { problem: "no category" };

	const name = ticketName(creator.id);
	const open = existingTicket(ctx, name, key);
	if (open !== undefined) {
		const { content, allowed } = ticketText(
			config,
			"alreadyOpen",
			creator,
			olderMentions(ctx),
		);
		const sent = await ctx.discord.send(
			open,
			message(textWithMentions(content, allowed)),
		);
		try {
			await ctx.discord.react(open, sent.id, emoji);
		} catch (e) {
			// e.g. a custom emoji the bot can't use: the message says it all
			log.debug("reacting to the second request failed", {
				err: e,
			});
		}
		if (answer)
			await postAnswer(ctx, config, {
				channelId: open,
				creator,
				answer,
				isNew: false,
			});
		return { channel: open, existing: true };
	}
	const inCategory = ctx.guilds
		.guildChannels(guildId)
		.filter((c) => c.categoryId === category.id).length;
	if (inCategory >= CATEGORY_MAX) return { problem: "full" };

	const channel = await ctx.discord.createChannel(guildId, {
		name,
		type: ChannelType.GuildText,
		parentId: category.id,
		topic: ticketTopic(creator.id, "unwritten"),
		overwrites: [
			...(ctx.guilds.overwrites(category.id) ?? []),
			{
				id: creator.id,
				type: OverwriteType.Member,
				allow: PermissionFlagsBits.ViewChannel,
				deny: 0n,
			},
		],
	});
	created.set(key, channel.id);
	setTimeout(() => {
		if (created.get(key) === channel.id) created.delete(key);
	}, CREATED_FOR_MS).unref();
	ctx.count("ticket", "opened");
	const rank = await ticketRankMenu(ctx.guilds, guildId);
	const header = await ctx.discord.send(
		channel.id,
		welcomePost(
			config,
			creator,
			{
				controls: controlsRow(config),
				...(rank ? { rank: [rank] } : {}),
			},
			await nameCommand(ctx, TICKET_COMMAND),
			olderMentions(ctx),
		),
	);
	if (answer)
		await postAnswer(ctx, config, {
			channelId: channel.id,
			creator,
			answer,
			isNew: true,
		});
	const autocloseMs = config.autoclose;
	if (autocloseMs)
		await scheduleAutoclose(ctx, channel.id, creator.id, autocloseMs);
	await Promise.all([
		// the emoji the ticket was asked for with
		ctx.discord.react(channel.id, header.id, emoji),
		logNotice(ctx, config, creator.id, "Created ticket", "green"),
	]);
	return { channel: channel.id };
}

/**
 * The member's answer to the question, under the welcome message, as if they had written
 * it: in a new ticket the staff are pinged now, and the ticket counts as written in (no
 * autoclose, no second ping).
 */
async function postAnswer(
	ctx: TicketCtx,
	config: TicketConfig,
	posted: {
		channelId: ChannelId;
		creator: { id: UserId };
		answer: string;
		/** in a ticket just opened (else one the member had open already) */
		isNew: boolean;
	},
): Promise<void> {
	const { channelId, creator, answer, isNew } = posted;
	await ctx.discord.send(
		channelId,
		message(
			textWithMentions(
				`**${config.question ?? "Their answer"}** · <@${creator.id}>\n${quoted(answer)}`,
				pingUsers(),
			),
		),
	);
	if (!isNew) return;
	await ctx.discord.editChannel(
		channelId,
		{ topic: ticketTopic(creator.id, "written") },
		auditReason("Ticket question answered", creator),
	);
	const ping = staffPing(config, olderMentions(ctx));
	if (ping) await ctx.discord.send(channelId, ping);
}

/** The custom_id part of the question's form: the form was submitted. */
const ANSWERED = "q";

/** The form a member fills in before their ticket opens, when the server asks a question. */
function questionForm(question: string): Modal {
	return modal({
		title: "Open a ticket",
		keepDraft: false,
		customId: createTicketButton.id(ANSWERED),
		items: [
			labelled({
				label: question.slice(0, 45),
				key: "answer",
				input: textInput({ style: "paragraph", maxLength: 1000 }),
			}),
		],
	});
}

/** The Open a ticket button (the panel's Post the button): opens a ticket like the invitation reaction. */
export const createTicketButton = route({
	prefix: "CREATETICKET",
	requires: { guild: true },
	parse: ([form]) => ({ answered: form === ANSWERED }),
	async handle(ctx, { answered }) {
		const config = await loadTicketConfig(ctx.guild.id);
		const question = config.question;
		if (question && !answered && config.category)
			return { kind: "modal", modal: questionForm(question) };
		const answer = answered ? ctx.input?.text("answer").trim() : undefined;
		const ticket = (await nameCommand(ctx, TICKET_COMMAND)).markdown;
		if (!config.category)
			return fail(
				raw(
					`Tickets are not set up on this server. An admin can set them up with ${ticket}; see <${docsUrl(SETUP_PAGE)}>.`,
				),
			);
		return defer("private", async () => {
			const opened = await createTicket(
				ctx,
				{ id: ctx.user.id, name: ctx.user.name },
				"📬",
				answer || undefined,
			);
			if ("problem" in opened)
				return fail(
					raw(
						opened.problem === "full"
							? `The ticket category is full: Discord allows ${CATEGORY_MAX} channels in a category. Ask an admin to delete old tickets, or to choose another category in ${ticket}.`
							: `The ticket category is missing. Ask an admin to choose one in ${ticket}.`,
					),
				);
			return reply(
				raw(
					opened.existing
						? `You have a ticket open already: <#${opened.channel}>.`
						: `Your ticket is open: <#${opened.channel}>.`,
				),
				{
					visibility: "private",
				},
			);
		});
	},
});
