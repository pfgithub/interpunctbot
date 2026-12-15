// Posting the welcome message when someone joins and the goodbye message when someone
// leaves (or is kicked or banned). A message that can't be posted (its channel is gone or
// isn't a text channel, or the server has no system channel for one posted there) is
// skipped quietly.

import { ChannelType } from "discord-api-types/v10";
import type * as d from "discord-api-types/v10";
import { mentionsIn, withUsers } from "../../../lib/allowed-mentions";
import {
	checkDesign,
	designLayout,
	escapeNoPings,
	textWithMentions,
	type BackgroundCtx,
	type GuildLookup,
} from "../../framework";
import { fillMember } from "./fill";
import { loadMemberMessage, type MemberMessage, type Which } from "./storage";
import { shownName } from "../../../lib/shown-name";
import type { ChannelId, GuildId } from "../../../lib/snowflake";

/** The channel a message goes to, if it has one. */
export function channelOf(
	m: MemberMessage,
	guilds: Pick<GuildLookup, "systemChannel">,
	guildId: GuildId,
): ChannelId | undefined {
	return m.inSystemChannel
		? (guilds.systemChannel(guildId) ?? undefined)
		: m.channel;
}

async function post(
	ctx: BackgroundCtx,
	which: Which,
	userId: string,
	name: string,
): Promise<void> {
	const saved = await loadMemberMessage(ctx.guild.id, which);
	const channelId = saved && channelOf(saved, ctx.guilds, ctx.guild.id);
	if (!saved?.message || !channelId) return;
	const channel = ctx.guilds.channel(channelId);
	if (
		channel?.guildId !== ctx.guild.id ||
		channel.type !== (ChannelType.GuildText as number)
	)
		return;
	const fill = (text: string) =>
		fillMember(text, {
			mention: `<@${userId}>`,
			name: escapeNoPings(name),
		});
	// what the setter could ping, decided when it was set (older settings: the text had
	// its mentions stripped when it was set unless the setter had Mention Everyone);
	// {Mention} pings the member
	const pings = withUsers(
		saved.mentions ?? mentionsIn(saved.message),
		saved.message.includes("{Mention}") ? [userId] : [],
	);
	// a fancy message from the website, if it still reads; else the plain text
	const design = saved.design ? checkDesign(saved.design) : undefined;
	await ctx.discord.send(
		channelId,
		design && typeof design !== "string"
			? designLayout(design, (t) => textWithMentions(fill(t), pings))
			: { text: textWithMentions(fill(saved.message), pings) },
	);
	ctx.count("member_message", which);
}

/** The name {Name} shows on join: their nickname, else global name, else username. */
function displayName(m: d.GatewayGuildMemberAddDispatchData): string {
	return shownName({
		nick: m.nick,
		globalName: m.user.global_name,
		username: m.user.username,
	});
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
		shownName({
			globalName: data.user.global_name,
			username: data.user.username,
		}),
	);
}
