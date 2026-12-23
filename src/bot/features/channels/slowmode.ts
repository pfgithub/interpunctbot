// /slowmode: any slowmode, not only the values Discord's menu offers, in this channel or
// another, with Undo (back to what it was, while the slowmode is still what /slowmode set).
// On slash, the duration suggests common values and the channel's current one. The old
// `slowmode set` says where it went.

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
	textOf,
	type Choice,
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
			ctx.t.framework.requires.youNeedIn(
				ctx.t.framework.requires.permissions.manage_channels,
				channelMention(channel),
				textOf(ctx.t.channels.slowmode.setIt),
			),
		);
	return undefined;
}

/** The slowmodes suggested before anything is typed, in seconds (0: off). */
const PRESETS = [0, 5, 10, 30, 60, 5 * 60, 15 * 60, 60 * 60, 6 * 60 * 60];

/** A suggestion's name: "Off", "45 minutes". */
const choiceName = (ctx: Ctx, seconds: number) =>
	seconds === 0
		? ctx.t.channels.slowmode.offChoice
		: ctx.t.framework.format.duration(seconds * 1000);

/** A slowmode as the duration option takes it: "45s". */
const typed = (seconds: number) => `${seconds}s`;

/** The duration's suggestions before anything is typed: this channel's slowmode, then common ones. */
async function presets(ctx: Ctx): Promise<Choice[]> {
	const current = ctx.guild
		? (await ctx.discord.fetchChannel(ctx.channelId).catch(() => undefined))
				?.slowmode
		: undefined;
	const others = PRESETS.filter((s) => s !== current).map((s) => ({
		name: choiceName(ctx, s),
		value: typed(s),
	}));
	return current === undefined
		? others
		: [
				{
					name: ctx.t.channels.slowmode.current(
						choiceName(ctx, current),
					),
					value: typed(current),
				},
				...others,
			];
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
			presets,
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
									String(seconds),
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

/** A slowmode in a custom_id part, in seconds; undefined if it isn't one. */
function slowmodePart(part: string | undefined): number | undefined {
	const n = Number(part);
	return part && Number.isInteger(n) && n >= 0 && n <= MAX_SLOWMODE_SECONDS
		? n
		: undefined;
}

/**
 * Undo: the slowmode the channel had before (`SLOWMODE|<channel>|<before>|<set>`), only
 * while it is still the one /slowmode set (older answers' ids have no `set`).
 */
export const undoRoute = route<
	{ channel: ChannelId; seconds: number; set?: number },
	InServer
>({
	prefix: "SLOWMODE",
	requires: managing,
	parse: ([channel, before, set]) => {
		const seconds = slowmodePart(before);
		const was = slowmodePart(set);
		if (!channel || seconds === undefined) return undefined;
		if (set !== undefined && was === undefined) return undefined;
		// the channel id the bot put in its own custom_id
		return {
			channel: channel as ChannelId,
			seconds,
			...(was === undefined ? {} : { set: was }),
		};
	},
	async handle(ctx, { channel, seconds, set }) {
		const refused = refusal(ctx, channel);
		if (refused) return refused;
		const where = channelMention(channel);
		if (set !== undefined) {
			const now = (await ctx.discord.fetchChannel(channel))?.slowmode;
			// someone changed it since: Undo would undo their change, not this one
			if (now !== undefined && now !== set)
				return update(
					message(
						ctx.t.channels.slowmode.changedSince(
							where,
							shown(ctx, now),
						),
						[],
					),
				);
		}
		await setSlowmode(ctx, channel, seconds);
		return update(
			message(
				seconds === 0
					? ctx.t.channels.slowmode.isOffAgain(where)
					: ctx.t.channels.slowmode.isBack(
							where,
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
