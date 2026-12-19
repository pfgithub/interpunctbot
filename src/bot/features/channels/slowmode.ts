// /slowmode: any slowmode, not only the values Discord's menu offers, in this channel or
// another, with Undo (back to what it was). The old `slowmode set` says where it went.

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type { ChannelId } from "../../../lib/snowflake";
import {
	arg,
	button,
	callOf,
	channelMention,
	command,
	fail,
	message,
	moved,
	reply,
	route,
	runnerHasIn,
	update,
	type Command,
	type Ctx,
	type InServer,
	type Response,
} from "../../framework";

/** Discord's longest slowmode, in seconds (6 hours). */
const MAX_SLOWMODE_SECONDS = 6 * 60 * 60;

/** Where Discord has slowmode (a forum's and a media channel's is between posts). */
const SLOWMODE_TYPES: readonly ChannelType[] = [
	ChannelType.GuildText,
	ChannelType.GuildVoice,
	ChannelType.GuildStageVoice,
	ChannelType.GuildForum,
	ChannelType.GuildMedia,
	ChannelType.PublicThread,
	ChannelType.PrivateThread,
	ChannelType.AnnouncementThread,
];

const managing: InServer = { guild: true, runner: ["manage_channels"] };

/** "off", "45 minutes" */
const shown = (ctx: Ctx, seconds: number) =>
	seconds === 0
		? ctx.t.channels.slowmode.off
		: ctx.t.framework.format.duration(seconds * 1000);

/** Why the runner can't change `channel`'s slowmode, or undefined if they can. */
function refusal(ctx: Ctx, channel: ChannelId): Response | undefined {
	// the server-wide check passed: the channel's overwrites can still take it away
	if (!runnerHasIn(ctx, channel, P.ManageChannels))
		return fail(
			ctx.t.channels.slowmode.needPermission(channelMention(channel)),
		);
	return undefined;
}

/** Sets it, with who did it in the audit log. */
async function setSlowmode(ctx: Ctx, channel: ChannelId, seconds: number) {
	await ctx.discord.setSlowmode(
		channel,
		seconds,
		ctx.guildT.framework.format.auditReason(
			ctx.guildT.channels.slowmode.auditSet,
			{
				id: ctx.user.id,
				name: ctx.user.displayName ?? ctx.user.name,
			},
		),
	);
}

export const slowmode: Command = command({
	name: "slowmode",
	docs: {
		args: {
			duration: (t) => t.channels.slowmode.labels.duration,
			channel: (t) => t.channels.slowmode.labels.channel,
		},
		path: "/help/channels/slowmode",
		description: (t) => t.channels.slowmode.description,
		extendedDescription: (t) => t.channels.slowmode.extendedDescription,
		examples: (t) => t.channels.slowmode.examples,
	},
	args: {
		duration: arg.duration({
			description: (t) => t.channels.slowmode.args.duration,
		}),
		channel: arg.optional(
			arg.channel({
				description: (t) => t.channels.slowmode.args.channel,
				types: SLOWMODE_TYPES,
			}),
		),
	},
	requires: managing,
	async run(ctx, { channel: given, duration }) {
		const channel = given ?? ctx.guilds.channel(ctx.channelId);
		if (!channel || !SLOWMODE_TYPES.includes(channel.type))
			return fail(ctx.t.channels.slowmode.notHere);
		const refused = refusal(ctx, channel.id);
		if (refused) return refused;
		const seconds = Math.ceil(duration / 1000);
		if (seconds > MAX_SLOWMODE_SECONDS)
			return fail(ctx.t.channels.slowmode.tooLong);
		const before = (await ctx.discord.fetchChannel(channel.id))?.slowmode;
		await setSlowmode(ctx, channel.id, seconds);
		const text =
			seconds === 0
				? ctx.t.channels.slowmode.isOff(channelMention(channel.id))
				: ctx.t.channels.slowmode.isNow(
						channelMention(channel.id),
						shown(ctx, seconds),
					);
		return reply(
			before === undefined || before === seconds
				? message(text)
				: message(text, [
						[
							button({
								label: ctx.t.channels.slowmode.undo,
								style: "secondary",
								customId: undoRoute.id(
									channel.id,
									String(before),
								),
							}),
						],
					]),
			{
				tone: "success",
				// the channel sees slowmode in its message box; text commands answer there
				visibility: ctx.surface === "text" ? "public" : "private",
			},
		);
	},
});

/** Undo: the slowmode the channel had before (`SLOWMODE|<channel>|<seconds>`). */
export const undoRoute = route<
	{ channel: ChannelId; seconds: number },
	InServer
>({
	prefix: "SLOWMODE",
	requires: managing,
	parse: ([channel, seconds]) => {
		const n = Number(seconds);
		return channel &&
			Number.isInteger(n) &&
			n >= 0 &&
			n <= MAX_SLOWMODE_SECONDS
			? // the channel id the bot put in its own custom_id
				{ channel: channel as ChannelId, seconds: n }
			: undefined;
	},
	async handle(ctx, { channel, seconds }) {
		const refused = refusal(ctx, channel);
		if (refused) return refused;
		await setSlowmode(ctx, channel, seconds);
		return update(
			message(
				ctx.t.channels.slowmode.isBack(
					channelMention(channel),
					shown(ctx, seconds),
				),
				[],
			),
		);
	},
});

export const removedCommands: Command[] = [
	moved("slowmode set", async (ctx) =>
		ctx.t.channels.slowmode.moved(await callOf(ctx, slowmode)),
	),
];
