// Posting the welcome message when someone joins and the goodbye message when someone
// leaves (or is kicked or banned). The message is the server's own: nothing is added to it.
//
// A message turned off on the panel isn't posted, and nothing is counted for it.
//
// A message that can't be posted (its channel is gone or isn't a text channel, I can't see
// it or send messages there, or Discord refuses) isn't tried again: the member is counted
// as missed, and the panel's card and /settings say so, with what to fix, until a message
// is posted again or the setting is saved. Nothing is posted elsewhere about it and it's
// no error report: the server changed something, and only its admins can fix it. A message
// posted in the server's system channel when the server has none is off, as the panel shows.
// A message saved by someone who can't send messages in its channel counts as missed the
// same way. One whose text can't be posted (a design code that doesn't read, or too long)
// isn't posted, and isn't counted: the panel says what's wrong with it.

import { RESTJSONErrorCodes } from "discord-api-types/v10";
import {
	userMarkdown,
	type MemberAddPayload,
	type MemberRemovePayload,
	cantPostIn,
	designLayout,
	fillMember,
	fitToPost,
	memberValues,
	storedDesign,
	textWithMentions,
	type BackgroundCtx,
	type GuildLookup,
	unpostable,
} from "../../framework";
import { mentionsIn, withUsers } from "../../../lib/allowed-mentions";
import {
	loadMemberMessage,
	noteMissed,
	type MemberMessage,
	type Which,
} from "./storage";
import { discordErrorCode } from "../../../lib/discord-errors";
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

/** Discord's refusals that mean the server took the channel or my permissions away. */
const REFUSED: ReadonlySet<number> = new Set([
	RESTJSONErrorCodes.UnknownChannel,
	RESTJSONErrorCodes.MissingAccess,
	RESTJSONErrorCodes.MissingPermissions,
]);

async function post(
	ctx: BackgroundCtx,
	which: Which,
	userId: string,
	name: string,
): Promise<void> {
	const saved = await loadMemberMessage(ctx.guild.id, which);
	const channelId = saved && channelOf(saved, ctx.guilds, ctx.guild.id);
	if (!saved?.message || !channelId || saved.paused) return;
	const missed = async (outcome: "missed" | "refused") => {
		await noteMissed(ctx.guild.id, which, ctx.now(), outcome);
		ctx.count("member_message", `${which}_missed`);
	};
	// a fancy message from the website, if it still reads; else the plain text
	const design = storedDesign(saved.design);
	if (unpostable(ctx.t, saved.message, !!design)) return;
	// checked from guild state first: no call Discord would refuse
	if (cantPostIn(ctx, channelId) || saved.setterCantPost)
		return await missed("missed");
	const fill = (text: string) =>
		fillMember(text, memberValues({ id: userId, name }));
	// what the setter could ping, decided when it was set (older settings: the text had
	// its mentions stripped when it was set unless the setter had Mention Everyone);
	// {Mention} pings the member
	const pings = withUsers(
		saved.mentions ?? mentionsIn(saved.message),
		saved.message.includes("{Mention}") ? [userId] : [],
	);
	try {
		await ctx.discord.send(
			channelId,
			design
				? designLayout(design, (t) =>
						textWithMentions(userMarkdown(fill(t)), pings),
					)
				: {
						// cut to fit if the member's name makes it too long
						text: textWithMentions(
							userMarkdown(fitToPost(fill(saved.message))),
							pings,
						),
					},
		);
	} catch (e) {
		const code = discordErrorCode(e);
		if (code !== undefined && REFUSED.has(code))
			return await missed("refused");
		throw e;
	}
	if (saved.missed)
		await noteMissed(ctx.guild.id, which, ctx.now(), "posted");
	ctx.count("member_message", which);
}

/** The name {Name} shows on join: their nickname, else global name, else username. */
function displayName(m: MemberAddPayload): string {
	return shownName({
		nick: m.nick,
		globalName: m.user.global_name,
		username: m.user.username,
	});
}

export async function welcomeOnJoin(
	member: MemberAddPayload,
	ctx: BackgroundCtx,
): Promise<void> {
	await post(ctx, "welcome", member.user.id, displayName(member));
}

export async function goodbyeOnLeave(
	data: MemberRemovePayload,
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
