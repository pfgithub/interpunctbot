// Opening a ticket: a channel in the ticket category that only the creator and whoever
// the category lets in can see, with the welcome message, its buttons (Close, and Claim
// when claiming is on), quickrank's rank menu, and the autoclose. The Open a ticket button
// (the panel's Post the button) opens one here; so does a reaction on an invitation message
// set up before the button (events.ts).

import {
	ChannelType,
	OverwriteType,
	PermissionFlagsBits,
} from "discord-api-types/v10";
import {
	channelMention,
	defer,
	fail,
	labelled,
	mention,
	message,
	modal,
	reply,
	route,
	textInput,
	textWithMentions,
	userMarkdown,
	userPlain,
	type Catalog,
	type Modal,
	nameCommand,
	docsUrl,
} from "../../framework";
import { TICKET_COMMAND } from "./name";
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
import { plainOf } from "../../framework";

/** How a ticket was asked for. */
type Asked = {
	/** the member's answer to the server's question (`question`) */
	answer?: string;
	/**
	 * by a reaction on the invitation: there's no private answer, so a member who has a
	 * ticket open is mentioned in it
	 */
	byReaction?: true;
};

/**
 * Opens a ticket for `creator`, or points them at the one they have open (a channel
 * named ticket-<their id>). Returns the ticket's channel, or why there is none: the ticket
 * category is missing, or full.
 */
export async function createTicket(
	ctx: TicketCtx,
	creator: { id: UserId; name?: string },
	asked: Asked = {},
): Promise<OpenResult> {
	// one request per member at a time: a second press waits for the first and finds its
	// ticket (a guild's presses and reactions all come to the process that holds it)
	const key = ctx.guild.id + ":" + creator.id;
	const run = (opening.get(key) ?? Promise.resolve())
		.catch(() => {})
		.then(() => openTicketNow(ctx, creator, key, asked));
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
	key: string,
	{ answer, byReaction }: Asked,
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
		// a button's press is answered privately with a link to it
		if (byReaction) {
			const { content, allowed } = ticketText(
				ctx.guildT,
				config,
				"alreadyOpen",
				creator,
				olderMentions(ctx),
			);
			await ctx.discord.send(
				open,
				message(textWithMentions(userMarkdown(content), allowed)),
			);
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
		topic: ticketTopic(ctx.guildT, creator.id, "unwritten"),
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
	const rank = await ticketRankMenu(ctx.guildT, ctx.guilds, guildId);
	await ctx.discord.send(
		channel.id,
		welcomePost(
			ctx.guildT,
			config,
			creator,
			{
				controls: controlsRow(ctx.guildT, config),
				...(rank ? { rank: [rank] } : {}),
			},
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
	await logNotice(
		ctx,
		config,
		ctx.guildT.tickets.logs.opened(
			mention({ user: creator.id, ping: false }),
			channelMention(channel.id),
		),
	);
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
	const t = ctx.guildT;
	await ctx.discord.send(
		channelId,
		message(
			t.tickets.create.answer(
				config.question === undefined
					? t.tickets.create.theirAnswer
					: userMarkdown(config.question),
				mention({ user: creator.id, ping: false }),
				// the member's own markdown, quoted
				userMarkdown(quoted(answer)),
			),
		),
	);
	if (!isNew) return;
	await ctx.discord.editChannel(
		channelId,
		{ topic: ticketTopic(t, creator.id, "written") },
		t.framework.format.auditReason(
			plainOf(t.tickets.audit.answered),
			creator,
		),
	);
	const ping = staffPing(t, config, creator.id, olderMentions(ctx));
	if (ping) await ctx.discord.send(channelId, ping);
}

/** The custom_id part of the question's form: the form was submitted. */
const ANSWERED = "q";

/** The form a member fills in before their ticket opens, when the server asks a question. */
function questionForm(t: Catalog, question: string): Modal {
	return modal({
		title: t.tickets.create.formTitle,
		keepDraft: false,
		customId: createTicketButton.id(ANSWERED),
		items: [
			labelled({
				label: userPlain(question.slice(0, 45)),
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
			return { kind: "modal", modal: questionForm(ctx.t, question) };
		const answer = answered ? ctx.input?.text("answer").trim() : undefined;
		const said = ctx.t.tickets.create;
		const ticket = await nameCommand(ctx, TICKET_COMMAND);
		if (!config.category)
			return fail(said.notSetUp(ticket, docsUrl(SETUP_PAGE)));
		return defer("private", async () => {
			const opened = await createTicket(
				ctx,
				{ id: ctx.user.id, name: ctx.user.name },
				answer ? { answer } : {},
			);
			if ("problem" in opened)
				return fail(
					opened.problem === "full"
						? said.full(CATEGORY_MAX, ticket)
						: said.missing(ticket),
				);
			return reply(
				opened.existing
					? said.openAlready(channelMention(opened.channel))
					: said.open(channelMention(opened.channel)),
				{
					visibility: "private",
				},
			);
		});
	},
});
