// The ticket category's permissions for the /ticket panel (panel.ts): what's wrong with a
// category or transcripts channel, the overwrites tickets need, making either channel, and
// letting the staff see the category.

import {
	ChannelType,
	OverwriteType,
	PermissionFlagsBits as P,
} from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { sleep } from "../../../lib/sleep";
import { type Ctx, type GuildCtx, refusedForPermission } from "../../framework";
import type { Overwrite } from "../../../transport/guilds";
import { hasPermissions } from "../../../lib/permissions";
import type { TicketConfig } from "./storage";
import type { ChannelId, RoleId } from "../../../lib/snowflake";

/** the channels the panel makes when asked */
export type Made = "category" | "transcripts";

/**
 * Whether guild state says the bot lacks one of `needed` in a channel: always for another
 * server's channel; not when guild state doesn't know (Discord decides then).
 */
export function botLacks(
	ctx: GuildCtx,
	channelId: ChannelId,
	needed: bigint,
): boolean {
	const guild = ctx.guilds.channel(channelId)?.guildId;
	if (guild !== undefined && guild !== ctx.guild.id) return true;
	return (
		hasPermissions(ctx.guilds.botPermissionsFor(channelId), needed) ===
		false
	);
}

// ---------------------------------------------------------------- what's wrong

/** What stops tickets being made in the category, in the words of its settings page. */
export function categoryProblem(
	ctx: GuildCtx,
	id: ChannelId,
): string | undefined {
	const guildId = ctx.guild.id;
	const at = `<#${id}>`;
	if (!ctx.guilds.channel(id))
		return "⚠️ The ticket category was deleted: choose another.";
	const everyone = ctx.guilds.overwrites(id)?.find((o) => o.id === guildId);
	if (!everyone || everyone.allow & P.ViewChannel)
		return `⚠️ Everyone can see ${at}, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.`;
	if (everyone.deny & P.SendMessages)
		return `⚠️ @everyone can't send messages in ${at}, so members couldn't write in their ticket. In the category's permissions, set **Send Messages** for @everyone to neutral.`;
	if (botLacks(ctx, id, P.ViewChannel | P.ManageChannels))
		return `⚠️ I need **View Channel** and **Manage Channels** in ${at} to make tickets. Turn them on for my role in the category's permissions.`;
	return undefined;
}

export function transcriptsProblem(
	ctx: GuildCtx,
	id: ChannelId,
): string | undefined {
	if (botLacks(ctx, id, P.ViewChannel | P.SendMessages))
		return `⚠️ I can't send messages in <#${id}>, so transcripts won't be copied there.`;
	return undefined;
}

// ---------------------------------------------------------------- making channels

const STAFF_SEES = P.ViewChannel | P.SendMessages | P.ReadMessageHistory;
const BOT_NEEDS =
	P.ViewChannel |
	P.ManageChannels |
	P.SendMessages |
	P.ReadMessageHistory |
	P.EmbedLinks |
	P.AttachFiles |
	P.AddReactions;

/**
 * `overwrites` changed so tickets work: @everyone can't see the category (and may send
 * messages in their own ticket), the bot and `staff` can.
 */
export function ticketOverwrites(
	ctx: GuildCtx,
	overwrites: readonly Overwrite[],
	staff: string[],
): Overwrite[] {
	const guildId = ctx.guild.id;
	const botId = ctx.guilds.botUserId;
	// known from READY on, before any press reaches the panel
	if (!botId)
		throw new Error("ticket overwrites: the bot's user id isn't known");
	const out = overwrites.map((o) => ({ ...o }));
	const get = (id: string, type: OverwriteType) => {
		let o = out.find((x) => x.id === id);
		if (!o) out.push((o = { id, type, allow: 0n, deny: 0n }));
		return o;
	};
	const everyone = get(guildId, OverwriteType.Role);
	everyone.allow &= ~P.ViewChannel;
	everyone.deny = (everyone.deny | P.ViewChannel) & ~P.SendMessages;
	const bot = get(botId, OverwriteType.Member);
	bot.allow |= BOT_NEEDS;
	bot.deny &= ~BOT_NEEDS;
	for (const role of staff) {
		const o = get(role, OverwriteType.Role);
		o.allow |= STAFF_SEES;
		o.deny &= ~STAFF_SEES;
	}
	return out;
}

const log = logger("tickets");

/** a warning reply: the warning tone adds the sign */
export const CANT_MAKE =
	"I couldn't do that: my role needs **Manage Channels** and **Manage Roles** in the server settings.";

/**
 * Whether `e` is Discord refusing the bot a permission as it made or changed a channel for
 * the panel, which then says what its role needs; the refusal is logged. Anything else isn't
 * the server's to fix: the caller throws it.
 */
export function wasRefused(e: unknown, ctx: GuildCtx, action: string): boolean {
	if (!refusedForPermission(e)) return false;
	log.warn("discord refused a panel change", {
		guild: ctx.guild.id,
		action,
		err: e,
	});
	return true;
}

/**
 * Makes the ticket category or the transcripts channel; its id, or undefined if Discord
 * refused a permission.
 */
export async function createChannel(
	ctx: GuildCtx,
	config: TicketConfig,
	what: Made,
): Promise<ChannelId | undefined> {
	const guildId = ctx.guild.id;
	try {
		if (what === "category") {
			const made = await ctx.discord.createChannel(guildId, {
				name: "Tickets",
				type: ChannelType.GuildCategory,
				overwrites: ticketOverwrites(ctx, [], staffRoles(config)),
			});
			return made.id;
		}
		// the category's overwrites, but always hidden from @everyone and shown to the bot
		// and staff (ticketOverwrites), whatever the category allows; not in it: it isn't a
		// ticket
		const category = config.category
			? ctx.guilds.overwrites(config.category)
			: undefined;
		const made = await ctx.discord.createChannel(guildId, {
			name: "ticket-transcripts",
			type: ChannelType.GuildText,
			topic: "A copy of every message sent in tickets.",
			overwrites: ticketOverwrites(
				ctx,
				category ?? [],
				staffRoles(config),
			),
		});
		return made.id;
	} catch (e) {
		if (wasRefused(e, ctx, "make " + what)) return undefined;
		throw e;
	}
}

/**
 * Waits (a few seconds at most) until the gateway has told guild state about a change
 * the panel made, so the panel shows it.
 */
export async function waitForGuildState(done: () => boolean): Promise<void> {
	for (let i = 0; i < 30 && !done(); i++) await sleep(100);
}

const canSee = (ctx: Ctx, channel: ChannelId, role: RoleId) =>
	!!ctx.guilds
		.overwrites(channel)
		?.some((o) => o.id === role && o.allow & P.ViewChannel);

/**
 * Lets the staff `roles` see the ticket category, and takes it back from `removed` (roles
 * no longer staff) where their overwrite is the one the panel gave (exactly STAFF_SEES); false
 * if Discord refused a permission.
 */
export async function setStaffAccess(
	ctx: GuildCtx,
	category: ChannelId | undefined,
	roles: RoleId[],
	removed: readonly string[],
): Promise<boolean> {
	if (!category || !ctx.guilds.channel(category)) return true;
	const overwrites = ctx.guilds.overwrites(category) ?? [];
	const missing = roles.filter((r) => !canSee(ctx, category, r));
	const given = (o: Overwrite) =>
		removed.includes(o.id) && o.allow === STAFF_SEES && o.deny === 0n;
	const taken = overwrites.filter(given).map((o) => o.id);
	if (!missing.length && !taken.length) return true;
	const replaced = new Set<string>([...missing, ...taken]);
	try {
		await ctx.discord.editChannel(
			category,
			{
				overwrites: [
					...overwrites.filter((o) => !replaced.has(o.id)),
					...missing.map((id) => ({
						id,
						type: OverwriteType.Role,
						allow: STAFF_SEES,
						deny: 0n,
					})),
				],
			},
			"Ticket staff, from /ticket",
		);
		await waitForGuildState(
			() =>
				missing.every((r) => canSee(ctx, category, r)) &&
				!(ctx.guilds.overwrites(category) ?? []).some(given),
		);
		return true;
	} catch (e) {
		if (wasRefused(e, ctx, "let staff see")) return false;
		throw e;
	}
}

export const staffRoles = (config: TicketConfig) => config.staff ?? [];
