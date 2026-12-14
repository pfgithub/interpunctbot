// Posting the welcome message when someone joins and the goodbye message when someone
// leaves (or is kicked or banned). A message that can't be posted (its channel is gone or
// isn't a text channel, or an old config's system channel isn't set) is skipped quietly.

import { ChannelType } from "discord-api-types/v10";
import type * as d from "discord-api-types/v10";
import type { Event } from "../../../db/guild-row";
import { mentionsIn, withUsers } from "../../../lib/mentions";
import { countEvent } from "../../../observability/usage";
import {
	checkDesign,
	designLayout,
	escapeNoPings,
	textWithMentions,
	type BackgroundCtx,
} from "../../framework";
import { memberMessage, type Which } from "./storage";

/** Each `key` in `str` replaced by its value; a value can't contain another key's result. */
function replaceAll(str: string, values: [string, string][]): string {
	// values is never empty: the caller passes pairs and the recursion stops at the last
	const [key, value] = values[0]!;
	return str
		.split(key)
		.map((part) =>
			values.length > 1 ? replaceAll(part, values.slice(1)) : part,
		)
		.join(value);
}

async function post(
	ctx: BackgroundCtx,
	which: Which,
	userId: string,
	name: string,
): Promise<void> {
	const event: Event | undefined = await memberMessage(ctx.guild.id, which);
	if (!event || event.action === "none") return;
	const channelId =
		event.channel === "{SystemMessagesChannel}"
			? ctx.guilds.systemChannel(ctx.guild.id)
			: event.channel;
	if (!channelId) return;
	const channel = ctx.guilds.channel(channelId);
	if (
		channel?.guildId !== ctx.guild.id ||
		channel.type !== (ChannelType.GuildText as number)
	)
		return;
	const fill = (text: string) =>
		replaceAll(text, [
			["{Mention}", `<@${userId}>`],
			["{Name}", escapeNoPings(name)],
		]);
	// what the setter could ping, decided when it was set (older configs: the text had
	// its mentions stripped at set time unless the setter had Mention Everyone);
	// {Mention} pings the member
	const pings = withUsers(
		event.mentions ?? mentionsIn(event.message),
		event.message.includes("{Mention}") ? [userId] : [],
	);
	// a fancy message from the website, if it still reads; else the plain text
	const design = event.design ? checkDesign(event.design) : undefined;
	await ctx.discord.send(
		channelId,
		design && typeof design !== "string"
			? designLayout(design, (t) => textWithMentions(fill(t), pings))
			: { text: textWithMentions(fill(event.message), pings) },
	);
	countEvent("member_message", which, ctx.guild.id);
}

/** The name {Name} shows on join: their nickname, else global name, else username. */
function displayName(m: d.GatewayGuildMemberAddDispatchData): string {
	return m.nick ?? m.user.global_name ?? m.user.username;
}

export async function welcomeOnJoin(
	member: d.GatewayGuildMemberAddDispatchData,
	ctx: BackgroundCtx,
): Promise<void> {
	await post(ctx, "welcome", member.user.id, displayName(member));
}

export async function goodbyeOnLeave(
	data: d.GatewayGuildMemberRemoveDispatchData,
	ctx: BackgroundCtx,
): Promise<void> {
	// the bot itself was removed: the guild is gone from its state
	if (ctx.guilds.guildName(ctx.guild.id) === undefined) return;
	// the event has the user, not the member: {Name} is their global name or username
	await post(
		ctx,
		"goodbye",
		data.user.id,
		data.user.global_name ?? data.user.username,
	);
}
